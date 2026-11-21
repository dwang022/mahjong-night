// Rigged deal, two human browsers: concealed kong button, grab a discard by dragging it into the hand (pong),
// throw by drag, self-drawn win button, score slip.
import { startServer, launch, page, sleep, SHOTS } from './pw.mjs';
const port = 3895;
const RIG = { hands: ['2d 2d 2d 2d R R G G 4c 5c 6c 1b 1b 9d', '9d 9d 1c 4c 7c 2b 5b 8b 3d 6d E S W', '2d 5d 8d 2b 5b 8b 2c 5c 8c E S W N', '3d 6d 9c 3b 6b 9b 3c 6c 9c E S W N'], live: '7d 8b G G G G', back: 'R' };
const srv = await startServer(port, '2', { MJ_RIG: JSON.stringify(RIG) });
const b = await launch();
const ok = (c, m) => console.log((c ? 'PASS ' : 'FAIL ') + m);
try {
  const A = await page(b, 1100, 620), B = await page(b, 1100, 620);
  await A.goto(`http://localhost:${port}/?gfx=min`); await A.waitForSelector('#name'); await A.fill('#name', 'Ann'); await A.click('[data-do=create]');
  await A.waitForSelector('[data-do=start]');
  const code = await A.evaluate(() => __mj.S.room.code);
  await B.goto(`http://localhost:${port}/?gfx=min&room=${code}`); await B.waitForSelector('#name'); await B.fill('#name', 'Bo'); await B.click('[data-do=join-url]');
  await sleep(600);
  await A.waitForSelector('[data-do=start]:not([disabled])');
  await A.selectOption('[data-opt=scoring]', 'true'); await sleep(300); await A.evaluate(() => { const d = document.querySelector('details.more'); if (d && !d.open) d.querySelector('summary').click(); }); await sleep(200); await A.selectOption('[data-opt=claimSeconds]', '60'); await A.selectOption('[data-opt=botSpeed]', '3'); await sleep(300); await A.click('[data-do=start]'); await A.waitForFunction(() => __mj.S && __mj.S.hand);
  const st = (p) => p.evaluate(() => { const S = __mj.S, t = __mj.table; return { o: S.hand.options, order: t.myOrder.slice(), hand: S.hand.hands[S.you.seat], melds: S.hand.melds[S.you.seat], faces: S.hand.faces, phase: S.hand.phase, turn: S.hand.turn, me: S.you.seat, room: S.room.phase, claim: S.hand.claim, intro: performance.now() < t.introUntil }; });
  const at = (p, uid) => p.evaluate((u) => __mj.at(u), uid);
  const drag = async (p, from, to, steps = 8) => { await p.mouse.move(from[0], from[1]); await p.mouse.down(); for (let i = 1; i <= steps; i++) { await p.mouse.move(from[0] + ((to[0] - from[0]) * i) / steps, from[1] + ((to[1] - from[1]) * i) / steps); await sleep(70); } await sleep(200); await p.mouse.up(); await sleep(700); };
  for (let i = 0; i < 80; i++) { const s = await st(A); if (s.phase !== 'dealing' && !s.intro) break; await sleep(400); }
  await sleep(800);
  { // live carry: B watches A lift a tile
    const s0 = await st(A), u = s0.order[5], f = await at(A, u);
    const before = await B.evaluate((x) => __mj.table.tiles[x].mesh.position.toArray(), u);
    await A.mouse.move(f[0], f[1]); await A.mouse.down(); for (let i = 1; i <= 6; i++) { await A.mouse.move(f[0] - i * 25, f[1] - i * 30); await sleep(90); }
    await sleep(700);
    const mid = await B.evaluate((x) => ({ n: __mj.table.remote.size, p: __mj.table.tiles[x].mesh.position.toArray() }), u);
    await A.mouse.move(f[0], f[1]); await sleep(150); await A.mouse.up(); await sleep(900);
    const after = await B.evaluate((x) => ({ n: __mj.table.remote.size, p: __mj.table.tiles[x].mesh.position.toArray() }), u);
    const d = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
    ok(mid.n === 1 && d(mid.p, before) > 4 && after.n === 0 && d(after.p, before) < 0.6, `others see a carried tile move and return (moved ${d(mid.p, before).toFixed(1)}cm, back within ${d(after.p, before).toFixed(2)}cm)`);
  }
  let s = await st(A);
  ok(s.me === 0 && s.o.kongs && s.o.kongs[0].type === 'concealed', 'dealer is offered the concealed kong');
  await A.screenshot({ path: `${SHOTS}/80-kong-offer.png` });
  await A.click('[data-do=kong]'); await sleep(900); s = await st(A);
  ok(s.melds.length === 1 && s.melds[0].concealed && s.hand.length === 11, 'kong made, replacement drawn');
  const vb = await st(B);
  ok(vb.faces[s.melds[0].uids[1]] === undefined, 'other players cannot see a concealed kong');
  const nine = s.hand.find((u) => s.faces[u] === 8);
  await drag(A, await at(A, nine), [550, 300]);
  let t = await st(B);
  ok(t.o.claim && t.o.claim.pung, 'Bo is offered the pong');
  await B.screenshot({ path: `${SHOTS}/81-pong-offer.png` });
  await drag(B, await at(B, t.claim.uid), [560, 560], 10);
  t = await st(B);
  ok(t.melds.length === 1 && t.melds[0].type === 'pung' && t.o.discard, 'dragging the discard into the hand calls pong');
  await sleep(1200); const east = t.hand.find((u) => t.faces[u] === 27);
  await drag(B, await at(B, east), [560, 280]);
  t = await st(B); ok(!t.hand.includes(east), 'Bo throws East by dragging');
  for (let i = 0; i < 60; i++) { s = await st(A); if (s.o.claim) { await A.click('[data-do=pass]'); } if (s.o.draw) { await A.keyboard.press('Space'); await sleep(600); } if (s.o.win || s.room !== 'playing') break; const u = await st(B); if (u.o.claim) await B.click('[data-do=pass]').catch(() => {}); await sleep(300); }
  s = await st(A);
  ok(!!s.o.win, 'Ann is offered the self-drawn win (' + JSON.stringify(s.o.win) + ')');
  await A.screenshot({ path: `${SHOTS}/82-win-offer.png` });
  await A.click('[data-do=win]'); await sleep(5200);
  const r = await A.evaluate(() => ({ r: __mj.S.hand.result, slip: !document.getElementById('result').hidden, text: document.getElementById('result').innerText.slice(0, 400) }));
  ok(r.slip && r.r.winners[0].seat === 0 && r.r.winners[0].faan === 5, 'score slip: ' + r.r.winners[0].items.map((i) => i.zh + i.faan).join(' ') + ' = ' + r.r.winners[0].faan + ' faan, deltas ' + r.r.deltas.join('/'));
  await A.screenshot({ path: `${SHOTS}/83-slip.png` }); await B.screenshot({ path: `${SHOTS}/84-slip-b.png` });
} finally { await b.close(); srv.kill(); }
