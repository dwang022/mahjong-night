// One hand of Hong Kong mahjong: wall, deal, turns, claims, kongs, flowers, win/draw.
// Pure state machine — no timers, no sockets. The room drives it.
import { buildDeck, isBonus, isSuited, WIND0 } from '../shared/tiles.js';
import { scoreHand, scoreFlowerWin, payments, countsOf, isThirteenOrphans, setsFor, DEFAULT_OPTS } from '../shared/rules.js';
import { scoreTaiwan, scoreTaiwanFlowers, paymentsTaiwan, dealerTai, TW_DEAD_WALL } from '../shared/taiwan.js';

const PRI = { win: 300, kong: 200, pung: 200, chow: 100 };

export class Hand {
  constructor({ dealer = 0, roundWind = 0, opts = DEFAULT_OPTS, rng = random, no = 1, deck = null, dice = null, streak = 0 }) {
    this.no = no; this.dealer = dealer; this.roundWind = roundWind; this.opts = opts; this.rng = rng;
    this.tw = opts.variant === 'tw'; this.sets = setsFor(opts);      // Taiwanese: five sets, sixteen tiles in hand
    this.dead = this.tw ? TW_DEAD_WALL : 0;                          // tiles at the end of the wall that are never drawn
    this.streak = streak;                                            // hands the dealer has held the deal (連莊)
    this.kinds = new Array(145).fill(-1);          // uid (1..144) -> kind
    this.hands = [[], [], [], []];
    this.melds = [[], [], [], []];
    this.flowers = [[], [], [], []];
    this.discards = [[], [], [], []];
    this.events = [];
    this.phase = 'dealing';                         // dealing | draw | discard | claim | end
    this.turn = dealer;
    this.drawn = null;                              // uid just drawn by the player to move
    this.drawCtx = { kong: 0, flower: false };
    this.canKong = false;
    this.totalDiscards = 0; this.anyMeld = false; this.turnsTaken = 0;
    this.lastDiscard = null; this.claim = null; this.result = null;
    this.liable = {};                               // seat -> seat who must pay if that seat self-draws (包自摸)

    // Shuffle. Tile uids are random per hand, so a uid says nothing about the face.
    const d = deck ? deck.slice() : shuffle(buildDeck(), rng);
    const uids = shuffle(Array.from({ length: 144 }, (_, i) => i + 1), rng);
    this.wallOrder = uids;                          // physical slot -> uid
    for (let i = 0; i < 144; i++) this.kinds[uids[i]] = d[i];
    this.taken = new Array(144).fill(false);
    this.dice = dice || [1 + ((rng() * 6) | 0), 1 + ((rng() * 6) | 0), 1 + ((rng() * 6) | 0)];
    const sum = this.dice[0] + this.dice[1] + this.dice[2];
    const owner = (dealer + sum - 1) % 4;           // count counter-clockwise from the dealer
    this.breakSeat = owner;
    this.brk = (((4 - owner) % 4) * 18 + sum) % 72; // ring stack where dealing starts
    this._deal();
  }

  kindOf(uid) { return this.kinds[uid]; }
  seatWind(seat) { return (seat - this.dealer + 4) % 4; }
  wallCount() { let n = 0; for (let i = 0; i < 144; i++) if (!this.taken[i]) n++; return n; }
  live() { return Math.max(0, this.wallCount() - this.dead); }      // tiles that can still be drawn
  ev(e) { this.events.push(e); }

  _front() { for (let i = 0; i < 144; i++) if (!this.taken[i]) { this.taken[i] = true; return this.wallOrder[i]; } return null; }
  _back() {
    if (this.live() === 0) return null;            // the Taiwanese dead wall is never touched, not even for replacements
    for (let st = 71; st >= 0; st--) {
      const a = st * 2, b = a + 1;
      if (!this.taken[a]) { this.taken[a] = true; return this.wallOrder[a]; }
      if (!this.taken[b]) { this.taken[b] = true; return this.wallOrder[b]; }
    }
    return null;
  }

  _deal() {
    if (this.tw) {                                                   // four rounds of four, then the dealer takes one more
      for (let r = 0; r < 4; r++) for (let w = 0; w < 4; w++) { const s = (this.dealer + w) % 4; for (let i = 0; i < 4; i++) this.hands[s].push(this._front()); }
      this.hands[this.dealer].push(this._front());
      this.ev({ t: 'deal' }); return;
    }
    for (let r = 0; r < 3; r++) for (let w = 0; w < 4; w++) { const s = (this.dealer + w) % 4; for (let i = 0; i < 4; i++) this.hands[s].push(this._front()); }
    // last pass: dealer "jumps" (takes the top tiles of the 1st and 3rd stacks), others one each
    const base = 48, order = [this.dealer, (this.dealer + 1) % 4, (this.dealer + 2) % 4, (this.dealer + 3) % 4, this.dealer];
    for (let i = 0; i < 5; i++) { this.taken[base + i] = true; this.hands[order[i]].push(this.wallOrder[base + i]); }
    this.ev({ t: 'deal' });
  }

  // Before play: replace bonus tiles, one at a time, in seat order starting with the dealer.
  flowerStep() {
    for (let w = 0; w < 4; w++) {
      const s = (this.dealer + w) % 4;
      const uid = this.hands[s].find((u) => isBonus(this.kinds[u]));
      if (uid) {
        this._toFlowers(s, uid);
        const r = this._back();
        if (r) this.hands[s].push(r);
        return true;
      }
    }
    return false;
  }
  _toFlowers(seat, uid) {
    this.hands[seat].splice(this.hands[seat].indexOf(uid), 1);
    this.flowers[seat].push(uid);
    this.ev({ t: 'flower', seat, uid, kind: this.kinds[uid] });
  }

  beginPlay() {
    this.phase = 'discard'; this.turn = this.dealer;
    this.drawn = this.hands[this.dealer][this.hands[this.dealer].length - 1];
    this.drawCtx = { kong: 0, flower: false }; this.canKong = true;
    this.ev({ t: 'begin' });
    this._checkEightFlowers();
  }

  // ---------- scoring context ----------
  _ctx(seat, winKind, selfDrawn, extra = {}) {
    const concealed = this.hands[seat].map((u) => this.kinds[u]);
    if (!selfDrawn) concealed.push(winKind);
    return {
      concealed, winKind, selfDrawn,
      melds: this.melds[seat].map((m) => ({ type: m.type, kind: m.kind, concealed: m.concealed })),
      flowers: this.flowers[seat].map((u) => this.kinds[u]),
      seatWind: this.seatWind(seat), roundWind: this.roundWind,
      lastTile: this.live() === 0,
      kongRepl: selfDrawn && this.drawCtx.kong >= 1, doubleKong: selfDrawn && this.drawCtx.kong >= 2,
      flowerRepl: selfDrawn && this.drawCtx.flower,
      heavenly: selfDrawn && seat === this.dealer && this.totalDiscards === 0 && !this.anyMeld,
      earthly: !selfDrawn && !extra.robKong && this.totalDiscards === 1 && this.lastDiscard && this.lastDiscard.seat === this.dealer && !this.anyMeld,
      ...extra,
    };
  }
  _winScore(seat, winKind, selfDrawn, extra) {
    if (this.tw) return scoreTaiwan(this._ctx(seat, winKind, selfDrawn, extra));      // no minimum: any complete hand goes out
    const sc = scoreHand(this._ctx(seat, winKind, selfDrawn, extra), this.opts);
    if (sc && sc.faan >= this.opts.minFaan) return sc;
    return null;
  }

  // ---------- what a seat may do right now ----------
  options(seat) {
    const o = {};
    if (this.phase === 'draw' && this.turn === seat) o.draw = true;
    if (this.phase === 'discard' && this.turn === seat) {
      o.discard = true;
      if (this.drawn != null) {
        const sc = this._winScore(seat, this.kinds[this.drawn], true);
        if (sc) o.win = { faan: sc.faan };
        else if (!this.tw && this.flowers[seat].length === 7) o.win = { faan: 3, flowers: true };
      }
      if (this.canKong && this.live() > 0) {
        const kongs = [];
        const c = countsOf(this.hands[seat].map((u) => this.kinds[u]));
        for (let k = 0; k < 34; k++) if (c[k] === 4) kongs.push({ type: 'concealed', kind: k });
        for (const m of this.melds[seat]) if (m.type === 'pung' && c[m.kind] >= 1) kongs.push({ type: 'added', kind: m.kind });
        if (kongs.length) o.kongs = kongs;
      }
    }
    if (this.phase === 'claim' && this.claim.options[seat] && !this.claim.responses[seat]) o.claim = this.claim.options[seat];
    return o;
  }

  // ---------- actions ----------
  act(seat, a) {
    try {
      switch (a.type) {
        case 'draw': return this._draw(seat);
        case 'discard': return this._discard(seat, a.uid);
        case 'kong': return this._selfKong(seat, a.kind);
        case 'win': return this._selfWin(seat);
        case 'claim': return this._respond(seat, a);
        case 'pass': return this._respond(seat, { claim: 'pass' });
        default: return 'unknown action';
      }
    } catch (e) { console.error('act error', e); return 'internal error'; }
  }

  _draw(seat) {
    if (this.phase !== 'draw' || this.turn !== seat) return 'not your draw';
    const uid = this.live() > 0 ? this._front() : null;
    if (!uid) { this._endDraw(); return null; }
    this.hands[seat].push(uid);
    this.drawCtx = { kong: 0, flower: false };
    this.ev({ t: 'draw', seat, uid });
    this.turnsTaken++;
    this._settleDraw(seat, uid);
    return null;
  }
  // After any tile enters the hand from the wall: replace flowers until a playable tile arrives.
  _settleDraw(seat, uid) {
    while (uid && isBonus(this.kinds[uid])) {
      this._toFlowers(seat, uid);
      if (this._checkEightFlowers()) return;
      uid = this._back();
      if (!uid) { this._endDraw(); return; }
      this.hands[seat].push(uid);
      this.drawCtx.flower = true;
      this.ev({ t: 'draw', seat, uid, back: true });
    }
    this.drawn = uid; this.phase = 'discard'; this.turn = seat; this.canKong = true;
  }
  _checkEightFlowers() {
    for (let s = 0; s < 4; s++) if (this.flowers[s].length === 8) {
      this._endWin([{ seat: s, score: this.tw ? scoreTaiwanFlowers(false) : scoreFlowerWin(8, this.opts) }], -1, null); return true;
    }
    // 七搶一: seven flowers in one hand and the eighth turned up by someone else, who pays for it
    if (this.tw) for (let s = 0; s < 4; s++) if (this.flowers[s].length === 7) {
      const from = [0, 1, 2, 3].find((p) => p !== s && this.flowers[p].length === 1);
      if (from != null) { this._endWin([{ seat: s, score: scoreTaiwanFlowers(true) }], from, this.flowers[from][0]); return true; }
    }
    return false;
  }

  _discard(seat, uid) {
    if (this.phase !== 'discard' || this.turn !== seat) return 'not your turn';
    const i = this.hands[seat].indexOf(uid);
    if (i < 0) return 'tile not in hand';
    this.hands[seat].splice(i, 1);
    this.discards[seat].push(uid);
    const kind = this.kinds[uid];
    this.lastDiscard = { uid, seat, kind };
    this.totalDiscards++; this.drawn = null; this.canKong = false;
    this.ev({ t: 'discard', seat, uid, kind });
    const options = {};
    const live = this.live() > 0;
    for (let d = 1; d <= 3; d++) {
      const p = (seat + d) % 4, o = {};
      const sc = this._winScore(p, kind, false);
      if (sc) o.win = { faan: sc.faan };
      if (live) {
        const hk = this.hands[p].map((u) => this.kinds[u]);
        const n = hk.filter((k) => k === kind).length;
        if (n >= 2) o.pung = true;
        if (n >= 3) o.kong = true;
        if (d === 1 && isSuited(kind)) {
          const r = kind % 9, has = (k) => hk.includes(k), ch = [];
          if (r >= 2 && has(kind - 2) && has(kind - 1)) ch.push([kind - 2, kind - 1]);
          if (r >= 1 && r <= 7 && has(kind - 1) && has(kind + 1)) ch.push([kind - 1, kind + 1]);
          if (r <= 6 && has(kind + 1) && has(kind + 2)) ch.push([kind + 1, kind + 2]);
          if (ch.length) o.chows = ch;
        }
      }
      if (Object.keys(o).length) options[p] = o;
    }
    if (Object.keys(options).length) {
      this.phase = 'claim';
      this.claim = { uid, kind, from: seat, options, responses: {}, rob: false };
    } else this._advance();
    return null;
  }
  _advance() {
    this.claim = null;
    this.turn = (this.lastDiscard.seat + 1) % 4;
    if (this.live() === 0) return this._endDraw();
    this.phase = 'draw';
  }

  _respond(seat, a) {
    if (this.phase !== 'claim') return 'nothing to claim';
    const cl = this.claim, o = cl.options[seat];
    if (!o || cl.responses[seat]) return 'no claim available';
    const c = a.claim;
    if (c === 'pass') cl.responses[seat] = { claim: 'pass' };
    else if (c === 'win' && o.win) cl.responses[seat] = { claim: 'win' };
    else if (c === 'pung' && o.pung) cl.responses[seat] = { claim: 'pung' };
    else if (c === 'kong' && o.kong) cl.responses[seat] = { claim: 'kong' };
    else if (c === 'chow' && o.chows) {
      const ks = a.kinds || [];
      const ch = o.chows.find((x) => x[0] === ks[0] && x[1] === ks[1]);
      if (!ch) return 'bad chow';
      cl.responses[seat] = { claim: 'chow', kinds: ch };
    } else return 'illegal claim';
    this._resolveClaim(false);
    return null;
  }
  passAll() { // claim clock ran out
    if (this.phase !== 'claim') return;
    for (const s of Object.keys(this.claim.options)) if (!this.claim.responses[s]) this.claim.responses[s] = { claim: 'pass' };
    this._resolveClaim(true);
  }
  _pri(seat, claim) {
    if (claim === 'win') return PRI.win - ((seat - this.claim.from + 4) % 4);
    return PRI[claim] || 0;
  }
  _resolveClaim() {
    const cl = this.claim;
    let best = null, bestP = 0, pendingMax = 0, winners = [];
    for (const s of Object.keys(cl.options)) {
      const seat = +s, r = cl.responses[seat], o = cl.options[seat];
      if (!r) {
        const p = o.win ? this._pri(seat, 'win') : (o.pung || o.kong) ? PRI.pung : PRI.chow;
        pendingMax = Math.max(pendingMax, p);
      } else if (r.claim !== 'pass') {
        const p = this._pri(seat, r.claim);
        if (r.claim === 'win') winners.push(seat);
        if (p > bestP) { bestP = p; best = { seat, ...r }; }
      }
    }
    // With multiple winners allowed we must hear from everyone who could win.
    if (this.opts.multiWin && winners.length && pendingMax >= 200 + 90) return;
    if (pendingMax > bestP) return;                 // someone with a stronger right hasn't answered
    if (!best) {
      if (cl.rob) return this._finishKong(cl.rob.seat);
      return this._advance();
    }
    const { seat } = best, from = cl.from, uid = cl.uid, kind = cl.kind;
    if (best.claim === 'win') {
      const who = this.opts.multiWin ? winners.sort((a, b) => this._pri(b, 'win') - this._pri(a, 'win')) : [seat];
      const list = who.map((s) => ({ seat: s, score: this._winScore(s, kind, false, cl.rob ? { robKong: true } : {}) }));
      this.ev({ t: 'call', seat, call: 'win' });
      return this._endWin(list, from, uid);
    }
    this.discards[from].pop();
    this.anyMeld = true;
    const take = (k) => { const i = this.hands[seat].findIndex((u) => this.kinds[u] === k); return this.hands[seat].splice(i, 1)[0]; };
    this.claim = null; this.turn = seat; this.drawn = null; this.canKong = false;
    if (best.claim === 'pung') {
      const uids = [take(kind), take(kind), uid];
      this.melds[seat].push({ type: 'pung', kind, uids, from, concealed: false, claimed: uid });
      this._noteLiability(seat, from);
      this.ev({ t: 'call', seat, call: 'pung', kind });
      this.phase = 'discard';
    } else if (best.claim === 'kong') {
      const uids = [take(kind), take(kind), take(kind), uid];
      this.melds[seat].push({ type: 'kong', kind, uids, from, concealed: false, claimed: uid });
      this._noteLiability(seat, from);
      this.ev({ t: 'call', seat, call: 'kong', kind });
      this.drawCtx = { kong: 0, flower: false };
      this._finishKong(seat);
    } else {
      const [a, b] = best.kinds;
      const uids = [take(a), take(b), uid].sort((x, y) => this.kinds[x] - this.kinds[y]);
      this.melds[seat].push({ type: 'chow', kind: Math.min(a, b, kind), uids, from, concealed: false, claimed: uid });
      this.ev({ t: 'call', seat, call: 'chow', kind });
      this.phase = 'discard';
    }
  }
  // 包自摸: whoever feeds the third dragon pung or fourth wind pung pays for everyone
  // if that hand then goes out self-drawn as great dragons / great winds.
  _noteLiability(seat, from) {
    if (this.tw) return;
    const ms = this.melds[seat].filter((m) => m.type !== 'chow' && !m.concealed);
    const dragons = ms.filter((m) => m.kind >= 31 && m.kind < 34).length;
    const winds = ms.filter((m) => m.kind >= 27 && m.kind < 31).length;
    const last = ms[ms.length - 1];
    if (dragons === 3 && last.kind >= 31) this.liable[seat] = { seat: from, id: 'bigThreeDragons' };
    if (winds === 4 && last.kind >= 27 && last.kind < 31) this.liable[seat] = { seat: from, id: 'bigFourWinds' };
  }

  _selfKong(seat, kind) {
    if (this.phase !== 'discard' || this.turn !== seat || !this.canKong) return 'cannot kong now';
    if (this.live() === 0) return 'no tiles left';
    const mine = this.hands[seat].filter((u) => this.kinds[u] === kind);
    const pung = this.melds[seat].find((m) => m.type === 'pung' && m.kind === kind);
    let robbable;
    if (mine.length === 4) {
      this.hands[seat] = this.hands[seat].filter((u) => this.kinds[u] !== kind);
      this.melds[seat].push({ type: 'kong', kind, uids: mine, from: seat, concealed: true });
      this.anyMeld = true;
      this.ev({ t: 'call', seat, call: 'kong', concealed: true });
      robbable = 'orphans';
    } else if (pung && mine.length >= 1) {
      const uid = mine[0];
      this.hands[seat].splice(this.hands[seat].indexOf(uid), 1);
      pung.type = 'kong'; pung.uids.push(uid); pung.added = uid;
      this.ev({ t: 'call', seat, call: 'kong', kind, added: true });
      robbable = 'any';
    } else return 'no kong available';
    this.drawn = null;
    // Robbing the kong (搶槓). A concealed kong can only be robbed by thirteen orphans.
    const options = {};
    for (let d = 1; d <= 3; d++) {
      const p = (seat + d) % 4;
      if (robbable === 'orphans') {
        if (this.melds[p].length) continue;
        const c = countsOf([...this.hands[p].map((u) => this.kinds[u]), kind]);
        if (!isThirteenOrphans(c)) continue;
      }
      const sc = this._winScore(p, kind, false, { robKong: true });
      if (sc) options[p] = { win: { faan: sc.faan, rob: true } };
    }
    if (Object.keys(options).length) {
      this.phase = 'claim';
      const uid = robbable === 'any' ? pung.added : mine[0];
      this.claim = { uid, kind, from: seat, options, responses: {}, rob: { seat } };
    } else this._finishKong(seat);
    return null;
  }
  _finishKong(seat) {
    this.claim = null; this.turn = seat;
    const uid = this._back();
    if (!uid) return this._endDraw();
    this.hands[seat].push(uid);
    this.drawCtx = { kong: this.drawCtx.kong + 1, flower: false };
    this.ev({ t: 'draw', seat, uid, back: true });
    this._settleDraw(seat, uid);
  }

  _selfWin(seat) {
    if (this.phase !== 'discard' || this.turn !== seat || this.drawn == null) return 'cannot win now';
    let sc = this._winScore(seat, this.kinds[this.drawn], true);
    if (!sc && !this.tw && this.flowers[seat].length === 7) sc = scoreFlowerWin(7, this.opts);
    if (!sc) return 'not a winning hand';
    this.ev({ t: 'call', seat, call: 'win', self: true });
    this._endWin([{ seat, score: sc }], -1, this.drawn);
    return null;
  }

  _endWin(list, from, uid) {
    const deltas = [0, 0, 0, 0];
    const winners = list.map(({ seat, score }) => {
      let liable = -1;
      const L = this.liable[seat];
      if (from < 0 && L && score.items.some((it) => it.id === L.id)) liable = L.seat;
      // Without payment there is nothing to settle: the winner simply chalks up a hand.
      const pay = this.opts.scoring === false ? [0, 1, 2, 3].map((s) => (s === seat ? 1 : 0))
        : this.tw ? paymentsTaiwan(seat, from, score.faan, this.dealer, this.streak) : payments(seat, from, score.faan, this.opts, liable, list.map((w) => w.seat));
      for (let s = 0; s < 4; s++) deltas[s] += pay[s];
      // in the Taiwanese game the dealer's seat adds tai between the dealer and each of the others
      const dealerPlus = this.tw && (seat === this.dealer || from < 0 || from === this.dealer) ? dealerTai(this.streak) : 0;
      return { seat, faan: score.faan, raw: score.raw, limit: score.limit, items: score.items, liable, dealerPlus };
    });
    this.phase = 'end'; this.claim = null;
    this.result = { type: 'win', winners, from, selfDrawn: from < 0, uid, kind: uid ? this.kinds[uid] : null, deltas };
    this.ev({ t: 'end', result: 'win', seat: winners[0].seat });
  }
  _endDraw() {
    this.phase = 'end'; this.claim = null;
    this.result = { type: 'draw', winners: [], from: -1, deltas: [0, 0, 0, 0] };
    this.ev({ t: 'end', result: 'draw' });
  }

  // ---------- personalised snapshot ----------
  view(seat) {
    const faces = {};
    const show = (u) => { faces[u] = this.kinds[u]; };
    const end = this.phase === 'end';
    for (let s = 0; s < 4; s++) {
      this.flowers[s].forEach(show); this.discards[s].forEach(show);
      if (s === seat || end) this.hands[s].forEach(show);
      for (const m of this.melds[s]) if (!m.concealed || s === seat || end) m.uids.forEach(show);
    }
    if (this.claim && this.claim.rob && this.claim.options[seat]) show(this.claim.uid);
    if (this.result && this.result.uid) show(this.result.uid);
    return {
      no: this.no, dealer: this.dealer, roundWind: this.roundWind, dice: this.dice, brk: this.brk, breakSeat: this.breakSeat,
      wallOrder: this.wallOrder, wallLeft: this.live(), sets: this.sets,
      phase: this.phase, turn: this.turn, drawn: this.drawn,
      hands: this.hands, flowers: this.flowers, discards: this.discards,
      melds: this.melds.map((ms) => ms.map((m) => ({ type: m.type, uids: m.uids, from: m.from, concealed: m.concealed, claimed: m.claimed, added: m.added }))),
      lastDiscard: this.lastDiscard,
      claim: this.claim ? { uid: this.claim.uid, from: this.claim.from, rob: !!this.claim.rob, waiting: Object.keys(this.claim.options).filter((s) => !this.claim.responses[s]).map(Number).length } : null,
      faces, options: seat >= 0 ? this.options(seat) : {}, result: this.result,
    };
  }

  // Tile conservation check, used by the soak tests.
  audit() {
    const seen = new Set();
    const add = (u) => { if (seen.has(u)) throw new Error('duplicate tile ' + u); seen.add(u); };
    for (let i = 0; i < 144; i++) if (!this.taken[i]) add(this.wallOrder[i]);
    for (let s = 0; s < 4; s++) {
      this.hands[s].forEach(add); this.flowers[s].forEach(add); this.discards[s].forEach(add);
      this.melds[s].forEach((m) => m.uids.forEach(add));
    }
    if (seen.size !== 144) throw new Error('tile count ' + seen.size);
    if (this.phase !== 'end' && this.phase !== 'dealing') for (let s = 0; s < 4; s++) {
      const want = 3 * (this.sets - this.melds[s].length) + 1 + (this.phase === 'discard' && this.turn === s ? 1 : 0);
      if (this.hands[s].length !== want) throw new Error(`seat ${s} has ${this.hands[s].length} tiles, want ${want} (${this.phase})`);
    }
  }
}

// Test hook: re-face tiles after the deal so a hand starts from an exact position.
// spec = { hands: ['1d 2d …' ×4 by seat], live: 'next draws', back: 'replacement draws' }
export function rigHand(h, spec, parse) {
  for (let u = 1; u <= 144; u++) if (h.kinds[u] >= 34) h.kinds[u] = 4;
  (spec.hands || []).forEach((str, s) => { const ks = parse(str); h.hands[s].forEach((u, i) => { if (ks[i] != null) h.kinds[u] = ks[i]; }); });
  const front = []; for (let i = 0; i < 144 && front.length < 30; i++) if (!h.taken[i]) front.push(h.wallOrder[i]);
  parse(spec.live || '').forEach((k, i) => { h.kinds[front[i]] = k; });
  const back = []; for (let st = 71; st >= 0 && back.length < 12; st--) for (const i of [st * 2, st * 2 + 1]) if (!h.taken[i]) back.push(h.wallOrder[i]);
  parse(spec.back || '').forEach((k, i) => { h.kinds[back[i]] = k; });
}

// The tiles are shuffled with the system's cryptographic randomness rather than Math.random. Math.random never
// repeats in practice either, but its future (and past) output can be worked out from enough of what it has produced,
// and every player is sent the shuffled tile ids. Drawn this way, what a player can see says nothing about the wall.
const pool = new Uint32Array(128);
let unused = 0;
export function random() {
  const c = globalThis.crypto;
  if (!c || !c.getRandomValues) return Math.random();
  if (unused < 2) { c.getRandomValues(pool); unused = pool.length; }
  return ((pool[--unused] >>> 5) * 67108864 + (pool[--unused] >>> 6)) / 9007199254740992;   // 53 random bits in [0, 1)
}

// Fisher-Yates: every ordering equally likely.
export function shuffle(a, rng = random) {
  for (let i = a.length - 1; i > 0; i--) { const j = (rng() * (i + 1)) | 0; [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}
