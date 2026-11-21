import { startServer, launch, page, sleep, SHOTS } from './pw.mjs';
const port = 3890;
const RIG = { hands: ['2d 3d 5d 6d 2b 3b 5b 6b 2c 3c 5c 6c 8c E', '2d 5d 8d 2b 5b 8b 2c 5c 8c E S W N', '3d 6d 9c 3b 6b 9b 3c 6c 9c E S W N', '4d 7d 4b 7b 4c 7c 1d 1b 1c 4d 4b 4c 7d'] };
const srv = await startServer(port, '4', { MJ_RIG: JSON.stringify(RIG) });
const b = await launch();
const ok = (c, m) => console.log((c ? 'PASS ' : 'FAIL ') + m);
try {
  const p = await page(b, 1100, 620);
  await p.goto(`http://localhost:${port}/?gfx=min`); await p.waitForSelector('#name'); await p.fill('#name', 'Wei'); await p.click('[data-do=create]');
  await p.waitForSelector('[data-do=start]');
  await p.evaluate(() => { const d = document.querySelector('details.more'); if (d && !d.open) d.querySelector('summary').click(); }); await sleep(200); await p.selectOption('[data-opt=claimSeconds]', '60'); await sleep(200);
  await p.click('[data-do=start]'); await p.waitForFunction(() => __mj.S && __mj.S.hand && __mj.S.hand.options.discard, null, { timeout: 20000 });
  await sleep(10500);
  let tested = 0, viaWall = false;
  for (let i = 0; i < 200 && tested < 2; i++) {
    const s = await p.evaluate(() => { const S = __mj.S; return { o: S.hand.options, h: S.hand.hands[S.you.seat], ph: S.room.phase, prompt: __mj.can.passDraw ? 'just take your tile' : '', from: S.hand.claim && S.hand.claim.from, draw: __mj.table.drawUid }; });
    if (s.ph !== 'playing') break;
    if (s.o.claim) {
      if (/just take your tile/.test(s.prompt)) {
        const n = s.h.length;
        if (tested === 0) await p.keyboard.press('Space'); else { const w = await p.evaluate((u) => __mj.at(u), s.draw); await p.mouse.click(w[0], w[1]); viaWall = true; }
        await p.waitForFunction((n0) => { const S = __mj.S; return S.hand.hands[S.you.seat].length === n0 + 1 || S.hand.flowers[S.you.seat].length > 0 && S.hand.options.discard; }, n, { timeout: 8000 }).then(() => { tested++; ok(true, `passing by ${tested === 1 ? 'pressing Space' : 'tapping the wall'} draws the next tile`); }, () => { tested = 9; ok(false, 'pass-and-draw did not draw'); });
        if (tested === 1) await p.screenshot({ path: `${SHOTS}/99-passdraw.png` });
      } else { console.log('claim w/o passDraw:', JSON.stringify(s.o.claim), 'from', s.from, '|', s.prompt); await p.evaluate(() => __mj.act({ type: 'pass' })); }
    } else if (s.o.draw) await p.evaluate(() => __mj.act({ type: 'draw' }));
    else if (s.o.discard) await p.evaluate((u) => __mj.act({ type: 'discard', uid: u }), s.h[s.h.length - 1]);
    await sleep(250);
  }
  ok(tested === 2 && viaWall, 'both pass-and-draw routes exercised (' + tested + ')');
} catch (e) { console.log('ERROR', e.message.slice(0, 300)); } finally { await b.close(); srv.kill(); }
