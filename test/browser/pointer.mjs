// Real pointer input: reorder by dragging, draw by tapping the wall, throw by dragging onto the table.
import { startServer, launch, page, sleep, SHOTS } from './pw.mjs';
const port = 3814, srv = await startServer(port, '6');
const b = await launch();
const ok = (c, m) => console.log((c ? 'PASS ' : 'FAIL ') + m);
try {
  const p = await page(b, 1280, 720);
  await p.goto(`http://localhost:${port}/?gfx=min`);
  await p.waitForSelector('#name'); await p.fill('#name', 'Wei'); await p.click('[data-do=create]');
  await p.waitForSelector('[data-do=start]');
  await p.click('[data-do=start]'); await sleep(3500);
  await p.goto(p.url().replace('?room', '?gfx=min&room')); await sleep(2500);
  const st = () => p.evaluate(() => { const S = __mj.S, t = __mj.table; return { o: S.hand.options, order: t.myOrder.slice(), hand: S.hand.hands[S.you.seat], drawUid: t.drawUid, phase: S.hand.phase, turn: S.hand.turn, me: S.you.seat, room: S.room.phase, claimUid: S.hand.claim && S.hand.claim.uid, disc: S.hand.discards[S.you.seat].length }; });
  const at = (uid) => p.evaluate((u) => __mj.at(u), uid);
  const drag = async (from, to, steps = 8) => { await p.mouse.move(from[0], from[1]); await p.mouse.down(); for (let i = 1; i <= steps; i++) { await p.mouse.move(from[0] + ((to[0] - from[0]) * i) / steps, from[1] + ((to[1] - from[1]) * i) / steps); await sleep(60); } await sleep(150); await p.mouse.up(); await sleep(500); };
  // 1. reorder: drag the first tile to the far right
  let s = await st();
  const a = await at(s.order[0]), z = await at(s.order[s.order.length - 1]);
  await drag(a, [z[0] + 10, z[1]]);
  let s2 = await st();
  ok(s2.order[s2.order.length - 1] === s.order[0] && s2.order.length === s.order.length, `drag reorders hand (${s.order[0]} now last: ${s2.order.indexOf(s.order[0])}/${s2.order.length - 1})`);
  // 2. play until it's my draw; tap the wall tile
  let drew = false, threw = false, grabbed = false;
  for (let i = 0; i < 80 && !(drew && threw); i++) {
    s = await st(); if (s.room !== 'playing') break;
    if (s.o.claim) { await p.click('[data-do=pass]'); await sleep(300); continue; }
    if (s.o.draw) { const w = await at(s.drawUid); const n = s.hand.length; await p.mouse.click(w[0], w[1]); await sleep(900); s2 = await st(); ok(s2.hand.length >= n + 1 || s2.o.discard, 'tapping the wall draws a tile'); drew = true; continue; }
    if (s.o.discard) {
      const uid = s.order[2], f = await at(uid); const n = s.disc;
      await drag(f, [640, 330], 10); await sleep(500); s2 = await st();
      ok(s2.disc === n + 1 && !s2.hand.includes(uid), 'dragging a tile onto the table discards it'); threw = true;
      await p.screenshot({ path: `${SHOTS}/12-after-throw.png` });
      continue;
    }
    await sleep(300);
  }
  // 3. tap-tap discard and flick discard
  for (let i = 0, done = 0; i < 120 && done < 2; i++) {
    s = await st(); if (s.room !== 'playing') break;
    if (s.o.claim) { await p.click('[data-do=pass]'); await sleep(250); continue; }
    if (s.o.draw) { await p.keyboard.press('Space'); await sleep(700); continue; }
    if (s.o.discard) {
      const uid = s.order[0], f = await at(uid), n = s.disc;
      if (done === 0) { await p.mouse.click(f[0], f[1]); await sleep(250); const f2 = await at(uid); await p.mouse.click(f2[0], f2[1]); await sleep(700); s2 = await st(); ok(s2.disc === n + 1, 'tap twice discards'); }
      else { await p.mouse.move(f[0], f[1]); await p.mouse.down(); for (let k = 1; k <= 4; k++) { await p.mouse.move(f[0], f[1] - k * 22); await sleep(16); } await p.mouse.up(); await sleep(800); s2 = await st(); ok(s2.disc === n + 1, 'flick up discards'); }
      done++; continue;
    }
    await sleep(250);
  }
  const errs = await p.evaluate(() => window.__errs || 0);
  await p.screenshot({ path: `${SHOTS}/13-later.png` });
} finally { await b.close(); srv.kill(); }
