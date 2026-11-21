// Table-level regressions: things that once stalled a table, mispaid a hand, or let one visitor spoil it for the rest.
process.env.MJ_FAST = '200';
const { Room } = await import('../server/room.js');
const { scoreHand, payments, DEFAULT_OPTS } = await import('../shared/rules.js');
const { parseTiles } = await import('../shared/tiles.js');

let n = 0;
const ok = (name, cond, extra = '') => { n++; if (!cond) { console.error('FAIL', name, extra); process.exitCode = 1; } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const sock = () => ({ sent: [], send(s) { this.sent.push(JSON.parse(s)); }, close() {} });
const tok = (c) => c.repeat(32);
function table(humans = 1) {
  const room = new Room('TEST', () => {}), cs = [];
  for (let i = 0; i < humans; i++) cs.push(room.join(sock(), tok('abcd'[i]), 'P' + i));
  for (let s = 0; s < 4; s++) if (!room.seats[s]) room.handle(cs[0], { t: 'bot', seat: s, on: true });
  return { room, cs };
}
// play a hand to its end with every human passing / throwing the tile just drawn
async function playOut(room, cs) {
  for (let i = 0; i < 4000 && room.phase === 'playing'; i++) {
    const h = room.hand;
    for (const c of cs) { const o = h.options(c.seat); if (o.claim) room.handle(c, { t: 'act', a: { type: 'pass' } }); else if (o.draw) room.handle(c, { t: 'act', a: { type: 'draw' } }); else if (o.discard) room.handle(c, { t: 'act', a: { type: 'discard', uid: h.hands[c.seat][h.hands[c.seat].length - 1] } }); }
    await sleep(3);
  }
}

// ---- scoring: four concealed pongs no longer hides all terminals / mixed terminals
{
  const base = { melds: [], flowers: [38], seatWind: 2, roundWind: 0, selfDrawn: false };
  const a = scoreHand({ ...base, concealed: parseTiles('1d 1d 1d 9d 9d 9d 1b 1b 1b 9b 9b 9b 1c 1c'), winKind: parseTiles('1c')[0] }, { ...DEFAULT_OPTS, scoring: true, faanCap: 13 });
  ok('four concealed pongs of terminals count both patterns', a.items.some((i) => i.id === 'fourConcealed') && a.items.some((i) => i.id === 'allTerminals') && a.faan === 13, JSON.stringify(a));
  const b = scoreHand({ ...base, concealed: parseTiles('1d 1d 1d 9d 9d 9d 1b 1b 1b N N N 9c 9c'), winKind: parseTiles('9c')[0] }, { ...DEFAULT_OPTS, scoring: true, faanCap: 13 });
  ok('four concealed pongs keep the mixed-terminals faan', b.items.some((i) => i.id === 'mixedTerminals') && !b.items.some((i) => i.id === 'allPungs') && b.raw === 10, JSON.stringify(b));
}
// ---- payment: two winners on one discard (半銃) do not pay each other
{
  const o = { ...DEFAULT_OPTS, scoring: true, fullPay: false };
  const d1 = payments(1, 0, 3, o, -1, [1, 2]), d2 = payments(2, 0, 10, o, -1, [1, 2]);
  const d = d1.map((x, i) => x + d2[i]);
  ok('co-winners both come out ahead', d[1] > 0 && d[2] > 0 && d.reduce((x, y) => x + y) === 0 && d1[2] === 0 && d2[1] === 0, d.join('/'));
}
// ---- a malformed options message is ignored
{
  const { room, cs } = table();
  let threw = false; try { room.handle(cs[0], { t: 'opts', opts: JSON.parse('{"__proto__":1,"constructor":1,"minFaan":1}') }); } catch { threw = true; }
  ok('odd option names are ignored', !threw && room.opts.minFaan === 1);
  room.destroy();
}
// ---- hand end: a player on autoplay can still call for the next hand, and switching autoplay never strands the table
{
  const { room, cs } = table(1);
  room.handle(cs[0], { t: 'start' }); await sleep(120);
  room.handle(cs[0], { t: 'auto', on: true });
  for (let i = 0; i < 3000 && room.phase === 'playing'; i++) await sleep(3);
  ok('hand reached its end on autoplay', room.phase === 'handEnd', room.phase);
  room.handle(cs[0], { t: 'ready' });
  ok('"Next hand" from an autoplay seat deals', room.phase === 'playing' && room.game.handNo === 2, room.phase);
  room.destroy();
}
{
  const { room, cs } = table(2);
  room.handle(cs[0], { t: 'start' }); await sleep(120);
  await playOut(room, cs);
  ok('two humans reach hand end', room.phase === 'handEnd', room.phase);
  room.handle(cs[0], { t: 'ready' });
  ok('waits for the second player', room.phase === 'handEnd');
  room.handle(cs[0], { t: 'bot', seat: cs[1].seat, on: true });         // host hands the slow seat to the computer
  ok('handing the slow seat to the computer deals the next hand', room.phase === 'playing' && room.game.handNo === 2, room.phase);
  room.destroy();
}
{
  const { room, cs } = table(2);
  room.handle(cs[0], { t: 'start' }); await sleep(120);
  await playOut(room, cs);
  room.handle(cs[0], { t: 'ready' });
  const wsA = cs[0].ws; room.leave(wsA); room.leave(cs[1].ws);          // both drop; then the first comes back alone
  const again = room.join(sock(), tok('a'), 'P0');
  ok('a returning player is asked again', room.phase === 'handEnd' && !room.seats[again.seat].ready);
  room.handle(again, { t: 'ready' });
  ok('and can carry on without the one who is gone', room.phase === 'playing' && room.game.handNo === 2, room.phase);
  room.destroy();
}
// ---- a watcher re-announcing itself does not hold up the table or restart the call clock
{
  const { room, cs } = table(1);
  room.opts.claimSeconds = 8;
  room.handle(cs[0], { t: 'start' }); await sleep(120);
  room.handle(cs[0], { t: 'auto', on: true });
  const watcher = sock(); let spam = setInterval(() => room.join(watcher, tok('f'), 'W'), 1);
  const before = room.hand.totalDiscards; await sleep(400);
  ok('computer players keep playing while a watcher re-joins', room.phase !== 'playing' || room.hand.totalDiscards > before + 3, `${before} -> ${room.hand && room.hand.totalDiscards}`);
  clearInterval(spam); room.destroy();
}
{
  const { room, cs } = table(1);
  room.opts.claimSeconds = 8;                                            // 40 ms at this test speed
  room.handle(cs[0], { t: 'start' }); await sleep(120);
  let seen = false;
  for (let i = 0; i < 6000 && room.phase === 'playing' && !seen; i++) {
    const h = room.hand, me = cs[0].seat, o = h.options(me);
    if (o.claim) {
      seen = true;
      const watcher = sock(), spam = setInterval(() => { room.join(watcher, tok('f'), 'W'); room.handle(cs[0], { t: 'auto', on: false }); }, 1);
      await sleep(300); clearInterval(spam);
      ok('the call clock runs out however often the table is poked', !(room.hand === h && h.phase === 'claim' && h.claim.options[me] && !h.claim.responses[me]));
    } else if (o.draw) room.handle(cs[0], { t: 'act', a: { type: 'draw' } });
    else if (o.discard) room.handle(cs[0], { t: 'act', a: { type: 'discard', uid: h.hands[me][0] } });
    await sleep(2);
  }
  room.destroy();
}
await sleep(50);
if (!process.exitCode) console.log(`room OK (${n} checks)`);
