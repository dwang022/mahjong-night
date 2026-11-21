// Follow the tutorial from the first card to the practice table, with real clicks and drags,
// trying a wrong move at each kind of step to check the guard rails.
import { startServer, launch, page, sleep, SHOTS } from './pw.mjs';
const port = 3888, srv = await startServer(port);
const b = await launch();
const ok = (c, m) => console.log((c ? 'PASS ' : 'FAIL ') + m);
try {
  const p = await page(b, 1280, 720);
  await p.goto(`http://localhost:${port}/?gfx=${process.argv[2] || 'min'}`); await p.waitForSelector('[data-do=learn]');
  await p.click('[data-do=learn]');
  await p.waitForSelector('#coach.big [data-coach=go]');
  ok(/Pull up a chair/.test(await p.innerText('#coach')) && !(await p.isVisible('#panel')), 'lesson opens with the welcome card, lobby hidden');
  await p.screenshot({ path: `${SHOTS}/t1-welcome.png` });
  await p.click('[data-coach=go]'); await sleep(300); ok((await p.$$('#coach .ct img')).length === 18, 'tile guide shows suits, winds, dragons, flowers'); await p.screenshot({ path: `${SHOTS}/t2-tiles.png` });
  await p.click('[data-coach=go]'); await sleep(300); await p.screenshot({ path: `${SHOTS}/t3-goal.png` });
  await p.click('[data-coach=go]');
  const say = () => p.innerText('#coach .say');
  const waitSay = (re, ms = 40000) => p.waitForFunction((src) => new RegExp(src).test(document.querySelector('#coach .say').innerText), re.source, { timeout: ms });
  const st = () => p.evaluate(() => { const S = __mj.S; return { hand: S.hand.hands[S.you.seat].map((u) => [u, S.hand.faces[u]]), o: S.hand.options, melds: S.hand.melds[S.you.seat].length, disc: S.hand.discards[S.you.seat].length, coach: __mj.table.coachUid, draw: __mj.table.drawUid, claim: S.hand.claim && S.hand.claim.uid, phase: S.room.phase }; });
  const at = (uid) => p.evaluate((u) => __mj.at(u), uid);
  const drag = async (from, to, steps = 8) => { await p.mouse.move(from[0], from[1]); await p.mouse.down(); for (let i = 1; i <= steps; i++) { await p.mouse.move(from[0] + ((to[0] - from[0]) * i) / steps, from[1] + ((to[1] - from[1]) * i) / steps); await sleep(60); } await sleep(150); await p.mouse.up(); await sleep(700); };
  const uidOf = (s, kind) => s.hand.find(([, k]) => k === kind)[0];
  ok(/washed/.test(await say()), 'coach narrates the deal');
  await waitSay(/dealt a flower/); await p.screenshot({ path: `${SHOTS}/t4-arrange.png` });
  let s = await st();
  // guard rail: throwing before being asked is refused
  await drag(await at(s.hand[0][0]), [640, 320]); let s2 = await st();
  ok(s2.disc === 0 && s2.hand.length === 14, 'cannot throw a tile before the coach asks');
  await p.click('[data-coach=go]'); await sleep(500);
  const sorted = await p.evaluate(() => { const f = __mj.S.hand.faces, o = __mj.table.myOrder.map((u) => f[u]); return o.every((k, i) => i === 0 || o[i - 1] <= k); });
  ok(sorted && /Looks good/.test(await p.innerText('#coach .go')), '"Tidy it for me" sorts the hand');
  await p.click('[data-coach=go]'); await waitSay(/North wind/);
  s = await st(); ok(s.coach === uidOf(s, 30), 'the North wind is lifted and glowing');
  await p.screenshot({ path: `${SHOTS}/t5-throw.png` });
  await drag(await at(uidOf(s, 4)), [640, 320]); s2 = await st();
  ok(s2.disc === 0 && s2.hand.length === 14, 'throwing the wrong tile is refused and it returns to the hand');
  await drag(await at(uidOf(s2, 30)), [640, 320]); s2 = await st(); ok(s2.disc === 1, 'throwing the North wind works');
  await waitSay(/9 Dots.*hold two/s); await sleep(400);
  await p.screenshot({ path: `${SHOTS}/t6-pass.png` });
  ok(await p.$eval('[data-do=pass]', (e) => e.classList.contains('coach')) && await p.$eval('[data-claim=pung]', (e) => e.classList.contains('dim')), 'Pass is ringed, Pong is dimmed');
  await p.click('[data-claim=pung]'); await sleep(500); s = await st(); ok(s.melds === 0 && !!s.o.claim, 'pressing Pong at the wrong moment is refused');
  await p.click('[data-do=pass]');
  await waitSay(/Red Dragon/); await sleep(400); await p.click('[data-claim=pung]'); await sleep(900); s = await st(); ok(s.melds === 1, 'pong the Red Dragon');
  await waitSay(/1 Bamboo/); s = await st(); await drag(await at(uidOf(s, 9)), [640, 320]);
  await waitSay(/on your left/); await sleep(400); await p.screenshot({ path: `${SHOTS}/t7-chi.png` });
  await p.keyboard.press('Space'); await sleep(500); s = await st(); ok(!!s.o.claim, 'skipping the chi by reaching for the wall is refused');
  await p.click('[data-claim=chow]'); await sleep(900); s = await st(); ok(s.melds === 2, 'chi the 1 Dots');
  await waitSay(/7 Characters/); s = await st(); await drag(await at(uidOf(s, 24)), [640, 320]);
  await waitSay(/Take a tile from the wall/); s = await st(); const w = await at(s.draw); await p.mouse.click(w[0], w[1]); await sleep(900);
  await waitSay(/4 Bamboo/); s = await st(); ok(s.hand.length === 8, 'drew from the wall');
  await drag(await at(uidOf(s, 12)), [640, 320]);
  await waitSay(/That's your tile/); await sleep(400); await p.screenshot({ path: `${SHOTS}/t8-win.png` });
  await p.click('[data-claim=win]');
  await waitSay(/scored in faan/, 15000); await sleep(600);
  const res = await p.evaluate(() => ({ r: __mj.S.hand.result.winners[0], slip: document.getElementById('result').innerText, ready: !!document.querySelector('#result [data-do=ready]') }));
  ok(res.r.seat === 0 && res.r.faan === 5 && !res.ready, 'won with 5 faan; the slip has no "Next hand" during the lesson');
  await p.screenshot({ path: `${SHOTS}/t9-score.png` });
  await p.click('[data-coach=go]'); await sleep(400); ok(/That's the game/.test(await say()), 'closing card');
  await p.screenshot({ path: `${SHOTS}/t10-done.png` });
  await p.click('[data-coach=go]');
  await p.waitForSelector('[data-do=start]:not([disabled])', { timeout: 15000 });
  const lob = await p.evaluate(() => ({ phase: __mj.S.room.phase, bots: __mj.S.room.seats.filter((x) => x && x.bot).length, code: __mj.S.room.code, coach: document.getElementById('coach').hidden }));
  await p.click('[data-do=start]'); await p.waitForFunction(() => __mj.S.room.phase === 'playing', null, { timeout: 8000 });
  const bots = await p.evaluate(() => __mj.S.room.seats.filter((x) => x.bot).length);
  ok(lob.phase === 'lobby' && bots === 3 && /^[A-Z]{4}$/.test(lob.code) && lob.coach, `"Play the computer" opens a real table, and Start seats three computer players (${lob.code})`);
  // and "Skip the lesson" from the middle returns home
  await p.goto(`http://localhost:${port}/?gfx=min`); await p.waitForSelector('[data-do=learn]'); await p.click('[data-do=learn]'); await p.waitForSelector('[data-coach=skip]'); await p.click('[data-coach=go]'); await p.click('[data-coach=skip]');
  await p.waitForSelector('[data-do=learn]'); ok(await p.evaluate(() => document.getElementById('coach').hidden && !__mj.S), 'skipping the lesson returns to the start screen');
} catch (e) { console.log('ERROR', e.message.slice(0, 400)); } finally { await b.close(); srv.kill(); }
