// The lesson in its Taiwanese form: choose the game on the first card, play the staged sixteen-tile hand to the win.
import { startServer, launch, page, sleep, SHOTS } from './pw.mjs';
const port = 3887, srv = await startServer(port);
const b = await launch();
const ok = (c, m) => console.log((c ? 'PASS ' : 'FAIL ') + m);
try {
  const p = await page(b, 1280, 720);
  await p.goto(`http://localhost:${port}/?gfx=min`); await p.waitForSelector('[data-do=learn]'); await p.click('[data-do=learn]');
  await p.waitForSelector('#coach.big [data-coach=alt]');
  ok(/Which game/.test(await p.innerText('#coach')) && !(await p.isVisible('#panel')), 'the first card asks which game');
  await p.click('[data-coach=alt]'); await sleep(300);
  ok(/The tiles/.test(await p.innerText('#coach')), 'choosing Taiwan moves on');
  await p.click('[data-coach=go]'); await sleep(300);
  ok(/Five sets and a pair/.test(await p.innerText('#coach')), 'the goal is five sets and a pair');
  await p.click('[data-coach=go]');
  const waitSay = (re, ms = 40000) => p.waitForFunction((src) => new RegExp(src).test(document.querySelector('#coach .say').innerText), re.source, { timeout: ms });
  const st = () => p.evaluate(() => { const S = __mj.S; return { hand: S.hand.hands[S.you.seat].map((u) => [u, S.hand.faces[u]]), o: S.hand.options, melds: S.hand.melds[S.you.seat].length, variant: S.room.opts.variant }; });
  const throwKind = async (k) => { const s = await st(); await p.evaluate((u) => __mj.act({ type: 'discard', uid: u }), s.hand.find(([, kk]) => kk === k)[0]); };
  await waitSay(/dealt a flower/);
  let s = await st();
  ok(s.variant === 'tw' && s.hand.length === 17, 'a sixteen-tile table: seventeen in the dealer\'s hand');
  await p.screenshot({ path: `${SHOTS}/tw-lesson-arrange.png` });
  await p.click('[data-coach=go]'); await sleep(400); await p.click('[data-coach=go]');
  await waitSay(/4-5-6 Characters/); await throwKind(30);
  await waitSay(/hold two/s); await sleep(300); await p.click('[data-do=pass]');
  await waitSay(/Red Dragon/); await sleep(300); await p.click('[data-claim=pung]');
  await waitSay(/1 Bamboo/); await sleep(300); await throwKind(9);
  await waitSay(/on your left/); await sleep(300); await p.click('[data-claim=chow]');
  await waitSay(/7 Characters/); await sleep(300); await throwKind(24);
  await waitSay(/Take a tile from the wall/); await p.keyboard.press('Space');
  await waitSay(/4 Bamboo/); await sleep(300); await throwKind(12);
  await waitSay(/That's your tile/); await sleep(300); await p.click('[data-claim=win]');
  await waitSay(/scored in tai/, 15000); await sleep(500);
  const r = await p.evaluate(() => ({ w: __mj.S.hand.result.winners[0], d: __mj.S.hand.result.deltas, slip: document.getElementById('result').innerText }));
  ok(r.w.faan === 2 && r.w.dealerPlus === 1 && r.d[0] === 6 && /2 tai/.test(r.slip) && !/faan/.test(r.slip), `won with two tai, paid 6 by the thrower (${r.d})`);
  await p.screenshot({ path: `${SHOTS}/tw-lesson-score.png` });
  await p.click('[data-coach=go]'); await sleep(300);
  ok(/no minimum/.test(await p.innerText('#coach')), 'closing card');
} catch (e) { console.log('ERROR', e.message.slice(0, 400)); } finally { await b.close(); srv.kill(); }
