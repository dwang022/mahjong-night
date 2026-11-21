// Taiwanese sixteen-tile game: hand-checked tai, payments, and a soak of complete hands played by the computer.
import { parseTiles as P } from '../shared/tiles.js';
import { DEFAULT_OPTS, isWinningShape } from '../shared/rules.js';
import { scoreTaiwan, paymentsTaiwan, TW_BASE } from '../shared/taiwan.js';
import { Hand, rigHand } from '../server/game.js';
import { playHand } from './sim.test.js';

let n = 0, fails = 0;
const eq = (name, got, want) => { n++; if (JSON.stringify(got) !== JSON.stringify(want)) { fails++; console.log(`FAIL ${name}: got ${JSON.stringify(got)} want ${JSON.stringify(want)}`); } };
const TW = { ...DEFAULT_OPTS, variant: 'tw', scoring: true };
function sc(concealed, o = {}) {
  const melds = (o.melds || []).map(([type, t, concealed = false]) => ({ type, kind: P(t)[0], concealed }));
  return scoreTaiwan({ concealed: P(concealed), melds, flowers: P(o.flowers || ''), seatWind: o.seat ?? 1, roundWind: o.round ?? 0,
    winKind: P(o.win || concealed.trim().split(/\s+/).pop())[0], selfDrawn: !!o.self, ...o.flags });
}
const ids = (r) => r && r.items.map((i) => `${i.id}:${i.faan}`).sort();

// seventeen tiles: five sets and a pair
eq('17 tiles make a hand', isWinningShape(P('1d 2d 3d 4d 5d 6d 7d 8d 9d 1b 2b 3b 4b 5b 6b E E'), 0, TW), true);
eq('14 tiles do not', isWinningShape(P('1d 2d 3d 4d 5d 6d 7d 8d 9d 1b 2b 3b E E'), 0, TW), false);
eq('incomplete is no hand', sc('1d 2d 3d 4d 5d 6d 7d 8d 9d 1b 2b 3b 4b 5b 7b E E'), null);
// a plain concealed hand off a discard, two-sided wait, with a flower that is not the seat's: 門清 1 only (平胡 needs no flowers)
eq('concealed, off a discard', ids(sc('1d 2d 3d 4d 5d 6d 7d 8d 9d 1b 2b 3b 5c 5c 4b 5b 6b', { flowers: 'F1', win: '6b' })), ['concealed:1']);
// the same with no flowers and no honours: 平胡 2 + 門清 1
eq('平胡', ids(sc('1d 2d 3d 4d 5d 6d 7d 8d 9d 1b 2b 3b 5c 5c 4b 5b 6b', { win: '6b' })), ['allChows:2', 'concealed:1']);
// self-drawn and concealed: 門清自摸 3 (平胡 does not count when self-drawn)
eq('門清自摸', ids(sc('1d 2d 3d 4d 5d 6d 7d 8d 9d 1b 2b 3b 5c 5c 4b 5b 6b', { win: '6b', self: true })), ['concealedSelf:3']);
// closed wait (嵌張): 獨聽 1, so no 平胡
eq('獨聽', ids(sc('1d 2d 3d 4d 5d 6d 7d 8d 9d 1b 2b 3b 5c 5c 4b 6b 5b', { win: '5b' })), ['concealed:1', 'singleWait:1']);
// all pongs, three of them concealed, one suit with honours, seat-wind pong, exposed
eq('碰碰胡 混一色', ids(sc('1d 1d 1d 5d 5d 5d 9d 9d 9d 3d 3d', { melds: [['pung', 'S'], ['pung', 'R']], win: '3d', self: true, seat: 1 })),
  ['allPungs:4', 'dragon0:1', 'halfFlush:4', 'seatWind:1', 'selfDrawn:1', 'threeConcealed:2']);      // waits on 3d and 2d, so no 獨聽
// 全求人: all five sets claimed, won on a discard for the pair
eq('全求人', ids(sc('4c 4c', { melds: [['chow', '1d'], ['chow', '4b'], ['pung', '9c'], ['chow', '2c'], ['pung', '7d']], win: '4c' })), ['allMelded:2']);
// 大三元 and 清一色 values
eq('大三元', ids(sc('1d 2d 3d 5b 5b 7c 8c 9c', { melds: [['pung', 'R'], ['pung', 'G'], ['pung', 'Wh']], win: '9c' })).includes('bigThreeDragons:8'), true);
eq('清一色', ids(sc('1d 2d 3d 4d 5d 6d 7d 8d 9d 1d 2d 3d 5d 5d 7d 8d 9d', { win: '9d', self: true })).includes('fullFlush:8'), true);
// seat flowers and a full set of four
eq('花', ids(sc('1d 2d 3d 4d 5d 6d 7d 8d 9d 1b 2b 3b 5c 5c 4b 5b 6b', { win: '6b', flowers: 'F1 F2 F3 F4 X2', seat: 1 })), ['allFlowers:2', 'concealed:1', 'seatFlower:2']);

// payment: 底 + 台; only the discarder pays; the dealer's tai (1, plus 2 for each hand the deal was held) is between the dealer and the rest
eq('discard, no dealer involved', paymentsTaiwan(2, 3, 4, 0, 0), [0, 0, TW_BASE + 4, -(TW_BASE + 4)]);
eq('dealer discards', paymentsTaiwan(2, 0, 4, 0, 0), [-(TW_BASE + 5), 0, TW_BASE + 5, 0]);
eq('dealer wins self-drawn after holding twice', paymentsTaiwan(0, -1, 3, 0, 2), [3 * (TW_BASE + 8), -(TW_BASE + 8), -(TW_BASE + 8), -(TW_BASE + 8)]);
eq('self-drawn by another: the dealer pays more', paymentsTaiwan(1, -1, 3, 0, 1), [-(TW_BASE + 6), 3 * TW_BASE + 12, -(TW_BASE + 3), -(TW_BASE + 3)]);

// the deal: sixteen each, seventeen for the dealer, and sixteen tiles left unplayed at the end
{
  const h = new Hand({ dealer: 2, opts: TW });
  eq('deal sizes', h.hands.map((x) => x.length), [16, 16, 17, 16]);
  eq('tiles to draw', h.live(), 144 - 65 - 16);
  rigHand(h, { hands: ['1d 2d 3d 4d 5d 6d 7d 8d 9d 1b 2b 3b 4b 5b 6b E', '', '1c 2c 3c 4c 5c 6c 7c 8c 9c 1b 2b 3b 4b 5b 6b S E'] }, P);
  while (h.flowerStep());
  h.beginPlay();
  const east = h.hands[2].find((u) => h.kinds[u] === 27);
  h.act(2, { type: 'discard', uid: east });
  eq('a finished sixteen-tile hand may take the discard', !!(h.options(0).claim && h.options(0).claim.win), true);
  h.act(0, { type: 'claim', claim: 'win' });
  for (const s of [1, 3]) if (h.phase === 'claim' && h.options(s).claim) h.act(s, { type: 'pass' });
  eq('and the dealer who threw it pays 底 + 台 + the dealer tai', h.result && h.result.deltas[2] === -h.result.deltas[0] && h.result.deltas[0] === TW_BASE + h.result.winners[0].faan + 1 && h.result.winners[0].dealerPlus === 1, true);
}
// the last tile that may be drawn is a flower: there is no replacement for it, and the hand is drawn
{
  const h = new Hand({ dealer: 0, opts: TW });
  while (h.flowerStep()); h.beginPlay();
  let guard = 0;
  while (h.phase !== 'end' && guard++ < 400) {
    if (h.phase === 'claim') { for (const s of Object.keys(h.claim.options)) if (h.phase === 'claim' && !h.claim.responses[s]) h.act(+s, { type: 'pass' }); continue; }
    if (h.live() === 1 && h.phase === 'draw') { const i = h.taken.findIndex((t) => !t); h.kinds[h.wallOrder[i]] = 34 + h.flowers.flat().length % 8; for (let s = 0; s < 4; s++) h.flowers[s] = h.flowers[s].filter((u) => h.kinds[u] !== h.kinds[h.wallOrder[i]]); }
    const s = h.turn, o = h.options(s);
    if (o.draw) h.act(s, { type: 'draw' }); else if (o.discard) h.act(s, { type: 'discard', uid: h.hands[s][0] });
  }
  eq('a flower as the last live tile ends the hand without touching the dead wall', [h.result && h.result.type, h.wallCount()], ['draw', 16]);
}
// soak: complete hands, audited at every step (tile conservation, hand sizes, zero-sum payment)
const N = +(process.argv[2] || 400), st = { win: 0, draw: 0, self: 0, tai: 0, items: {} };
for (let i = 1; i <= N; i++) {
  const h = playHand(i, i % 5 === 0 ? { ...TW, multiWin: true } : TW);
  if (h.result.type === 'draw') { st.draw++; if (h.wallCount() !== 16) throw new Error(`drawn hand with ${h.wallCount()} tiles left (the dead wall is 16), seed ` + i); continue; }
  st.win++; if (h.result.selfDrawn) st.self++;
  const w = h.result.winners[0]; st.tai += w.faan;
  for (const it of w.items) st.items[it.en.replace(/ ×\d/, '')] = (st.items[it.en.replace(/ ×\d/, '')] || 0) + 1;
}
console.log(`taiwan: ${N} hands: ${st.win} wins (${st.self} self-drawn), ${st.draw} draws, avg ${(st.tai / st.win).toFixed(1)} tai`);
console.log('patterns:', Object.entries(st.items).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join(', '));
if (fails) process.exitCode = 1; else console.log(`taiwan OK (${n} checks)`);
