// Menus, modals, spectator sit-in, game end and rematch.
import { startServer, launch, page, sleep, SHOTS } from './pw.mjs';
const port = 3893, srv = await startServer(port, '25');
const b = await launch();
const ok = (c, m) => console.log((c ? 'PASS ' : 'FAIL ') + m);
const auto = () => { clearInterval(window.__auto); window.__auto = setInterval(() => { const S = __mj.S; if (!S || !S.hand || S.you.seat < 0) return; if (S.room.phase === 'handEnd') { const r = document.querySelector('[data-do=ready]'); if (r) r.click(); return; } if (S.room.phase !== 'playing') return; const o = S.hand.options, h = S.hand.hands[S.you.seat];
  if (o.claim) __mj.act(o.claim.win ? { type: 'claim', claim: 'win' } : { type: 'pass' }); else if (o.draw) __mj.act({ type: 'draw' }); else if (o.win) __mj.act({ type: 'win' }); else if (o.discard) __mj.act({ type: 'discard', uid: h[h.length - 1] }); }, 120); };
try {
  const A = await page(b, 1100, 620), C = await page(b, 900, 520);
  await A.goto(`http://localhost:${port}/?gfx=min`); await A.waitForSelector('#name'); await A.fill('#name', 'Ann'); await A.click('[data-do=create]');
  await A.waitForSelector('[data-do=start]');
  await A.selectOption('[data-opt=scoring]', 'true'); await sleep(300);
  await A.selectOption('[data-opt=rounds]', '1'); await A.selectOption('[data-opt=minFaan]', '0'); await A.evaluate(() => { const d = document.querySelector('details.more'); if (d && !d.open) d.querySelector('summary').click(); }); await sleep(200); await A.selectOption('[data-opt=botSpeed]', '3'); await A.selectOption('[data-opt=sortHelp]', 'true'); await sleep(200);
  await A.click('[data-do=rules]'); ok(await A.isVisible('#modal table.faan'), 'rules sheet opens from the lobby'); await A.click('[data-do=close]');
  await A.click('[data-do=start]'); await A.waitForFunction(() => __mj.S && __mj.S.hand); await sleep(1500);
  const code = await A.evaluate(() => __mj.S.room.code);
  // spectator arrives mid-game and sits in for a computer player
  await C.goto(`http://localhost:${port}/?gfx=min&room=${code}`); await C.waitForSelector('#name'); await C.fill('#name', 'Cy'); await C.click('[data-do=join-url]');
  await C.waitForSelector('[data-do=takeover]');
  ok((await C.$$('[data-do=takeover]')).length === 3, 'spectator is offered the three computer seats');
  await C.click('[data-do=takeover]'); await sleep(700);
  const cs = await C.evaluate(() => ({ seat: __mj.S.you.seat, faces: __mj.S.hand.hands[__mj.S.you.seat].every((u) => __mj.S.hand.faces[u] !== undefined), n: __mj.table.myOrder.length }));
  ok(cs.seat >= 0 && cs.faces && cs.n >= 10, 'sit-in gets a seat and sees their tiles');
  // menu + toggles
  await A.click('[data-do=menu]'); ok(await A.isVisible('.menu'), 'menu opens');
  ok(await A.isVisible('[data-tool=sort]'), 'sort appears when the house rule allows it');
  await A.click('[data-tool=sort]'); const sorted = await A.evaluate(() => { const f = __mj.S.hand.faces, o = __mj.table.myOrder.map((u) => f[u]); return o.every((k, i) => i === 0 || o[i - 1] <= k); }); ok(sorted, 'sort button sorts the hand');
  await A.click('[data-tool=index]'); await sleep(300); ok(await A.evaluate(() => __mj.table.hintFaces === true), 'corner numbers toggle');
  await A.click('[data-tool=sheet]'); ok(await A.isVisible('#modal table.sheet'), 'score sheet opens'); await A.click('[data-do=close]');
  await A.mouse.click(400, 300); ok(!(await A.isVisible('.menu')), 'menu closes on outside click');
  // play the round out
  await A.evaluate(auto); await C.evaluate(auto);
  await A.waitForFunction(() => __mj.S.room.phase === 'gameEnd', null, { timeout: 420000 });
  await sleep(4500);
  const end = await A.evaluate(() => ({ text: document.getElementById('result').innerText, hist: __mj.S.room.game.history.length, sum: __mj.S.room.seats.reduce((a, s) => a + s.score, 0) }));
  ok(/Final scores/.test(end.text) && end.sum === 0, `game ends after one round (${end.hist} hands), scores sum to zero`);
  await A.screenshot({ path: `${SHOTS}/95-gameend.png` });
  await A.click('[data-do=menu]'); await A.click('[data-tool=sheet]'); const rows = await A.$$eval('#modal table.sheet tr', (r) => r.length); ok(rows === end.hist + 2, 'score sheet lists every hand'); await A.screenshot({ path: `${SHOTS}/96-sheet.png` }); await A.click('[data-do=close]');
  await A.click('[data-do=again]'); await A.waitForFunction(() => __mj.S.room.phase === 'playing' && __mj.S.room.game.history.length === 0, null, { timeout: 8000 });
  ok(await A.evaluate(() => __mj.S.room.seats.every((s) => s.score === 0)), 'rematch starts with fresh scores');
} catch (e) { console.log('ERROR', e.message.slice(0, 300)); } finally { await b.close(); srv.kill(); }
