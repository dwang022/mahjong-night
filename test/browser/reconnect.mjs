import { startServer, launch, page, sleep, SHOTS } from './pw.mjs';
const port = 3892;
const RIG = { hands: ['1c 2c 3c 4c 5c 6c 7c 8c 9c R R 2b 3b 9d', '2d 5d 8d 2b 5b 8b 2c 5c 8c E S W N', '3d 6d 9c 3b 6b 9b 3c 6c 9c E S W N', '1d 4d 7d 1b 4b 7b 1c 4c 7c E S W N'], live: '9d 9d 9d 9d 9d 9d 9d 9d' };
const srv = await startServer(port, '3', { MJ_RIG: JSON.stringify(RIG) });
const b = await launch();
const ok = (c, m) => console.log((c ? 'PASS ' : 'FAIL ') + m);
try {
  const p = await page(b, 1100, 620);
  await p.addInitScript(() => { try { localStorage.setItem('mj_waits', '1'); } catch {} });
  await p.goto(`http://localhost:${port}/?gfx=min`); await p.waitForSelector('#name'); await p.fill('#name', 'Wei'); await p.click('[data-do=create]');
  await p.waitForSelector('[data-do=start]');
  await p.evaluate(() => { const d = document.querySelector('details.more'); if (d && !d.open) d.querySelector('summary').click(); }); await sleep(200); await p.selectOption('[data-opt=botSpeed]', '1'); await sleep(200);
  await p.click('[data-do=start]'); await p.waitForFunction(() => __mj.S && __mj.S.hand && __mj.S.hand.phase === 'discard' && __mj.S.hand.options.discard, null, { timeout: 20000 });
  await sleep(10500);
  const nine = await p.evaluate(() => { const S = __mj.S; return S.hand.hands[S.you.seat].find((u) => S.hand.faces[u] === 8); });
  await p.evaluate((u) => __mj.act({ type: 'discard', uid: u }), nine); await sleep(900);
  const w = await p.evaluate(() => ({ vis: !document.getElementById('waits').hidden, n: document.querySelectorAll('#waits img').length, text: document.getElementById('waits').innerText.replace(/\s+/g, ' ') }));
  ok(w.vis && w.n === 2, `waiting helper shows both waits (${w.text})`);
  await p.screenshot({ path: `${SHOTS}/98-waits.png` });
  // drop the connection: the client should notice, reconnect, and come back to the same seat and tiles
  const before = await p.evaluate(() => ({ seat: __mj.S.you.seat, hand: __mj.S.hand.hands[__mj.S.you.seat].slice().sort().join() }));
  await p.evaluate(() => { window.__s0 = __mj.sock; window.__sawBanner = false; new MutationObserver(() => { if (!document.getElementById('banner').hidden) window.__sawBanner = true; }).observe(document.getElementById('banner'), { attributes: true }); __mj.sock.close(); });
  await p.waitForFunction(() => __mj.sock !== window.__s0 && document.getElementById('banner').hidden && __mj.sock.readyState === 1, null, { timeout: 15000 }); await sleep(800);
  const bannerShown = await p.evaluate(() => window.__sawBanner);
  const after = await p.evaluate(() => ({ seat: __mj.S.you.seat, hand: __mj.S.hand.hands[__mj.S.you.seat].filter((u) => __mj.S.hand.faces[u] !== undefined).length, n: __mj.S.hand.hands[__mj.S.you.seat].length, phase: __mj.S.room.phase }));
  ok(bannerShown && after.seat === before.seat && after.hand === after.n && after.n >= 13, `reconnects by itself and keeps seat and tiles (banner shown: ${bannerShown})`);
  // play on after the reconnect
  let played = 0;
  for (let i = 0; i < 40 && played < 2; i++) { const s = await p.evaluate(() => ({ o: __mj.S.hand.options, h: __mj.S.hand.hands[__mj.S.you.seat], ph: __mj.S.room.phase })); if (s.ph !== 'playing') break; if (s.o.claim) await p.evaluate(() => __mj.act({ type: 'pass' })); else if (s.o.draw) await p.evaluate(() => __mj.act({ type: 'draw' })); else if (s.o.discard) { played++; await p.evaluate((u) => __mj.act({ type: 'discard', uid: u }), s.h[s.h.length - 1]); } await sleep(400); }
  ok(played >= 1, 'play continues after reconnecting');
} catch (e) { console.log('ERROR', e.message.slice(0, 300)); } finally { await b.close(); srv.kill(); }
