// "Play with payment" off: no faan gate, no points — a chicken hand wins and the winner chalks up one hand.
import { Hand, rigHand } from '../server/game.js';
import { Room } from '../server/room.js';
import { parseTiles as P } from '../shared/tiles.js';
import { DEFAULT_OPTS } from '../shared/rules.js';
let fails = 0, n = 0;
const ok = (name, c, extra = '') => { n++; if (!c) { fails++; console.log('FAIL ' + name + ' ' + extra); } };
const hands = ['1d 4d 7d 1b 4b 7b 1c 4c 7c E S W N 8c', '2d 5d 8d 2b 5b 8b 2c 5c 8c E S W N', '3d 6d 9d 3b 6b 9b 3c 6c 9c E S W N', '1c 2c 3c 4d 5d 6d 7b 8b 9b 2b 2b 6c 7c'];
const play = (opts) => { const h = new Hand({ dealer: 0, opts }); rigHand(h, { hands }, P); h.beginPlay(); h.anyMeld = true; h.flowers[3].push(h.wallOrder[143]); h.kinds[h.wallOrder[143]] = 34; h.taken[143] = true; h.melds[3].push({ type: 'pung', kind: 0, uids: [], from: 0, concealed: false }); h.hands[3] = h.hands[3].slice(3); h.act(0, { type: 'discard', uid: h.hands[0].find((u) => h.kinds[u] === P('8c')[0]) }); return h; };
// what the room hands the engine when payment is off
const r = new Room('TEST');
ok('a new table starts with payment off', r.opts.scoring === false);
const offOpts = r.opts.scoring === false ? { ...r.opts, minFaan: 0 } : r.opts; r.destroy();
let h = play({ ...DEFAULT_OPTS, scoring: true });
ok('with payment, a hand short of 3 faan cannot go out', !h.options(3).claim?.win);
h = play(offOpts);
ok('without payment, the same hand can', !!h.options(3).claim?.win, JSON.stringify(h.options(3)));
h.act(3, { type: 'claim', claim: 'win' });
ok('winner gets one hand, nobody pays', JSON.stringify(h.result.deltas) === '[0,0,0,1]', JSON.stringify(h.result && h.result.deltas));
console.log(fails ? `${fails}/${n} no-payment tests FAILED` : `no-payment OK (${n} checks)`);
process.exit(fails ? 1 : 0);
