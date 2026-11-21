// A table: seats, house rules, the running game, timers for bots / claim clocks, and broadcasting.
import { Hand, rigHand, random } from './game.js';
import { parseTiles } from '../shared/tiles.js';
import { TUTORIAL, TUTORIAL_TW } from '../shared/tutorial.js';
import { botAct } from './bot.js';
import { DEFAULT_OPTS } from '../shared/rules.js';

const FAST = typeof process !== 'undefined' && process.env && process.env.MJ_FAST ? +process.env.MJ_FAST : 0;   // test hook: shrink every delay
const RIG = typeof process !== 'undefined' && process.env && process.env.MJ_RIG ? JSON.parse(process.env.MJ_RIG) : null;   // tests only
const ms = (n) => (FAST ? Math.max(5, n / FAST) : n);
const DEAL_MS = 10500, FLOWER_MS = 650;
const BOT_NAMES = ['阿發 Ah Fat', '梅姐 Mui', '強哥 Keung', '芳姨 Fong', '明仔 Ming', '珍姐 Jan'];
const rnd = (a, b) => a + Math.random() * (b - a);
const MAX_CLIENTS = 12;                 // four players and a few people watching
// Names come from strangers: no control or direction-override characters, sixteen characters at most.
// Send to one socket, unless it has stopped listening: a reader that falls far behind is skipped, then dropped,
// so nobody can make the server hoard messages for them.
function push(ws, str) {
  if (!ws) return;
  const queued = ws.bufferedAmount || 0;
  if (queued > 1 << 20) { try { ws.terminate(); } catch {} return; }
  if (queued > 1 << 18) return;
  try { ws.send(str); } catch {}
}
export const cleanName = (n) => String(n ?? '').replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2066-\u2069\ufeff]/g, '').trim().slice(0, 16);

const OPT_RANGE = {
  variant: ['hk', 'tw'], scoring: [true, false], minFaan: [0, 1, 2, 3, 4], faanCap: [8, 10, 13], fullPay: [true, false], sevenPairs: [true, false], multiWin: [true, false],
  rounds: [0, 1, 2, 4], claimSeconds: [8, 12, 20, 30, 60], turnSeconds: [0, 20, 30, 60], sortHelp: [true, false], botSpeed: [1, 2, 3],
};

// In the lesson the computer players never call and always throw the tile they just drew.
function scriptedAct(h, seat) {
  const o = h.options(seat);
  if (o.claim) return { type: 'pass' };
  if (o.draw) return { type: 'draw' };
  if (o.discard) return { type: 'discard', uid: h.drawn ?? h.hands[seat][h.hands[seat].length - 1] };
  return null;
}

// A private one-person table with a staged deal, for the tutorial.
export function makeTutorialRoom(variant = 'hk') {
  const room = new Room('LEARN', () => {});
  const script = variant === 'tw' ? TUTORIAL_TW : TUTORIAL;
  room.tutorial = script;
  room.opts = { ...room.opts, scoring: true, minFaan: 3, faanCap: 10, fullPay: true, botSpeed: 1 };
  if (variant === 'tw') room.opts.variant = 'tw';
  script.names.forEach((name, i) => { room.seats[i + 1] = { token: null, name, bot: true, auto: false, score: 0, ready: true }; });
  return room;
}

export class Room {
  constructor(code, onEmpty) {
    this.code = code; this.onEmpty = onEmpty;
    this.opts = { ...DEFAULT_OPTS, botSpeed: 2 };
    this.clients = new Map();            // token -> { token, name, ws, seat }
    this.seats = [null, null, null, null]; // { token|null, name, bot, auto, score, ready }
    this.host = null;
    this.phase = 'lobby';                // lobby | playing | handEnd | gameEnd
    this.game = null; this.hand = null;
    this.timers = new Set(); this.actTimers = new Set();
    this.deadline = 0; this.touched = Date.now(); this.log = [];
    this.tutorial = null;                // set for the scripted "Learn to play" table
    this.owner = null;                   // whoever opened the table: host whenever they are here
    this.removed = new Set();            // tokens the host has shown the door
  }

  // ---------- membership ----------
  hasRoomFor(token) {
    if (this.removed.has(token)) return false;
    if (this.clients.has(token)) return true;
    for (const [k, old] of this.clients) if (!old.ws && old.seat < 0) this.clients.delete(k);        // watchers who have gone
    return this.clients.size < MAX_CLIENTS;
  }
  join(ws, token, name) {
    this.touched = Date.now();
    let c = this.clients.get(token);
    const back = !c || !c.ws;            // arriving, or returning after a drop (not just the same tab re-announcing itself)
    if (c) { if (c.ws && c.ws !== ws) { try { c.ws.close(4000, 'replaced'); } catch {} } c.ws = ws; if (name) c.name = name; }
    else { c = { token, name: name || 'Guest', ws, seat: -1, id: Math.random().toString(36).slice(2, 10), call: null }; this.clients.set(token, c); }
    if (!this.owner) this.owner = token;
    this._fixHost();
    let seat = this.seats.findIndex((s) => s && s.token === token);
    if (seat < 0 && this.phase === 'lobby') { seat = this.seats.findIndex((s) => !s); if (seat < 0) seat = this.seats.findIndex((s) => s.bot); if (seat >= 0) this.seats[seat] = this._seat(c); }
    if (seat >= 0) { this.seats[seat].name = c.name; this.seats[seat].auto = false; if (back && this.phase === 'handEnd') this.seats[seat].ready = false; }
    c.seat = seat;
    if (this.phase === 'playing') this._schedule();
    this.broadcast();
    return c;
  }
  _seat(c) { return { token: c.token, name: c.name, bot: false, auto: false, score: 0, ready: false }; }
  leave(ws) {
    for (const c of this.clients.values()) if (c.ws === ws) {
      c.ws = null; c.leftAt = Date.now(); c.call = null;
      if (this.phase === 'lobby') {
        if (c.seat >= 0) this.seats[c.seat] = null;
        this.clients.delete(c.token);
      }
    }
    this._fixHost();
    if (this.phase === 'playing') this._schedule();
    if (this.phase === 'handEnd') this._maybeNextHand(false); else this.broadcast();
    if (![...this.clients.values()].some((c) => c.ws)) this.onEmpty && this.onEmpty(this);
  }
  // The host is whoever opened the table, for as long as they are here; otherwise someone who is.
  _fixHost() {
    const own = this.clients.get(this.owner);
    if (own && own.ws) { this.host = this.owner; return; }
    const h = this.clients.get(this.host);
    if (h && h.ws) return;
    const here = [...this.clients.values()].filter((c) => c.ws);
    const next = here.find((c) => c.seat >= 0) || here[0];
    if (next) this.host = next.token; else if (!h) this.host = null;
  }
  connected(seat) { const s = this.seats[seat]; if (!s || s.bot) return false; const c = this.clients.get(s.token); return !!(c && c.ws); }
  isBotSeat(seat) { const s = this.seats[seat]; return !!s && (s.bot || s.auto); }

  // ---------- messages ----------
  handle(c, m) {
    this.touched = Date.now();
    const isHost = c.token === this.host;
    switch (m.t) {
      case 'sit': {
        if (this.phase !== 'lobby') return;
        const to = m.seat | 0; if (to < 0 || to > 3) return;
        if (this.seats[to] && !this.seats[to].bot) return this.err(c, 'That seat is taken');
        if (c.seat >= 0) this.seats[c.seat] = null;
        this.seats[to] = this._seat(c); c.seat = to; break;
      }
      case 'bot': {
        if (!isHost) return;
        const s = m.seat | 0; if (s < 0 || s > 3) return;
        if (this.phase === 'lobby') {
          if (m.on && !this.seats[s]) {
            const used = new Set(this.seats.filter(Boolean).map((x) => x.name));
            const name = BOT_NAMES.find((n) => !used.has(n)) || 'Bot';
            this.seats[s] = { token: null, name, bot: true, auto: false, score: 0, ready: true };
          } else if (!m.on && this.seats[s] && this.seats[s].bot) this.seats[s] = null;
        } else if (this.seats[s] && !this.seats[s].bot) { this.seats[s].auto = !!m.on; this._schedule(); if (this.phase === 'handEnd') { this._maybeNextHand(false); return; } }
        break;
      }
      case 'takeover': {                    // sit in for a computer player or for someone who has dropped out
        if (this.phase === 'lobby' || c.seat >= 0) return;
        const s = m.seat | 0, p = this.seats[s]; if (!p) return;
        if (!p.bot && this.connected(s)) return this.err(c, 'That seat is taken');
        if (!p.bot) {                       // a dropped friend's seat is kept for them a little while, unless the host says otherwise
          const old = this.clients.get(p.token);
          if (old && !isHost && Date.now() - (old.leftAt || 0) < ms(20000)) return this.err(c, 'That seat is being kept for a moment');
          if (old) old.seat = -1;
        }
        p.token = c.token; p.name = c.name; p.bot = false; p.auto = false; p.ready = false; c.seat = s;
        this._fixHost();
        if (this.phase === 'playing') this._schedule();
        break;
      }
      case 'auto': {
        if (c.seat < 0 || this.phase === 'lobby' || this.tutorial) return;
        this.seats[c.seat].auto = !!m.on; this._schedule();
        if (this.phase === 'handEnd') { this._maybeNextHand(false); return; }
        break;
      }
      case 'leave': {                       // walking away mid-game: the computer takes the seat at once, until they come back
        if (c.seat < 0 || this.phase === 'lobby') return;
        this.seats[c.seat].auto = true; this._schedule();
        if (this.phase === 'handEnd') { this._maybeNextHand(false); return; }
        break;
      }
      case 'shuffle': {                     // draw for seats, as you would with the four winds
        if (!isHost || this.phase !== 'lobby') return;
        for (let i = 3; i > 0; i--) { const j = (random() * (i + 1)) | 0; [this.seats[i], this.seats[j]] = [this.seats[j], this.seats[i]]; }
        for (const cl of this.clients.values()) cl.seat = this.seats.findIndex((x) => x && x.token === cl.token);
        break;
      }
      case 'kick': {
        if (!isHost || this.phase !== 'lobby') return;
        const s = this.seats[m.seat | 0]; if (!s || s.bot || s.token === c.token) return;
        const k = this.clients.get(s.token); this.seats[m.seat | 0] = null; this.removed.add(s.token);
        if (k) { this.clients.delete(k.token); push(k.ws, JSON.stringify({ t: 'error', msg: 'The host removed you from the table.', fatal: true })); const w = k.ws; k.ws = null; if (w) { w.room = w.client = null; } }
        break;
      }
      case 'opts': {
        if (!isHost || this.phase !== 'lobby') return;
        for (const [k, v] of Object.entries(m.opts || {})) if (Object.hasOwn(OPT_RANGE, k) && OPT_RANGE[k].includes(v)) this.opts[k] = v;
        break;
      }
      case 'name': { const n = cleanName(m.name); if (Date.now() - (c.nameAt || 0) < 1000) return; c.nameAt = Date.now(); if (n) { c.name = n; if (c.seat >= 0) this.seats[c.seat].name = n; } break; }
      case 'start': {
        if (!isHost || (this.phase !== 'lobby' && this.phase !== 'gameEnd')) return;
        if (this.seats.some((s) => !s)) return this.err(c, 'Fill all four seats first');
        this._startGame(); return;
      }
      case 'ready': {
        if (this.phase !== 'handEnd' || c.seat < 0) return;
        this.seats[c.seat].ready = true;
        this._maybeNextHand(isHost && m.force); return;
      }
      case 'finish': {                      // the host calls it a night between hands: show the final tally
        if (!isHost || this.phase !== 'handEnd') return;
        this.game.next = null; this.phase = 'gameEnd'; break;
      }
      case 'lobby': {                       // back to choosing seats: the computers get up, and anyone watching may sit
        if (!isHost || this.phase !== 'gameEnd') return;
        this.phase = 'lobby'; this.game = null; this.hand = null;
        this.seats = this.seats.map((s) => (s && s.bot ? null : s));
        for (const s of this.seats) if (s) s.auto = false;
        break;
      }
      case 'order': {                       // a player rearranged their hand; others see the tiles move
        if (!this.hand || c.seat < 0 || !Array.isArray(m.order) || Date.now() - (c.orderAt || 0) < 80) return;
        c.orderAt = Date.now();
        const cur = this.hand.hands[c.seat], o = m.order;
        if (o.length !== cur.length || new Set(o).size !== o.length || !o.every((u) => cur.includes(u))) return;
        this.hand.hands[c.seat] = o.slice();
        this.broadcast(false); return;
      }
      case 'hold': {                        // someone is carrying a tile around; let the table see it move
        const h = this.hand; if (!h || c.seat < 0 || this.phase !== 'playing') return;
        const d = m.h;
        if (d) {
          const okPos = Array.isArray(d.p) && d.p.length === 3 && d.p.every((n) => typeof n === 'number' && Math.abs(n) < 80);
          const mine = h.hands[c.seat].includes(d.uid), claim = h.claim && h.claim.uid === d.uid && !!h.claim.options[c.seat];
          if (!okPos || (!mine && !claim)) return;
        }
        const out = JSON.stringify({ t: 'hold', seat: c.seat, h: d ? { uid: d.uid, p: d.p, flat: !!d.flat } : null });
        for (const o of this.clients.values()) if (o !== c) push(o.ws, out);
        return;
      }
      // ---- the video call: the server only says who is in it and passes their browsers' notes to each other
      case 'call': {
        if (this.tutorial) return;
        c.call = m.on ? { cam: !!m.cam, mic: !!m.mic } : null;
        break;
      }
      case 'rtc': {
        const to = [...this.clients.values()].find((o) => o.id === m.to);
        if (!c.call || c.seat < 0 || !to || !to.call || to.seat < 0 || to === c || typeof m.d !== 'object' || JSON.stringify(m.d).length > 12000) return;
        push(to.ws, JSON.stringify({ t: 'rtc', from: c.id, d: m.d }));
        return;
      }
      case 'emote': { if (c.seat >= 0) this.send({ t: 'emote', seat: c.seat, id: String(m.id).slice(0, 24) }); return; }
      case 'act': {
        if (this.phase !== 'playing' || c.seat < 0 || !this.hand) return;
        const err = this.hand.act(c.seat, m.a || {});
        if (err) return this.err(c, err, true);   // usually a harmless race (a second click, a late pass)
        this._afterAct(); return;
      }
      default: return;
    }
    this.broadcast();
  }
  err(c, msg, soft = false) { push(c.ws, JSON.stringify({ t: 'error', msg, soft })); }

  // ---------- game flow ----------
  _startGame() {
    const start = RIG || this.tutorial ? 0 : (random() * 4) | 0;
    this.game = { handNo: 0, roundWind: 0, dealer: start, startDealer: start, dealerStreak: 0, history: [] };
    for (const s of this.seats) { s.score = 0; s.ready = false; }
    this._startHand();
  }
  _startHand() {
    const g = this.game; g.handNo++;
    this.hand = new Hand({ dealer: g.dealer, roundWind: g.roundWind, opts: this.opts.scoring === false ? { ...this.opts, minFaan: 0 } : this.opts, no: g.handNo, streak: g.dealerStreak });
    if (RIG && g.handNo === 1) rigHand(this.hand, RIG, parseTiles);
    if (this.tutorial && g.handNo === 1) rigHand(this.hand, this.tutorial, parseTiles);
    this.phase = 'playing'; this.deadline = 0;
    for (const s of this.seats) s.ready = !!s.bot;
    this.broadcast();
    this._later(DEAL_MS, () => this._flowerLoop());
  }
  _flowerLoop() {
    if (!this.hand || this.hand.phase !== 'dealing') return;
    if (this.hand.flowerStep()) { this.broadcast(); this._later(FLOWER_MS, () => this._flowerLoop()); return; }
    this.hand.beginPlay();
    this._afterAct();
  }
  _afterAct() {
    if (this.hand.phase === 'end') return this._endHand();
    this._schedule();
    this.broadcast();
  }
  _later(t, fn, set = this.timers, exact = false) {
    const id = setTimeout(() => { set.delete(id); try { fn(); } catch (e) { console.error('timer error', e); } }, exact ? Math.max(0, t) : ms(t));
    set.add(id); return id;
  }
  _clearAct() { for (const id of this.actTimers) clearTimeout(id); this.actTimers.clear(); }

  // Arrange for whoever must act next to do so: bots after a human-like pause, absent humans on autopilot,
  // and a clock on claims so one distracted friend cannot freeze the table.
  _schedule() {
    const h = this.hand;
    if (!h || this.phase !== 'playing' || h.phase === 'dealing' || h.phase === 'end') { this._clearAct(); this._waiting = ''; return; }
    // Someone arriving, leaving or reconnecting must not restart anyone's clock. If the table is waiting on exactly
    // who it was waiting on, the timers stand; and the clocks for people run from when the wait began, not from now.
    const stage = [h.no, h.phase, h.turn, h.totalDiscards, h.drawn, h.melds.map((m) => m.length).join('')].join(':');
    if (stage !== this._stage) { this._stage = stage; this._since = Date.now(); }
    const who = h.phase === 'claim' ? Object.keys(h.claim.options).filter((s) => !h.claim.responses[s]) : [h.turn];
    const waiting = stage + '|' + who.map((s) => s + (this.isBotSeat(+s) ? 'c' : this.connected(+s) ? 'p' : 'a')).join();
    if (waiting === this._waiting && this.actTimers.size) return;
    this._waiting = waiting; this._clearAct();
    const left = (t) => this._since + ms(t) - Date.now();
    const speed = [1.6, 1, 0.55][(this.opts.botSpeed || 2) - 1];
    const doAct = (seat, delay, exact) => this._later(delay, () => {
      if (!this.hand || this.hand !== h || h.phase === 'end') return;
      const a = this.tutorial ? scriptedAct(h, seat) : botAct(h, seat); if (!a) return;
      const err = h.act(seat, a); if (err) { console.error('bot action rejected', err, a); return; }
      this._afterAct();
    }, this.actTimers, exact);
    let deadline = 0;
    if (h.phase === 'claim') {
      let humanWaiting = false;
      for (const s of Object.keys(h.claim.options).map(Number)) {
        if (h.claim.responses[s]) continue;
        if (this.isBotSeat(s)) doAct(s, rnd(700, 1300) * speed);
        else humanWaiting = true;        // a friend who has dropped gets the same clock as everyone else, then passes
      }
      if (humanWaiting && !this.tutorial) {      // no clock while someone is learning
        const t = this.opts.claimSeconds * 1000;
        deadline = this._since + ms(t);
        this._later(left(t), () => { if (this.hand === h && h.phase === 'claim') { h.passAll(); this._afterAct(); } }, this.actTimers, true);
      }
    } else {
      const s = h.turn;
      if (this.isBotSeat(s)) doAct(s, (h.phase === 'draw' ? rnd(500, 900) : rnd(900, 2100)) * speed);
      else if (!this.connected(s)) doAct(s, 25000);   // give a dropped friend time to get back before playing for them
      else if (this.opts.turnSeconds > 0) { const t = this.opts.turnSeconds * 1000; deadline = this._since + ms(t); doAct(s, left(t), true); }
    }
    this.deadline = deadline;
  }

  _endHand() {
    this._clearAct(); this.deadline = 0;
    const g = this.game, h = this.hand, r = h.result;
    for (let s = 0; s < 4; s++) this.seats[s].score += r.deltas[s];
    const dealerWon = r.type === 'win' && r.winners.some((w) => w.seat === g.dealer);
    g.history.push({ no: g.handNo, roundWind: g.roundWind, dealer: g.dealer, type: r.type, winners: r.winners.map((w) => ({ seat: w.seat, faan: w.faan })), from: r.from, deltas: r.deltas });
    let over = false;
    if (dealerWon || r.type === 'draw') g.dealerStreak++;
    else {
      g.dealerStreak = 0; g.dealer = (g.dealer + 1) % 4;
      if (g.dealer === g.startDealer) {
        g.roundWind++;
        if (!this.opts.rounds) g.roundWind %= 4;                 // open-ended: the winds just keep coming round
        else if (g.roundWind >= this.opts.rounds) over = true;
      }
    }
    g.next = over ? null : { dealer: g.dealer, roundWind: g.roundWind };
    this.phase = over ? 'gameEnd' : 'handEnd';
    for (const s of this.seats) s.ready = !!s.bot;
    this.broadcast();
    if (!over) this._maybeNextHand(false);
  }
  _maybeNextHand(force) {
    if (this.phase !== 'handEnd') return;
    // The table waits for everyone who is here and playing their own tiles. If all who are here have handed their
    // seats to the computer, any one of them may call for the next hand. With nobody here, it waits for someone to return.
    const here = [0, 1, 2, 3].filter((i) => !this.seats[i].bot && this.connected(i));
    const playing = here.filter((i) => !this.seats[i].auto);
    const go = playing.length ? playing.every((i) => this.seats[i].ready) : here.some((i) => this.seats[i].ready);
    if (here.length && (force || go)) this._startHand();
    else this.broadcast();
  }

  // ---------- broadcasting ----------
  publicState() {
    const g = this.game;
    return {
      code: this.code, phase: this.phase, opts: this.opts,
      seats: this.seats.map((s, i) => s && { name: s.name, bot: s.bot, auto: s.auto, score: s.score, ready: s.ready, connected: s.bot || this.connected(i), host: s.token === this.host, ...this._callOf(s) }),
      game: g && { handNo: g.handNo, roundWind: g.roundWind, dealer: g.dealer, startDealer: g.startDealer, dealerStreak: g.dealerStreak, history: g.history, next: g.next },
      spectators: [...this.clients.values()].filter((c) => c.ws && c.seat < 0).length,
    };
  }
  _callOf(s) { const c = s.bot ? null : this.clients.get(s.token); return c && c.ws ? { id: c.id, call: c.call } : { id: null, call: null }; }
  broadcast(withEvents = true) {
    const room = this.publicState();
    const events = withEvents && this.hand ? this.hand.events.splice(0) : [];
    for (const c of this.clients.values()) {
      if (!c.ws) continue;
      const msg = { t: 'state', you: { seat: c.seat, host: c.token === this.host, name: c.name, id: c.id }, room, hand: this.hand ? this.hand.view(c.seat) : null, events, now: Date.now(), deadline: this.deadline };
      push(c.ws, JSON.stringify(msg));
    }
  }
  send(msg) { const s = JSON.stringify(msg); for (const c of this.clients.values()) push(c.ws, s); }
  destroy() { for (const id of this.timers) clearTimeout(id); this._clearAct(); }
}
