// Soak test: bots play full hands; every step is audited for tile conservation and legal state.
import { Hand } from '../server/game.js';
import { botAct } from '../server/bot.js';
import { DEFAULT_OPTS } from '../shared/rules.js';

function mulberry(a) { return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

export function playHand(seed, opts = { ...DEFAULT_OPTS, scoring: true }, dealer = seed % 4) {
  const h = new Hand({ dealer, roundWind: (seed >> 2) % 4, opts, rng: mulberry(seed) });
  h.audit();
  while (h.flowerStep()) h.audit();
  h.beginPlay();
  let steps = 0;
  while (h.phase !== 'end') {
    if (++steps > 2000) throw new Error('hand did not finish, seed ' + seed);
    let acted = false;
    const order = h.phase === 'claim' ? Object.keys(h.claim.options).map(Number) : [h.turn];
    for (const s of order) {
      const a = botAct(h, s);
      if (!a) continue;
      const err = h.act(s, a);
      if (err) throw new Error(`seed ${seed}: seat ${s} ${JSON.stringify(a)} -> ${err}`);
      acted = true;
      if (h.phase !== 'claim') break;
    }
    if (!acted) throw new Error('nobody could act, seed ' + seed + ' phase ' + h.phase);
    h.audit();
  }
  const d = h.result.deltas;
  if (d[0] + d[1] + d[2] + d[3] !== 0) throw new Error('payments do not sum to zero, seed ' + seed);
  return h;
}

if (process.argv[1].endsWith('sim.test.js')) {
  const N = +(process.argv[2] || 3000);
  const t0 = Date.now();
  const stats = { win: 0, draw: 0, self: 0, faan: {}, items: {}, turns: 0 };
  for (let i = 1; i <= N; i++) {
    const h = playHand(i);
    if (h.result.type === 'draw') stats.draw++;
    else {
      stats.win++; if (h.result.selfDrawn) stats.self++;
      const w = h.result.winners[0];
      stats.faan[w.faan] = (stats.faan[w.faan] || 0) + 1;
      for (const it of w.items) stats.items[it.en.replace(/ ×\d/, '')] = (stats.items[it.en.replace(/ ×\d/, '')] || 0) + 1;
    }
    stats.turns += h.totalDiscards;
  }
  console.log(`${N} hands in ${Date.now() - t0}ms: ${stats.win} wins (${stats.self} self-drawn), ${stats.draw} draws, avg ${(stats.turns / N).toFixed(1)} discards/hand`);
  console.log('faan:', JSON.stringify(stats.faan));
  console.log('patterns:', Object.entries(stats.items).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join(', '));
  console.log('sim OK');
}
