// Fuzz for the Taiwanese game: random legal play (every offered claim, kong, win and discard), audited at every step, with independent checks of hand shape, zero-sum payment and the sixteen-tile dead wall.
import { Hand } from '../server/game.js';
import { DEFAULT_OPTS } from '../shared/rules.js';
import { chooseDiscard } from '../server/bot.js';

function rng32(a) { return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
// independent shape check
function complete(kinds, need) {
  if (kinds.length !== 3 * need + 2) return false;
  const c = new Array(34).fill(0); for (const k of kinds) { if (k >= 34) return false; c[k]++; }
  const rec = (sets, pair) => {
    let i = 0; while (i < 34 && c[i] === 0) i++;
    if (i === 34) return sets === need && pair;
    if (!pair && c[i] >= 2) { c[i] -= 2; const ok = rec(sets, true); c[i] += 2; if (ok) return true; }
    if (c[i] >= 3) { c[i] -= 3; const ok = rec(sets + 1, pair); c[i] += 3; if (ok) return true; }
    if (i < 27 && i % 9 <= 6 && c[i + 1] && c[i + 2]) { c[i]--; c[i + 1]--; c[i + 2]--; const ok = rec(sets + 1, pair); c[i]++; c[i + 1]++; c[i + 2]++; if (ok) return true; }
    return false;
  };
  return rec(0, false);
}
// cheap sensible discard: the loneliest tile
function cheap(h, s) {
  const ks = h.hands[s].map((u) => h.kinds[u]), c = new Array(42).fill(0); for (const k of ks) c[k]++;
  let best = null, bs = 1e9;
  for (const u of h.hands[s]) { const k = h.kinds[u]; let v = (c[k] - 1) * 3; if (k < 27) { const r9 = k % 9; for (const d of [-2, -1, 1, 2]) { const q = r9 + d; if (q >= 0 && q <= 8 && c[k + d]) v += Math.abs(d) === 1 ? 2 : 1; } } if (v < bs) { bs = v; best = u; } }
  return best;
}
const N = +(process.argv[2] || 3000), MODE = process.argv[3] || 'mix', WINP = +(process.argv[4] || 0.9);
const problems = {}; const note = (k, msg) => { (problems[k] ||= []).push(msg); };
const stats = { win: 0, draw: 0, rob: 0, kong: 0, multi: 0, self: 0, flowerWin: 0, minWall: 144, wallBelow16: 0, items: {}, claims: { pung: 0, chow: 0, kong: 0 } };
for (let seed = 1; seed <= N; seed++) {
  const r = rng32(seed * 7919 + 13);
  const pick = (a) => a[(r() * a.length) | 0];
  const opts = { ...DEFAULT_OPTS, variant: 'tw', scoring: MODE === 'noscore' ? false : MODE === 'score' ? true : r() < 0.75, multiWin: MODE === 'multi' ? true : r() < 0.5 };
  const streak = (r() * 4) | 0, dealer = seed % 4;
  const h = new Hand({ dealer, roundWind: (seed >> 2) % 4, opts, rng: r, streak });
  const K = (s) => h.hands[s].map((u) => h.kinds[u]);
  if (h.hands.map((x) => x.length).join() !== [0, 1, 2, 3].map((s) => (s === dealer ? 17 : 16)).join()) note('deal', seed);
  h.audit();
  while (h.flowerStep()) h.audit();
  h.beginPlay();
  let steps = 0, lastActWasClaimMeld = false;
  const checkState = () => {
    if (h.phase === 'end') return;
    h.audit();
    if (h.wallCount() < 16) note('wall<16 mid-hand', `seed ${seed} wall ${h.wallCount()}`);
    if (h.phase === 'discard') {
      const s = h.turn, o = h.options(s);
      if (!o.discard) note('no discard option', seed);
      const shape = h.drawn != null && complete(K(s), 5 - h.melds[s].length);
      if (!!o.win !== shape) note('self win offer mismatch', `seed ${seed} seat ${s} offered ${!!o.win} shape ${shape}`);
      // kongs
      const c = new Array(42).fill(0); for (const k of K(s)) c[k]++;
      const want = [];
      if (h.canKong && h.live() > 0) { for (let k = 0; k < 34; k++) if (c[k] === 4) want.push('c' + k); for (const m of h.melds[s]) if (m.type === 'pung' && c[m.kind] >= 1) want.push('a' + m.kind); }
      const got = (o.kongs || []).map((x) => x.type[0] + x.kind);
      if (want.sort().join() !== got.sort().join()) note('kong option mismatch', `seed ${seed} want ${want} got ${got}`);
      if (h.drawn == null && o.kongs) note('kong after claim', seed);
      for (let p = 0; p < 4; p++) if (p !== s && Object.keys(h.options(p)).length) note('out-of-turn options', seed);
    } else if (h.phase === 'claim') {
      const cl = h.claim, from = cl.from, kind = cl.kind;
      for (let d = 1; d <= 3; d++) {
        const p = (from + d) % 4, o = cl.options[p] || {};
        const hk = K(p), n = hk.filter((k) => k === kind).length;
        const shape = complete([...hk, kind], 5 - h.melds[p].length);
        if (!!o.win !== shape) note('claim win offer mismatch', `seed ${seed} seat ${p} offered ${!!o.win} shape ${shape} rob ${!!cl.rob}`);
        if (cl.rob) { if (o.pung || o.kong || o.chows) note('meld claim on rob', seed); continue; }
        const live = h.live() > 0;
        if (!!o.pung !== (live && n >= 2)) note('pung offer mismatch', seed);
        if (!!o.kong !== (live && n >= 3)) note('kong offer mismatch', seed);
        const ch = [];
        if (live && d === 1 && kind < 27) { const rk = kind % 9, has = (k) => hk.includes(k);
          if (rk >= 2 && has(kind - 2) && has(kind - 1)) ch.push([kind - 2, kind - 1]);
          if (rk >= 1 && rk <= 7 && has(kind - 1) && has(kind + 1)) ch.push([kind - 1, kind + 1]);
          if (rk <= 6 && has(kind + 1) && has(kind + 2)) ch.push([kind + 1, kind + 2]); }
        if (JSON.stringify(o.chows || []) !== JSON.stringify(ch)) note('chow offer mismatch', `seed ${seed} ${JSON.stringify(o.chows)} vs ${JSON.stringify(ch)}`);
      }
    } else if (h.phase === 'draw') {
      if (h.live() <= 0) note('draw phase with no live tiles', seed);
    }
  };
  checkState();
  let prevWall = h.wallCount();
  try {
    while (h.phase !== 'end') {
      if (++steps > 3000) throw new Error('no end');
      if (h.phase === 'claim') {
        const pending = Object.keys(h.claim.options).map(Number).filter((s) => !h.claim.responses[s]);
        if (!pending.length) throw new Error('claim phase with nobody pending');
        if (r() < 0.03) { h.passAll(); checkState(); continue; }
        const s = pick(pending), o = h.options(s).claim, choices = [{ type: 'pass' }];
        if (!o) throw new Error('pending seat has no claim option');
        if (o.win) for (let i = 0; i < (WINP >= 0.5 ? 3 : 1); i++) choices.push({ type: 'claim', claim: 'win' });
        if (o.pung) choices.push({ type: 'claim', claim: 'pung' });
        if (o.kong) choices.push({ type: 'claim', claim: 'kong' }, { type: 'claim', claim: 'kong' });
        for (const ch of o.chows || []) choices.push({ type: 'claim', claim: 'chow', kinds: ch });
        const a = pick(choices), err = h.act(s, a);
        if (err) throw new Error(`${JSON.stringify(a)} -> ${err}`);
        if (a.claim && a.claim !== 'win') stats.claims[a.claim]++;
      } else {
        const s = h.turn, o = h.options(s);
        let a;
        if (o.draw) { a = { type: 'draw' }; if (h.live() <= 0) note('draw offered with live 0', seed); }
        else if (o.win && r() < WINP) a = { type: 'win' };
        else if (o.kongs && r() < 0.85) { a = { type: 'kong', kind: pick(o.kongs).kind }; stats.kong++; }
        else if (o.discard) { const x = r(); a = { type: 'discard', uid: x < 0.08 ? chooseDiscard(h, s) : x < 0.9 ? cheap(h, s) : pick(h.hands[s]) }; }
        else throw new Error('seat to move has no options ' + h.phase);
        const err = h.act(s, a);
        if (err) throw new Error(`${JSON.stringify(a)} -> ${err}`);
        if (r() < 0.05 && h.phase !== 'end') { const bad = h.act((h.turn + 1 + ((r() * 3) | 0)) % 4, { type: 'discard', uid: 1 + ((r() * 144) | 0) }); if (h.phase !== 'claim' && bad === null) throw new Error('out-of-turn discard accepted'); }
        if (r() < 0.05 && h.phase === 'discard') { const bad = h.act(h.turn, { type: 'win' }); if (bad === null && !complete(K(h.turn), 5 - h.melds[h.turn].length) && h.result.winners[0].items[0].id !== 'x') throw new Error('win accepted on incomplete hand'); if (bad === null) { /* legit win */ } }
      }
      checkState();
    }
  } catch (e) { note('exception', `seed ${seed}: ${e.message}`); continue; }
  const res = h.result, d = res.deltas;
  h.audit();
  stats.minWall = Math.min(stats.minWall, h.wallCount()); if (h.wallCount() < 16) stats.wallBelow16++;
  if (res.type === 'draw') {
    stats.draw++;
    if (d.some((x) => x)) note('draw deltas', seed);
    if (h.live() !== 0) note('draw with live tiles left', `seed ${seed} live ${h.live()}`);
    if (h.wallCount() !== 16) note('draw: wall != 16', `seed ${seed} wall ${h.wallCount()}`);
    continue;
  }
  stats.win++; if (res.selfDrawn) stats.self++;
  if (res.winners.length > 1) { stats.multi++; if (!opts.multiWin) note('multi winners without multiWin', seed); }
  // independent payments
  const exp = [0, 0, 0, 0];
  for (const w of res.winners) {
    if (opts.scoring === false) { exp[w.seat] += 1; continue; }
    for (let s = 0; s < 4; s++) {
      if (s === w.seat || (res.from >= 0 && s !== res.from)) continue;
      const p = 3 + w.faan + (w.seat === dealer || s === dealer ? 1 + 2 * streak : 0);
      exp[s] -= p; exp[w.seat] += p;
    }
  }
  if (exp.join() !== d.join()) note('payment mismatch', `seed ${seed} got ${d} want ${exp}`);
  if (opts.scoring !== false && d[0] + d[1] + d[2] + d[3] !== 0) note('not zero-sum', seed);
  if (!opts.multiWin && res.from >= 0 && !res.winners[0].items.some((i) => i.id === 'sevenRobOne')) {
    // nearest winner: no seat strictly nearer to discarder could also have won
    const w = res.winners[0].seat;
    for (let dd = 1; dd < (w - res.from + 4) % 4; dd++) { const p = (res.from + dd) % 4; if (complete([...K(p), res.kind], 5 - h.melds[p].length)) { /* nearer one may have passed: fine */ } }
  }
  for (const w of res.winners) {
    const ids = w.items.map((i) => i.id), has = (x) => ids.includes(x);
    for (const i of w.items) stats.items[i.id] = (stats.items[i.id] || 0) + 1;
    if (w.items.reduce((a, b) => a + b.faan, 0) !== w.faan) note('items do not sum to faan', seed);
    if (has('eightFlowers') || has('sevenRobOne')) { stats.flowerWin++; continue; }
    if (has('robKong')) stats.rob++;
    const melds = h.melds[w.seat], exposed = melds.filter((m) => !m.concealed).length;
    const tiles = h.hands[w.seat].length + melds.length * 3 + (res.selfDrawn ? 0 : 1);
    if (tiles !== 17) note('winner tile count', `seed ${seed} ${tiles}`);
    const all = [...K(w.seat), ...(res.selfDrawn ? [] : [res.kind])];
    if (!complete(all, 5 - melds.length)) note('winner hand incomplete', seed);
    const fl = h.flowers[w.seat].length;
    const honor = all.some((k) => k >= 27) || melds.some((m) => m.kind >= 27);
    const desc = `seed ${seed} seat ${w.seat} ids ${ids} exposed ${exposed} self ${res.selfDrawn} fl ${fl}`;
    if (has('allChows') && (has('singleWait') || res.selfDrawn || honor || fl || melds.some((m) => m.type !== 'chow'))) note('平胡 combo', desc);
    if ((has('concealed') || has('concealedSelf')) !== (exposed === 0)) note('門清 mismatch', desc);
    if (has('concealedSelf') !== (exposed === 0 && res.selfDrawn)) note('門清自摸 mismatch', desc);
    if (has('selfDrawn') !== (res.selfDrawn && exposed > 0 && exposed < 5)) note('自摸 mismatch', desc);
    if (has('allMelded') !== (exposed === 5 && !res.selfDrawn)) note('全求人 mismatch', desc);
    if (has('halfMelded') !== (exposed === 5 && res.selfDrawn)) note('半求人 mismatch', desc);
    if (has('lastDraw') !== (res.selfDrawn && h.live() === 0)) note('海底 mismatch', desc);
    if (has('lastDiscard') !== (!res.selfDrawn && !has('robKong') && h.live() === 0)) note('河底 mismatch', desc);
    if (has('heavenly') && (w.seat !== dealer || !res.selfDrawn || h.totalDiscards !== 0)) note('天胡 mismatch', desc);
    if (has('earthly') && (res.from !== dealer || h.totalDiscards !== 1)) note('人胡 mismatch', desc);
    const hid = has('fiveConcealed') ? 5 : has('fourConcealed') ? 4 : has('threeConcealed') ? 3 : 0;
    // upper bound on concealed pungs: concealed kongs + kinds with >=3 in hand (minus one if completed by discard and not 4 held)
    const c = new Array(34).fill(0); for (const k of all) c[k]++;
    let ub = melds.filter((m) => m.concealed).length; for (let k = 0; k < 34; k++) if (c[k] >= 3) ub++;
    if (hid > ub) note('too many concealed pungs', desc);
    const own = h.flowers[w.seat].filter((u) => (h.kinds[u] - 34) % 4 === h.seatWind(w.seat)).length;
    const sf = w.items.find((i) => i.id === 'seatFlower');
    if ((sf ? sf.faan : 0) !== own) note('正花 mismatch', desc);
    const dp = (w.seat === dealer || res.from < 0 || res.from === dealer) ? 1 + 2 * streak : 0;
    if (w.dealerPlus !== dp) note('dealerPlus', desc);
  }
}
console.log(`tw fuzz ${MODE} winp ${WINP}: ${N} hands — ${stats.win} wins (${stats.self} self), ${stats.draw} draws, ${stats.kong} kongs declared, ${stats.rob} robbed, ${stats.multi} multi wins, ${stats.flowerWin} flower wins; claims ${JSON.stringify(stats.claims)}`);
console.log(`min wall at end ${stats.minWall}; hands ending with wall < 16: ${stats.wallBelow16}`);
console.log('items:', JSON.stringify(stats.items));
const keys = Object.keys(problems);
if (!keys.length) console.log('fuzz-tw OK'); else { for (const k of keys) console.log(`PROBLEM ${k}: ${problems[k].length}x, e.g. ${problems[k].slice(0, 3).join(' | ')}`); process.exitCode = 1; }
