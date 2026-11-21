import { startServer, launch, page, sleep, SHOTS } from './pw.mjs';
const port = 3887, srv = await startServer(port, '25');
const b = await launch();
const ok = (c, m) => console.log((c ? 'PASS ' : 'FAIL ') + m);
try {
  const p = await page(b, 1280, 720);
  await p.goto(`http://localhost:${port}/?gfx=min`); await p.waitForSelector('#name'); await p.fill('#name', 'Wei'); await p.click('[data-do=create]');
  await p.waitForSelector('[data-do=start]');
  ok(await p.$eval('[data-opt=rounds]', (e) => e.value === '0' && /^One hand$/.test(e.selectedOptions[0].text)), 'lobby defaults to One hand');
  await p.screenshot({ path: `${SHOTS}/b1-lobby.png` });
  await p.evaluate(() => { const d = document.querySelector('details.more'); if (d && !d.open) d.querySelector('summary').click(); }); await sleep(200); await p.selectOption('[data-opt=botSpeed]', '3'); await sleep(200);
  await p.click('[data-do=start]'); await p.waitForFunction(() => __mj.S && __mj.S.hand);
  await p.evaluate(() => { setInterval(() => { const S = __mj.S; if (!S || S.room.phase !== 'playing' || !S.hand) return; const o = S.hand.options, h = S.hand.hands[S.you.seat];
    if (o.claim) __mj.act(o.claim.win ? { type: 'claim', claim: 'win' } : { type: 'pass' }); else if (o.draw) __mj.act({ type: 'draw' }); else if (o.win) __mj.act({ type: 'win' }); else if (o.discard) __mj.act({ type: 'discard', uid: h[h.length - 1] }); }, 150); });
  for (let hand = 1; hand <= 2; hand++) {
    await p.waitForFunction((n) => __mj.S.room.phase === 'handEnd' && __mj.S.hand.no === n && !document.getElementById('result').hidden, hand, { timeout: 120000 });
    if (hand === 1) { ok(await p.isVisible('[data-do=finish]') && await p.isVisible('[data-do=ready]'), 'after a hand: Next hand, and Finish for tonight for the host'); await p.screenshot({ path: `${SHOTS}/b2-slip.png` }); await p.click('[data-do=ready]'); }
  }
  await p.click('[data-do=finish]'); await sleep(600);
  const end = await p.evaluate(() => ({ phase: __mj.S.room.phase, text: document.getElementById('result').innerText, hands: __mj.S.room.game.history.length }));
  ok(end.phase === 'gameEnd' && /Hands won/.test(end.text) && /Start again from zero/.test(end.text) && end.hands === 2, 'Finish for tonight shows the final tally after ' + end.hands + ' hands');
  await p.screenshot({ path: `${SHOTS}/b3-final.png` });
} catch (e) { console.log('ERROR', e.message.slice(0, 300)); } finally { await b.close(); srv.kill(); }
