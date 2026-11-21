import { startServer, launch, page, sleep, SHOTS } from './pw.mjs';
const port = 3889, srv = await startServer(port, '25');
const b = await launch();
const ok = (c, m) => console.log((c ? 'PASS ' : 'FAIL ') + m);
try {
  const p = await page(b, 1280, 720);
  await p.goto(`http://localhost:${port}/?gfx=min`); await p.waitForSelector('#name'); await p.fill('#name', 'Wei'); await p.click('[data-do=create]');
  await p.waitForSelector('[data-do=start]');
  const rows = () => p.$$eval('[data-opt]', (els) => els.map((e) => e.dataset.opt));
  let r = await rows();
  ok(r[0] === 'variant' && r[1] === 'scoring' && !['minFaan', 'faanCap', 'fullPay'].some((k) => r.includes(k)) && !r.includes('quickDeal'), 'payment off by default: no faan options, no between-hands dropdown (' + r.join(',') + ')');
  await p.screenshot({ path: `${SHOTS}/a1-lobby-off.png` });
  await p.selectOption('[data-opt=scoring]', 'true'); await sleep(400);
  r = await rows();
  ok(['minFaan', 'faanCap', 'fullPay'].every((k) => r.includes(k)), 'payment on: faan options appear (' + r.join(',') + ')');
  await p.screenshot({ path: `${SHOTS}/a2-lobby-on.png` });
  await p.selectOption('[data-opt=scoring]', 'false'); await sleep(400);
  ok(!(await rows()).includes('minFaan'), 'switching it off hides them again');
  await p.evaluate(() => { const d = document.querySelector('details.more'); if (d && !d.open) d.querySelector('summary').click(); }); await sleep(200); await p.selectOption('[data-opt=botSpeed]', '3'); await sleep(300);
  await p.click('[data-do=start]'); await p.waitForFunction(() => __mj.S && __mj.S.hand);
  await p.evaluate(() => { setInterval(() => { const S = __mj.S; if (!S || S.room.phase !== 'playing' || !S.hand) return; const o = S.hand.options, h = S.hand.hands[S.you.seat];
    if (o.claim) __mj.act(o.claim.win ? { type: 'claim', claim: 'win' } : { type: 'pass' }); else if (o.draw) __mj.act({ type: 'draw' }); else if (o.win) __mj.act({ type: 'win' }); else if (o.discard) __mj.act({ type: 'discard', uid: h[h.length - 1] }); }, 150); });
  for (let i = 0; i < 400; i++) { const t = await p.evaluate(() => __mj.S.room.phase === 'handEnd' && __mj.S.hand.result.type); if (t === 'win') break; if (t === 'draw') { await sleep(2500); await p.click('[data-do=ready]').catch(() => {}); } await sleep(400); }
  await sleep(4000);
  const s = await p.evaluate(() => ({ deltas: __mj.S.hand.result.deltas, scores: __mj.S.room.seats.map((x) => x.score), slip: document.getElementById('result').innerText, plates: document.getElementById('plates').innerText }));
  ok(s.deltas.reduce((a, b) => a + b) === 1 && Math.max(...s.deltas) === 1 && Math.min(...s.deltas) === 0, 'winner chalks up one hand, nobody pays (' + s.deltas.join('/') + ')');
  ok(!/faan|pts/.test(s.slip) && /won/.test(s.slip) && /\bwins?\b/.test(s.plates), 'slip and name plates talk about hands won, not faan or points');
  await p.screenshot({ path: `${SHOTS}/a3-slip-off.png` });
} catch (e) { console.log('ERROR', e.message.slice(0, 300)); } finally { await b.close(); srv.kill(); }
