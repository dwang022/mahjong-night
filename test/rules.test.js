// Hand-checked scoring cases for Hong Kong Old Style.
import { parseTiles } from '../shared/tiles.js';
import { scoreHand, isWinningShape, payments, DEFAULT_OPTS, basePoints } from '../shared/rules.js';

let fails = 0, n = 0;
const P = parseTiles;
function sc(concealed, o = {}) {
  const melds = (o.melds || []).map(([type, t, concealed = false]) => ({ type, kind: P(t)[0], concealed }));
  const kinds = P(concealed);
  return scoreHand({
    concealed: kinds, melds, flowers: P(o.flowers || ''), seatWind: o.seat ?? 1, roundWind: o.round ?? 0,
    winKind: P(o.win || concealed.trim().split(/\s+/).pop())[0], selfDrawn: !!o.self, ...o.flags,
  }, { ...DEFAULT_OPTS, faanCap: 13, ...(o.opts || {}) });
}
function eq(name, got, want) { n++; if (JSON.stringify(got) !== JSON.stringify(want)) { fails++; console.log(`FAIL ${name}: got ${JSON.stringify(got)} want ${JSON.stringify(want)}`); } }
const ids = (r) => r && r.items.map((i) => i.id).sort();
const faan = (r) => r && r.raw;

// chicken hand: mixed chows + pung, flowers not own, exposed, by discard -> 0 faan
eq('chicken', faan(sc('1d 2d 3d 5b 5b', { melds: [['chow', '4c'], ['pung', '9b'], ['chow', '2b']], flowers: 'F1', seat: 1 })), 0);
// all chows, concealed, no flowers, by discard: 1+1+1 = 3
eq('pinghu concealed', faan(sc('1d 2d 3d 4d 5d 6d 2b 3b 4b 7c 8c 9c 5b 5b', { win: '5b' })), 3);
// same, self drawn: 4
eq('pinghu self', faan(sc('1d 2d 3d 4d 5d 6d 2b 3b 4b 7c 8c 9c 5b 5b', { self: true })), 4);
// all pungs exposed + one flower (not seat): 3
eq('all pungs', faan(sc('2d 2d 2d 9c 9c', { melds: [['pung', '4b'], ['pung', '7c'], ['pung', '1d']], flowers: 'F1', seat: 1 })), 3);
// all pungs, 111222333 reading should prefer pungs over chows when better
eq('pungs vs chows', ids(sc('1d 1d 1d 2d 2d 2d 3d 3d 3d 5b 5b', { melds: [['pung', 'E']], flowers: 'F4', seat: 1, self: true })).includes('allPungs'), true);
// mixed one suit + dragon pung, exposed, flower own seat: 3 + 1 + 1 = 5
eq('half flush dragon', faan(sc('1b 2b 3b 7b 7b', { melds: [['pung', 'R'], ['chow', '4b'], ['pung', '9b']], flowers: 'F2', seat: 1 })), 5);
// full flush, all chows, concealed, no flowers, self: 7+1+1+1+1 = 11
eq('full flush', faan(sc('1c 2c 3c 2c 3c 4c 5c 6c 7c 7c 8c 9c 9c 9c', { self: true })), 11);
// great three dragons, exposed, + flowers(not seat): 8 ; plus half flush 3 = 11
eq('big dragons', faan(sc('1d 2d 3d 5d 5d', { melds: [['pung', 'R'], ['pung', 'G'], ['pung', 'Wh']], flowers: 'F1', seat: 1 })), 11);
// small three dragons: 5 (+ mixed suit 3) = 8
eq('small dragons', faan(sc('1d 2d 3d Wh Wh', { melds: [['pung', 'R'], ['pung', 'G'], ['chow', '4d']], flowers: 'F1', seat: 1 })), 8);
// small four winds: 6 + half flush 3 = 9
eq('small winds', faan(sc('1d 2d 3d N N', { melds: [['pung', 'E'], ['pung', 'S'], ['pung', 'W']], flowers: 'F1', seat: 1 })), 9);
// great four winds: 13 + all honors? pair is suited here -> 13 + all pungs 3 + half flush 3
eq('big winds', sc('5d 5d', { melds: [['pung', 'E'], ['pung', 'S'], ['pung', 'W'], ['pung', 'N']], flowers: 'F1', seat: 1 }).faan, 13);
// thirteen orphans
eq('13 orphans', ids(sc('1d 9d 1b 9b 1c 9c E S W N R G Wh Wh', { flowers: 'F1', seat: 1 })).includes('thirteenOrphans'), true);
eq('13 orphans shape', isWinningShape(P('1d 9d 1b 9b 1c 9c E S W N R G Wh 5d'), 0), false);
// nine gates
eq('nine gates', ids(sc('1d 1d 1d 2d 3d 4d 5d 6d 7d 8d 9d 9d 9d 5d', { flowers: 'F1', seat: 1 })).includes('nineGates'), true);
// all honors
eq('all honors', ids(sc('E E E S S S R R R G G', { melds: [['pung', 'W']], flowers: 'F1', seat: 1 })).includes('allHonors'), true);
// all terminals
eq('all terminals', ids(sc('1d 1d 1d 9d 9d 9d 1b 1b', { melds: [['pung', '9c'], ['pung', '1c']], flowers: 'F1', seat: 1 })).includes('allTerminals'), true);
// mixed terminals: all pungs 3 + 1 = 4 (+ seat wind? no: N not seat/round)
eq('mixed terminals', faan(sc('1d 1d 1d 9b 9b', { melds: [['pung', '9c'], ['pung', '1c'], ['pung', 'N']], flowers: 'F1', seat: 1 })), 4);
// four concealed pungs must be self drawn (or win on the pair)
eq('4 concealed self', ids(sc('2d 2d 2d 4b 4b 4b 6c 6c 6c 8d 8d 8d 3b 3b', { self: true })).includes('fourConcealed'), true);
eq('4 concealed pair wait', ids(sc('2d 2d 2d 4b 4b 4b 6c 6c 6c 8d 8d 8d 3b 3b', { win: '3b' })).includes('fourConcealed'), true);
eq('3 concealed by discard', ids(sc('2d 2d 2d 4b 4b 4b 6c 6c 6c 8d 8d 8d 3b 3b', { win: '8d' })).includes('fourConcealed'), false);
// seat + round wind double: East seat, East round, pung of East -> 2 faan
eq('double wind', faan(sc('1d 2d 3d 5b 5b', { melds: [['pung', 'E'], ['chow', '4c'], ['chow', '2b']], flowers: 'F2', seat: 0, round: 0 })), 2);
// flowers: own flower + own season = 2; full set of flowers = 2 (+1 own)
eq('two seat flowers', faan(sc('1d 2d 3d 5b 5b', { melds: [['chow', '4c'], ['pung', '9b'], ['chow', '2b']], flowers: 'F2 X2', seat: 1 })), 2);
eq('flower set', faan(sc('1d 2d 3d 5b 5b', { melds: [['chow', '4c'], ['pung', '9b'], ['chow', '2b']], flowers: 'F1 F2 F3 F4', seat: 1 })), 3);
// situational
eq('rob kong', faan(sc('1d 2d 3d 5b 5b', { melds: [['chow', '4c'], ['pung', '9b'], ['chow', '2b']], flowers: 'F1', seat: 1, flags: { robKong: true } })), 1);
eq('kong repl', faan(sc('1d 2d 3d 5b 5b', { melds: [['chow', '4c'], ['kong', '9b'], ['chow', '2b']], flowers: 'F1', seat: 1, self: true, flags: { kongRepl: true } })), 2);
eq('last tile', faan(sc('1d 2d 3d 5b 5b', { melds: [['chow', '4c'], ['pung', '9b'], ['chow', '2b']], flowers: 'F1', seat: 1, self: true, flags: { lastTile: true } })), 2);
eq('heavenly', sc('1d 2d 3d 4d 5d 6d 2b 3b 4b 7c 8c 9c 5b 5b', { self: true, seat: 0, flags: { heavenly: true } }).faan, 13);
// concealed kong keeps the hand concealed
eq('concealed kong', ids(sc('1d 2d 3d 4d 5d 6d 2b 3b 4b 5b 5b', { melds: [['kong', 'N', true]], flowers: 'F1', seat: 1 })).includes('concealed'), true);
// not a hand
eq('not a hand', sc('1d 2d 4d 4d 5d 6d 2b 3b 4b 7c 8c 9c 5b 5b'), null);
// seven pairs only with the house rule
eq('7 pairs off', sc('1d 1d 3d 3d 5d 5d 2b 2b 4b 4b 7c 7c E E'), null);
eq('7 pairs on', ids(sc('1d 1d 3d 3d 5d 5d 2b 2b 4b 4b 7c 7c E E', { opts: { sevenPairs: true } })).includes('sevenPairs'), true);
// payments
eq('base', [0, 3, 4, 7, 10].map(basePoints), [1, 8, 16, 48, 128]);
eq('full pay discard', payments(1, 3, 3, { fullPay: true }), [0, 32, 0, -32]);
eq('half pay discard', payments(1, 3, 3, { fullPay: false }), [-8, 32, -8, -16]);
eq('self draw', payments(1, -1, 3, { fullPay: true }), [-16, 48, -16, -16]);
eq('liable self draw', payments(1, -1, 8, { fullPay: true }, 2), [0, 384, -384, 0]);

console.log(fails ? `${fails}/${n} rule tests FAILED` : `rules OK (${n} cases)`);
process.exit(fails ? 1 : 0);
