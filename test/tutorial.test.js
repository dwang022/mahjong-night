// The lesson's staged hand must unfold exactly as the coach describes, every time.
import { makeTutorialRoom } from '../server/room.js';
import { parseTiles as P } from '../shared/tiles.js';
let fails = 0, n = 0;
const ok = (name, c, extra = '') => { n++; if (!c) { fails++; console.log('FAIL ' + name + ' ' + extra); } };
{
const room = makeTutorialRoom();
room.broadcast = () => {}; room._later = () => {};            // drive it by hand: no timers
const me = { token: 'x'.repeat(32), name: 'Learner', ws: null, seat: -1 };
room.clients.set(me.token, me); room.host = me.token; room.seats[0] = room._seat(me); me.seat = 0;
room._startGame();
const h = room.hand;
while (h.flowerStep()); h.beginPlay();
const K = (t) => P(t)[0], mine = () => h.hands[0].map((u) => h.kinds[u]);
const uid = (t) => h.hands[0].find((u) => h.kinds[u] === K(t));
const bots = () => { for (let i = 0; i < 40; i++) { let moved = false; for (const s of [1, 2, 3]) { const o = h.options(s); if (o.claim) { h.act(s, { type: 'pass' }); moved = true; } else if (o.draw) { h.act(s, { type: 'draw' }); moved = true; } else if (o.discard) { h.act(s, { type: 'discard', uid: h.drawn }); moved = true; } if (h.options(0).claim || h.options(0).draw || h.options(0).discard) return; } if (!moved) return; } };
ok('you are East with 14 tiles and one flower set aside', h.dealer === 0 && h.hands[0].length === 14 && h.flowers[0].length === 1 && h.kinds[h.flowers[0][0]] === 34);
ok('flower replaced by the 7 Characters', mine().includes(K('7c')));
h.act(0, { type: 'discard', uid: uid('N') }); bots();
let o = h.options(0);
ok('9 Dots: pong offered (the pass lesson)', o.claim && o.claim.pung && !o.claim.win && !o.claim.chows && h.claim.kind === K('9d'), JSON.stringify(o));
h.act(0, { type: 'pass' }); bots(); o = h.options(0);
ok('Red Dragon: pong offered', o.claim && o.claim.pung && h.claim.kind === K('R') && h.claim.from === 2, JSON.stringify(o));
h.act(0, { type: 'claim', claim: 'pung' });
ok('after the pong it is your throw', h.options(0).discard && h.melds[0].length === 1);
h.act(0, { type: 'discard', uid: uid('1b') }); bots(); o = h.options(0);
ok('1 Dots from the left: exactly one chi', o.claim && o.claim.chows && o.claim.chows.length === 1 && !o.claim.pung && h.claim.from === 3, JSON.stringify(o));
h.act(0, { type: 'claim', claim: 'chow', kinds: o.claim.chows[0] });
h.act(0, { type: 'discard', uid: uid('7c') }); bots(); o = h.options(0);
ok('no calls until your draw', !!o.draw, JSON.stringify(o));
h.act(0, { type: 'draw' });
ok('you draw the 4 Bamboo, no win yet', h.kinds[h.drawn] === K('4b') && !h.options(0).win);
h.act(0, { type: 'discard', uid: uid('4b') }); bots(); o = h.options(0);
ok('5 Dots from across: the win is offered', o.claim && o.claim.win && h.claim.kind === K('5d') && h.claim.from === 2, JSON.stringify(o));
h.act(0, { type: 'claim', claim: 'win' });
const w = h.result.winners[0], ids = w.items.map((i) => i.id).sort().join();
ok('five faan: one suit with honours, red dragon, seat flower', w.faan === 5 && ids === 'dragon0,halfFlush,seatFlower', ids + ' = ' + w.faan);
ok('the thrower pays', h.result.deltas[2] < 0 && h.result.deltas[0] === -h.result.deltas[2] && h.result.deltas[1] === 0);
room.destroy();
}
{
const room = makeTutorialRoom('tw');
room.broadcast = () => {}; room._later = () => {};            // drive it by hand: no timers
const me = { token: 'x'.repeat(32), name: 'Learner', ws: null, seat: -1 };
room.clients.set(me.token, me); room.host = me.token; room.seats[0] = room._seat(me); me.seat = 0;
room._startGame();
const h = room.hand;
while (h.flowerStep()); h.beginPlay();
const K = (t) => P(t)[0], mine = () => h.hands[0].map((u) => h.kinds[u]);
const uid = (t) => h.hands[0].find((u) => h.kinds[u] === K(t));
const bots = () => { for (let i = 0; i < 40; i++) { let moved = false; for (const s of [1, 2, 3]) { const o = h.options(s); if (o.claim) { h.act(s, { type: 'pass' }); moved = true; } else if (o.draw) { h.act(s, { type: 'draw' }); moved = true; } else if (o.discard) { h.act(s, { type: 'discard', uid: h.drawn }); moved = true; } if (h.options(0).claim || h.options(0).draw || h.options(0).discard) return; } if (!moved) return; } };
ok('Taiwan: you are East with 17 tiles and one flower set aside', h.dealer === 0 && h.hands[0].length === 17 && h.flowers[0].length === 1 && h.kinds[h.flowers[0][0]] === 34);
ok('flower replaced by the 7 Characters', mine().includes(K('7c')));
h.act(0, { type: 'discard', uid: uid('N') }); bots();
let o = h.options(0);
ok('9 Dots: pong offered (the pass lesson)', o.claim && o.claim.pung && !o.claim.win && !o.claim.chows && h.claim.kind === K('9d'), JSON.stringify(o));
h.act(0, { type: 'pass' }); bots(); o = h.options(0);
ok('Red Dragon: pong offered', o.claim && o.claim.pung && h.claim.kind === K('R') && h.claim.from === 2, JSON.stringify(o));
h.act(0, { type: 'claim', claim: 'pung' });
ok('after the pong it is your throw', h.options(0).discard && h.melds[0].length === 1);
h.act(0, { type: 'discard', uid: uid('1b') }); bots(); o = h.options(0);
ok('1 Dots from the left: exactly one chi', o.claim && o.claim.chows && o.claim.chows.length === 1 && !o.claim.pung && h.claim.from === 3, JSON.stringify(o));
h.act(0, { type: 'claim', claim: 'chow', kinds: o.claim.chows[0] });
h.act(0, { type: 'discard', uid: uid('7c') }); bots(); o = h.options(0);
ok('no calls until your draw', !!o.draw, JSON.stringify(o));
h.act(0, { type: 'draw' });
ok('you draw the 4 Bamboo, no win yet', h.kinds[h.drawn] === K('4b') && !h.options(0).win);
h.act(0, { type: 'discard', uid: uid('4b') }); bots(); o = h.options(0);
ok('5 Dots from across: the win is offered', o.claim && o.claim.win && h.claim.kind === K('5d') && h.claim.from === 2, JSON.stringify(o));
h.act(0, { type: 'claim', claim: 'win' });
const w = h.result.winners[0], ids = w.items.map((i) => i.id).sort().join();
ok('Taiwan: two tai (red dragon, seat flower) and the dealer\'s one', w.faan === 2 && ids === 'dragon0,seatFlower' && w.dealerPlus === 1 && h.result.deltas[0] === 6, ids + ' = ' + w.faan + ' ' + h.result.deltas);
ok('the thrower pays', h.result.deltas[2] < 0 && h.result.deltas[0] === -h.result.deltas[2] && h.result.deltas[1] === 0);
room.destroy();
}
console.log(fails ? `${fails}/${n} tutorial tests FAILED` : `tutorial OK (${n} checks)`);
process.exit(fails ? 1 : 0);
