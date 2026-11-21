// Fuzz: players take random *legal* actions (any offered claim, kong, win or discard), with every house-rule
// combination, to reach engine paths that sensible play rarely does. Audited after every step.
import { Hand } from '../server/game.js';
import { DEFAULT_OPTS } from '../shared/rules.js';
import { chooseDiscard } from '../server/bot.js';

function rng32(a) { return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const N = +(process.argv[2] || 1500);
const stats = { win: 0, draw: 0, rob: 0, kong: 0, multi: 0, liable: 0, limit: 0, flowerWin: 0, claims: { pung: 0, chow: 0, kong: 0, win: 0 } };
for (let seed = 1; seed <= N; seed++) {
  const r = rng32(seed * 7919);
  const pick = (a) => a[(r() * a.length) | 0];
  const opts = { ...DEFAULT_OPTS, scoring: true, minFaan: pick([0, 0, 1, 3]), faanCap: pick([8, 10, 13]), fullPay: r() < 0.5, multiWin: r() < 0.5, sevenPairs: r() < 0.5 };
  const h = new Hand({ dealer: seed % 4, roundWind: (seed >> 2) % 4, opts, rng: r });
  while (h.flowerStep()) h.audit();
  h.beginPlay();
  let steps = 0;
  while (h.phase !== 'end') {
    if (++steps > 3000) throw new Error('no end, seed ' + seed);
    if (h.phase === 'claim') {
      const pending = Object.keys(h.claim.options).map(Number).filter((s) => !h.claim.responses[s]);
      if (!pending.length) throw new Error('claim phase with nobody pending, seed ' + seed);
      if (r() < 0.03) { h.passAll(); h.audit(); continue; }           // the clock runs out
      const s = pick(pending), o = h.options(s).claim, choices = [{ type: 'pass' }];
      if (o.win) choices.push({ type: 'claim', claim: 'win' }, { type: 'claim', claim: 'win' }, { type: 'claim', claim: 'win' });
      if (o.pung) choices.push({ type: 'claim', claim: 'pung' });
      if (o.kong) choices.push({ type: 'claim', claim: 'kong' }, { type: 'claim', claim: 'kong' });
      for (const ch of o.chows || []) choices.push({ type: 'claim', claim: 'chow', kinds: ch });
      const a = pick(choices), err = h.act(s, a);
      if (err) throw new Error(`seed ${seed}: ${JSON.stringify(a)} -> ${err}`);
      if (a.claim && a.claim !== 'win') stats.claims[a.claim]++;
    } else {
      const s = h.turn, o = h.options(s);
      let a;
      if (o.draw) a = { type: 'draw' };
      else if (o.win && r() < 0.9) a = { type: 'win' };
      else if (o.kongs && r() < 0.85) { a = { type: 'kong', kind: pick(o.kongs).kind }; stats.kong++; }
      else if (o.discard) a = { type: 'discard', uid: r() < 0.88 ? chooseDiscard(h, s) : pick(h.hands[s]) };   // mostly sensible, sometimes wild
      else throw new Error('seat to move has no options, seed ' + seed + ' ' + h.phase);
      const err = h.act(s, a);
      if (err) throw new Error(`seed ${seed}: ${JSON.stringify(a)} -> ${err}`);
      // illegal attempts must be refused without changing anything
      if (r() < 0.05 && h.phase !== 'end') { const bad = h.act((h.turn + 1 + ((r() * 3) | 0)) % 4, { type: 'discard', uid: 1 + ((r() * 144) | 0) }); if (h.phase !== 'claim' && bad === null) throw new Error('out-of-turn discard accepted, seed ' + seed); }
    }
    h.audit();
  }
  const res = h.result, d = res.deltas;
  if (d[0] + d[1] + d[2] + d[3] !== 0) throw new Error('payments not zero-sum, seed ' + seed);
  if (res.type === 'draw') { stats.draw++; if (h.wallCount() !== 0) throw new Error('draw with tiles left, seed ' + seed); continue; }
  stats.win++;
  if (res.winners.length > 1) stats.multi++;
  for (const w of res.winners) {
    if (w.faan < opts.minFaan && !w.items.some((i) => /Flowers/i.test(i.id))) throw new Error(`won below the minimum (${w.faan} < ${opts.minFaan}), seed ${seed}`);
    if (w.faan > opts.faanCap) throw new Error('over the cap, seed ' + seed);
    if (d[w.seat] <= 0) throw new Error('winner not paid, seed ' + seed);
    if (w.items.some((i) => i.id === 'robKong')) stats.rob++;
    if (w.items.some((i) => i.id === 'sevenFlowers' || i.id === 'eightFlowers')) stats.flowerWin++;
    if (w.liable >= 0) stats.liable++;
    if (w.limit) stats.limit++;
    const tiles = h.hands[w.seat].length + h.melds[w.seat].length * 3 + (res.selfDrawn ? 0 : 1);
    if (tiles !== 14 && !w.items.some((i) => i.id === 'eightFlowers' || i.id === 'sevenFlowers')) throw new Error(`winner holds ${tiles} tiles, seed ${seed}`);
  }
  if (!res.selfDrawn && !opts.fullPay && res.winners.length === 1 && d.filter((x) => x < 0).length !== 3) throw new Error('半銃: all three should pay, seed ' + seed);
  if (!res.selfDrawn && opts.fullPay && d.filter((x) => x < 0).length !== 1) throw new Error('全銃: only the discarder should pay, seed ' + seed);
}
console.log(`fuzz OK: ${N} hands — ${stats.win} wins, ${stats.draw} draws, ${stats.kong} kongs declared, ${stats.rob} robbed kongs, ${stats.multi} double wins, ${stats.limit} limit hands, ${stats.flowerWin} flower wins; claims ${JSON.stringify(stats.claims)}`);
