// Scenario tests for the turn/claim engine. Tiles are re-faced after the deal so each case is exact.
import { Hand } from '../server/game.js';
import { Room } from '../server/room.js';
import { parseTiles as P } from '../shared/tiles.js';
import { DEFAULT_OPTS } from '../shared/rules.js';

let fails = 0, n = 0;
const ok = (name, cond, extra = '') => { n++; if (!cond) { fails++; console.log('FAIL ' + name + ' ' + extra); } };
const O = (o = {}) => ({ ...DEFAULT_OPTS, scoring: true, faanCap: 13, ...o });

// Fresh hand with dealer = seat 0, flowers stripped, then hands overwritten with the given tiles.
function setup(hands, opts = {}, { live = '', back = '' } = {}) {
  const h = new Hand({ dealer: 0, roundWind: 0, opts: O(opts), rng: Math.random });
  // make every tile a harmless non-flower first, so no accidental flower replacement happens
  for (let u = 1; u <= 144; u++) if (h.kinds[u] >= 34) h.kinds[u] = 4;
  hands.forEach((str, s) => { const ks = P(str); if (ks.length !== h.hands[s].length) throw new Error(`seat ${s} needs ${h.hands[s].length} tiles, got ${ks.length}`); h.hands[s].forEach((u, i) => { h.kinds[u] = ks[i]; }); });
  const front = []; for (let i = 0; i < 144 && front.length < 20; i++) if (!h.taken[i]) front.push(h.wallOrder[i]);
  P(live).forEach((k, i) => { h.kinds[front[i]] = k; });
  const backOrder = []; for (let st = 71; st >= 0 && backOrder.length < 12; st--) for (const i of [st * 2, st * 2 + 1]) if (!h.taken[i]) backOrder.push(h.wallOrder[i]);
  P(back).forEach((k, i) => { h.kinds[backOrder[i]] = k; });
  h.beginPlay();
  return h;
}
const uidOf = (h, seat, t) => h.hands[seat].find((u) => h.kinds[u] === P(t)[0]);
const junk = ['1d 4d 7d 1b 4b 7b 1c 4c 7c E S W N', '2d 5d 8d 2b 5b 8b 2c 5c 8c E S W N', '3d 6d 9d 3b 6b 9b 3c 6c 9c E S W N'];
const dealerJunk = '1d 4d 7d 1b 4b 7b 1c 4c 7c E S W N R';

// 1. win > pung > chow, and the win on the dealer's first discard is an earthly hand
{
  const h = setup(['1d 4d 7d 1b 4b 7b 1c 4c 7c E S W N 5d',
    '4d 6d 2b 5b 8b 2c 5c 8c E S W N 9c',               // seat 1 (next): can chi 4-5-6
    '5d 5d 3d 6d 9d 3b 6b 9b 3c 6c 9c E S',             // seat 2: can pong
    '1c 2c 3c 4c 5c 6c 7c 8c 9c 2b 3b 4b 5d']);         // seat 3: wins on 5d
  h.act(0, { type: 'discard', uid: uidOf(h, 0, '5d') });
  ok('claim phase', h.phase === 'claim');
  ok('next can chi', !!h.options(1).claim?.chows, JSON.stringify(h.options(1)));
  ok('opposite can pong, not chi', h.options(2).claim?.pung && !h.options(2).claim?.chows);
  ok('far can win', !!h.options(3).claim?.win);
  h.act(1, { type: 'claim', claim: 'chow', kinds: [3, 5] });
  h.act(2, { type: 'claim', claim: 'pung' });
  ok('waits for the possible winner', h.phase === 'claim');
  h.act(3, { type: 'claim', claim: 'win' });
  ok('win takes it', h.phase === 'end' && h.result.winners[0].seat === 3);
  ok('earthly hand', h.result.winners[0].items.some((i) => i.id === 'earthly'));
  ok('discarder pays all (全銃)', h.result.deltas[0] < 0 && h.result.deltas[1] === 0 && h.result.deltas[2] === 0);
}
// 2. pung beats chow; resolution doesn't wait on weaker claims
{
  const mk = () => setup(['1d 4d 7d 1b 4b 7b 1c 4c 7c E S W N 5d', '4d 6d 2b 5b 8b 2c 5c 8c E S W N 9c', '5d 5d 3d 6d 9d 3b 6b 9b 3c 6c 9c E S', junk[2]]);
  let h = mk();
  h.act(0, { type: 'discard', uid: uidOf(h, 0, '5d') });
  h.act(2, { type: 'claim', claim: 'pung' });
  ok('pung resolves without waiting for the chi player', h.phase === 'discard' && h.turn === 2 && h.melds[2].length === 1);
  ok('claimed tile left the discard pile', h.discards[0].length === 0);
  ok('no kong right after a pung', !h.options(2).kongs);
  h = mk(); h.act(0, { type: 'discard', uid: uidOf(h, 0, '5d') });
  h.act(1, { type: 'claim', claim: 'chow', kinds: [3, 5] });
  ok('chi waits for the pong player', h.phase === 'claim');
  h.act(2, { type: 'pass' });
  ok('chi goes through after pass', h.turn === 1 && h.melds[1][0].type === 'chow' && h.phase === 'discard');
  h = mk(); h.act(0, { type: 'discard', uid: uidOf(h, 0, '5d') });
  h.passAll();
  ok('all pass -> next player draws', h.phase === 'draw' && h.turn === 1);
  ok('illegal chow rejected', (() => { const g = mk(); g.act(0, { type: 'discard', uid: uidOf(g, 0, '5d') }); return g.act(1, { type: 'claim', claim: 'chow', kinds: [1, 2] }) !== null; })());
  ok('cannot act out of turn', mk().act(2, { type: 'discard', uid: 1 }) !== null);
}
// 3. kong from a discard, replacement from the back of the wall, win on it
{
  const h = setup(['1d 4d 7d 1b 4b 7b 1c 4c 7c E S W N 5d', junk[1], '5d 5d 5d 1c 2c 3c 4c 5c 6c 7c 8c 9c R', junk[2]], { minFaan: 0 }, { back: 'R' });
  const wallBefore = h.wallCount();
  h.act(0, { type: 'discard', uid: uidOf(h, 0, '5d') });
  ok('kong offered', h.options(2).claim?.kong === true);
  h.act(2, { type: 'claim', claim: 'kong' });
  ok('replacement drawn', h.turn === 2 && h.phase === 'discard' && h.wallCount() === wallBefore - 1 && h.kinds[h.drawn] === 31);
  ok('can win on replacement', !!h.options(2).win);
  h.act(2, { type: 'win' });
  const ids = h.result.winners[0].items.map((i) => i.id);
  ok('槓上開花 scored', ids.includes('kongRepl') && ids.includes('selfDrawn'), ids.join());
  ok('everyone pays a self-draw', h.result.deltas.filter((d) => d < 0).length === 3);
}
// 4. robbing an added kong
{
  const h = setup([dealerJunk, junk[1], junk[2], '1c 2c 3c 4c 5c 6c 7c 8c 9c 2b 3b 5d 5d'], { minFaan: 0 });
  // give seat 0 an exposed pung of 4b and the fourth 4b in hand
  const four = uidOf(h, 0, '4b');
  h.melds[0].push({ type: 'pung', kind: P('4b')[0], uids: [141, 142, 143].map((u) => u), from: 1, concealed: false });
  // seat 3 waits on 1b/4b: 2b 3b + 4b
  ok('added kong offered', h.options(0).kongs?.some((k) => k.type === 'added'));
  h.hands[0] = h.hands[0].filter((u) => u !== uidOf(h, 0, '1d'));  // keep tile count legal for a 1-meld hand
  h.hands[0] = h.hands[0].slice(0, 11); if (!h.hands[0].includes(four)) h.hands[0][0] = four;
  h.act(0, { type: 'kong', kind: P('4b')[0] });
  ok('rob window opens', h.phase === 'claim' && h.claim.rob && h.options(3).claim?.win);
  h.act(3, { type: 'claim', claim: 'win' });
  ok('robbed', h.phase === 'end' && h.result.winners[0].items.some((i) => i.id === 'robKong'));
  ok('kong player pays', h.result.deltas[0] < 0 && h.result.from === 0);
}
// 5. concealed kong: not robbable by an ordinary hand, robbable by thirteen orphans
{
  let h = setup(['4b 4b 4b 4b 1d 4d 7d 1c 4c 7c E S W N', junk[1], junk[2], '1c 2c 3c 4c 5c 6c 7c 8c 9c 2b 3b 5d 5d'], { minFaan: 0 });
  h.act(0, { type: 'kong', kind: P('4b')[0] });
  ok('concealed kong not robbable', h.phase === 'discard' && h.turn === 0 && h.melds[0][0].concealed);
  ok('kong replacement gives 14-3 tiles', h.hands[0].length === 11);
  h = setup(['E E E E 1d 4d 7d 1c 4c 7c 2b S W N', junk[1], junk[2], '1d 9d 1b 9b 1c 9c S W N R G Wh Wh']);
  h.act(0, { type: 'kong', kind: P('E')[0] });
  ok('thirteen orphans may rob a concealed kong', h.phase === 'claim' && !!h.options(3).claim?.win);
  ok('concealed kong hidden from others', h.view(1).faces[h.melds[0][0].uids[0]] === undefined && h.view(0).faces[h.melds[0][0].uids[0]] !== undefined);
}
// 6. last tile: only a win may claim the final discard; otherwise a drawn hand
{
  const h = setup([dealerJunk, '5d 5d 5d 2b 5b 8b 2c 5c 8c E S W N', junk[2], junk[0]]);
  for (let i = 0; i < 144; i++) h.taken[i] = true;         // empty the wall
  h.act(0, { type: 'discard', uid: uidOf(h, 0, 'R') });
  ok('drawn hand when the wall is empty', h.phase === 'end' && h.result.type === 'draw');
  const g = setup(['1d 4d 7d 1b 4b 7b 1c 4c 7c E S W N 5d', '5d 5d 3d 2b 5b 8b 2c 5c 8c E S W N', junk[2], junk[0]]);
  for (let i = 0; i < 144; i++) g.taken[i] = true;
  g.act(0, { type: 'discard', uid: uidOf(g, 0, '5d') });
  ok('no pong on the last discard', g.phase === 'end' && g.result.type === 'draw');
}
// 7. heavenly hand; minimum faan gate
{
  let h = setup(['1c 2c 3c 4c 5c 6c 7c 8c 9c 2b 3b 4b 5d 5d', junk[0], junk[1], junk[2]]);
  ok('heavenly offered', !!h.options(0).win);
  h.act(0, { type: 'win' });
  ok('heavenly is a limit hand', h.result.winners[0].items.some((i) => i.id === 'heavenly') && h.result.winners[0].faan === 13);
  // exposed chicken hand: 0 faan, cannot go out at 3 faan minimum
  h = setup([dealerJunk, junk[1], junk[2], '1c 2c 3c 4d 5d 6d 7b 8b 9b 2b 2b 6c 7c']);
  h.melds[3].push({ type: 'pung', kind: 0, uids: [], from: 0, concealed: false }); h.hands[3] = h.hands[3].slice(3); // now 10 tiles + 1 meld
  h.flowers[3].push(h.wallOrder[143]); h.kinds[h.wallOrder[143]] = 34; h.taken[143] = true;                        // a non-seat flower
  h.kinds[uidOf(h, 0, 'R')] = P('8c')[0];
  h.anyMeld = true;
  h.act(0, { type: 'discard', uid: uidOf(h, 0, '8c') });
  ok('chicken hand may not win at 3 faan', !h.options(3).claim?.win, JSON.stringify(h.options(3)));
}
// 8. 包自摸: feeding the third dragon pung
{
  const h = setup(['1d 4d 7d 1b 4b 7b 1c 4c 7c E S W N Wh', junk[1], junk[2], junk[0]]);
  h.hands[2] = h.hands[2].slice(0, 7); P('Wh Wh 1c 2c 3c 5c 9b').forEach((k, i) => { h.kinds[h.hands[2][i]] = k; });
  h.melds[2].push({ type: 'pung', kind: 31, uids: [], from: 1, concealed: false }, { type: 'pung', kind: 32, uids: [], from: 1, concealed: false });
  h.anyMeld = true;
  h.act(0, { type: 'discard', uid: uidOf(h, 0, 'Wh') });
  h.act(2, { type: 'claim', claim: 'pung' });
  ok('liability recorded', h.liable[2]?.seat === 0);
  h.act(2, { type: 'discard', uid: uidOf(h, 2, '9b') }); if (h.phase === 'claim') h.passAll();
  for (const s of [3, 0, 1]) { h.act(s, { type: 'draw' }); h.kinds[h.drawn] = P('9d')[0]; h.act(s, { type: 'discard', uid: h.drawn }); if (h.phase === 'claim') h.passAll(); }
  h.act(2, { type: 'draw' }); h.kinds[h.drawn] = P('5c')[0];
  ok('great dragons self-draw offered', !!h.options(2).win, JSON.stringify(h.options(2)));
  h.act(2, { type: 'win' });
  ok('feeder pays for the table', h.result.winners[0].liable === 0 && h.result.deltas[1] === 0 && h.result.deltas[3] === 0 && h.result.deltas[0] === -h.result.deltas[2], JSON.stringify(h.result.deltas));
}
// 9. flowers: replaced from the back; win on the replacement scores 花上自摸
{
  const h = setup(['1d 4d 7d 1b 4b 7b 1c 4c 7c E S W N R', '1c 2c 3c 4c 5c 6c 7c 8c 9c 2b 3b 5d 5d', junk[1], junk[2]], { minFaan: 0 }, { live: 'F3', back: '4b' });
  h.act(0, { type: 'discard', uid: uidOf(h, 0, 'R') }); if (h.phase === 'claim') h.passAll();
  h.act(1, { type: 'draw' });
  ok('flower set aside and replaced', h.flowers[1].length === 1 && h.hands[1].length === 14 && h.kinds[h.drawn] === P('4b')[0]);
  h.act(1, { type: 'win' });
  ok('花上自摸 scored', h.result.winners[0].items.some((i) => i.id === 'flowerRepl'));
}
// 10. two winners on one discard: nearest takes it by default; both with the house rule
{
  const hands = ['1d 4d 7d 1b 4b 7b 1c 4c 7c E S W N 5d', '1c 2c 3c 4c 5c 6c 7c 8c 9c 2b 3b 4b 5d', junk[2], '1b 2b 3b 4b 5b 6b 7b 8b 9b 2c 3c 4c 5d'];
  let h = setup(hands); h.act(0, { type: 'discard', uid: uidOf(h, 0, '5d') });
  h.act(3, { type: 'claim', claim: 'win' });
  ok('waits for the nearer winner', h.phase === 'claim');
  h.act(1, { type: 'claim', claim: 'win' });
  ok('nearest player takes it (截糊)', h.result.winners.length === 1 && h.result.winners[0].seat === 1);
  h = setup(hands, { multiWin: true }); h.act(0, { type: 'discard', uid: uidOf(h, 0, '5d') });
  h.act(1, { type: 'claim', claim: 'win' }); ok('multi: waits for the other winner', h.phase === 'claim');
  h.act(3, { type: 'claim', claim: 'win' });
  ok('multi: both win', h.result.winners.length === 2 && h.result.deltas[1] > 0 && h.result.deltas[3] > 0 && h.result.deltas.reduce((a, b) => a + b) === 0);
}
// 11. deal follows the dice: dealer 14 tiles, others 13, wall 144-53, uids never reveal faces
{
  const h = new Hand({ dealer: 2, roundWind: 1, opts: O() });
  ok('dealer has 14', h.hands[2].length === 14 && [0, 1, 3].every((s) => h.hands[s].length === 13));
  ok('wall count', h.wallCount() === 91);
  const sum = h.dice[0] + h.dice[1] + h.dice[2];
  ok('break wall chosen counter-clockwise from the dealer', h.breakSeat === (2 + sum - 1) % 4);
  const v = h.view(1);
  ok('opponent tiles hidden', h.hands[0].every((u) => v.faces[u] === undefined) && h.hands[1].every((u) => v.faces[u] !== undefined));
  ok('wall hidden', h.wallOrder.filter((u, i) => !h.taken[i]).every((u) => v.faces[u] === undefined));
}
// 12. the deal passes / stays, round wind advances, game ends
{
  const r = new Room('TEST'); r.opts = { ...r.opts, rounds: 1 };
  r.seats = [0, 1, 2, 3].map((i) => ({ token: null, name: 'B' + i, bot: true, auto: false, score: 0, ready: true }));
  r.broadcast = () => {}; r._startHand = function () { this.game.handNo++; this.phase = 'playing'; };
  r.game = { handNo: 1, roundWind: 0, dealer: 1, startDealer: 1, dealerStreak: 0, history: [] };
  const end = (type, winner) => { r.hand = { result: { type, winners: winner == null ? [] : [{ seat: winner, faan: 3 }], from: -1, deltas: [0, 0, 0, 0] } }; r.phase = 'playing'; r._endHand(); };
  end('draw'); ok('dealer stays on a drawn hand', r.game.dealer === 1 && r.game.dealerStreak === 1);
  end('win', 1); ok('dealer stays after winning', r.game.dealer === 1 && r.game.dealerStreak === 2);
  end('win', 3); ok('deal passes to the right', r.game.dealer === 2 && r.game.roundWind === 0);
  end('win', 0); end('win', 0); ok('still east round', r.game.dealer === 0 && r.phase === 'handEnd');
  end('win', 2); ok('game over after the last dealer loses the deal', r.phase === 'gameEnd');
  r.destroy();
}
// 13. no set length (the default): the winds keep coming round and only the host ends the night
{
  const r = new Room('TEST');
  ok('new tables have no set length', r.opts.rounds === 0);
  r.seats = [0, 1, 2, 3].map((i) => ({ token: i === 0 ? 'h' : null, name: 'B' + i, bot: i !== 0, auto: false, score: 0, ready: true }));
  const host = { token: 'h', name: 'B0', ws: {}, seat: 0 }; r.clients.set('h', host); r.host = 'h';
  r.broadcast = () => {}; r._startHand = function () { this.game.handNo++; this.phase = 'playing'; };
  r.game = { handNo: 1, roundWind: 0, dealer: 0, startDealer: 0, dealerStreak: 0, history: [] };
  const lose = () => { r.hand = { result: { type: 'win', winners: [{ seat: (r.game.dealer + 1) % 4, faan: 0 }], from: -1, deltas: [0, 0, 0, 0] } }; r.phase = 'playing'; r._endHand(); };
  const winds = [];
  for (let i = 0; i < 20; i++) { lose(); winds.push(r.game.roundWind); }
  ok('never ends by itself', r.phase === 'handEnd');
  ok('round wind cycles East, South, West, North, East', winds[3] === 1 && winds[7] === 2 && winds[11] === 3 && winds[15] === 0 && winds[19] === 1, winds.join(''));
  r.handle({ token: 'x', seat: 1 }, { t: 'finish' }); ok('only the host can finish', r.phase === 'handEnd');
  r.handle(host, { t: 'finish' }); ok('host finishes for the night', r.phase === 'gameEnd');
  r.destroy();
}
console.log(fails ? `${fails}/${n} engine tests FAILED` : `engine OK (${n} checks)`);
process.exit(fails ? 1 : 0);
