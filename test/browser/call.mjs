// Video call between three browsers at one table (Chrome's fake camera and microphone): everyone sees and hears
// everyone, camera and microphone switches reach the others, and leaving the call takes the picture away.
import { startServer, sleep, SHOTS } from './pw.mjs';
import { chromium } from 'playwright';
const port = 3897, srv = await startServer(port, '3');
const b = await chromium.launch({ executablePath: process.env.CHROME || undefined, args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--no-sandbox', '--autoplay-policy=no-user-gesture-required'] });
const ok = (c, m) => console.log((c ? 'PASS ' : 'FAIL ') + m);
try {
  const mk = async () => { const p = await (await b.newContext({ viewport: { width: 1100, height: 620 }, permissions: ['camera', 'microphone'] })).newPage(); p.on('pageerror', (e) => console.log('PAGEERROR', e.message));
    // headless Chrome has a fake camera but, on some machines, no usable fake microphone: give it a tone to send instead
    await p.addInitScript(() => { const real = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices); navigator.mediaDevices.getUserMedia = async (c) => { const out = new MediaStream(); if (c.video) for (const t of (await real({ video: c.video })).getVideoTracks()) out.addTrack(t); if (c.audio) { const ac = new AudioContext(), d = ac.createMediaStreamDestination(), o = ac.createOscillator(), g = ac.createGain(); g.gain.value = 0.01; o.connect(g).connect(d); o.start(); out.addTrack(d.stream.getAudioTracks()[0]); } return out; }; });
    return p; };
  const [A, B, C] = [await mk(), await mk(), await mk()];
  await A.goto(`http://localhost:${port}/?gfx=min`); await A.waitForSelector('#name'); await A.fill('#name', 'Ann'); await A.click('[data-do=create]'); await A.waitForSelector('[data-do=start]');
  const code = await A.evaluate(() => __mj.S.room.code);
  for (const [p, n] of [[B, 'Bo'], [C, 'Cy']]) { await p.goto(`http://localhost:${port}/?gfx=min&room=${code}`); await p.waitForSelector('#name'); await p.fill('#name', n); await p.click('[data-do=join-url]'); await p.waitForSelector('.seats'); }
  await sleep(400); await A.click('[data-do=start]');
  for (const p of [A, B, C]) await p.waitForFunction(() => __mj.S && __mj.S.hand);
  const join = async (p) => { await p.click('[data-do=menu]'); await p.click('[data-tool=call]'); await sleep(600); };
  const cams = (p) => p.evaluate(() => [...document.querySelectorAll('#cams .cam')].map((el) => { const v = el.querySelector('video'); return { me: el.classList.contains('me'), w: v.videoWidth, t: +v.currentTime.toFixed(1), novid: el.classList.contains('novid'), nomic: el.classList.contains('nomic'), audio: !!(v.srcObject && v.srcObject.getAudioTracks().length), paused: v.paused }; }));
  await join(A);
  let a = await cams(A);
  ok(a.length === 1 && a[0].me && a[0].w > 0, 'joining shows your own picture');
  ok((await cams(B)).length === 0, 'someone not in the call sees no pictures');
  await join(B); await join(C); await sleep(3500);
  for (const [p, n] of [[A, 'Ann'], [B, 'Bo'], [C, 'Cy']]) {
    const c = await cams(p), others = c.filter((x) => !x.me);
    ok(c.length === 3 && others.length === 2 && others.every((x) => x.w > 0 && x.t > 0 && x.audio && !x.paused), `${n} sees and hears the other two (${JSON.stringify(others.map((x) => [x.w, x.t]))})`);
  }
  await A.screenshot({ path: `${SHOTS}/call-3.png` });
  await B.click('#cams .me [data-do=cam]'); await B.click('#cams .me [data-do=mic]'); await sleep(900);
  a = (await cams(A)).filter((x) => !x.me);
  ok(a.filter((x) => x.novid && x.nomic).length === 1, 'Bo turning camera and microphone off shows on Ann\'s screen');
  ok(await B.evaluate(() => !__mj.call.local.getVideoTracks().length), 'and Bo\'s camera is really let go');
  await B.click('#cams .me [data-do=cam]'); await sleep(2500);
  const t1 = (await cams(A)).filter((x) => !x.me).map((x) => x.t); await sleep(1000);
  const a2 = (await cams(A)).filter((x) => !x.me);
  ok(a2.every((x) => !x.novid) && a2.every((x, i) => x.t > t1[i]), 'Bo\'s camera comes back and the picture is moving again');
  await A.screenshot({ path: `${SHOTS}/call-back.png` });
  // a dropped connection to the game server does not end the call, and the picture survives the reconnect
  await C.evaluate(() => __mj.sock.close());
  let c2 = [], secs = 0;                               // the links are made afresh after a reconnect: give them a moment
  for (; secs < 20; secs++) { await sleep(1000); c2 = (await cams(C)).filter((x) => !x.me); if (c2.length === 2 && c2.every((x) => x.w > 0)) break;
    if (process.env.DBG && secs === 4) for (const [n, p] of [['A', A], ['B', B], ['C', C]]) console.log(n, await p.evaluate(() => JSON.stringify({ me: __mj.S.you.id, on: __mj.call.on, srvCall: __mj.S.room.seats.map((x) => x && x.id && (x.id + ':' + !!x.call)), peers: [...__mj.call.peers].map(([id, q]) => [id, q.offerer ? 'off' : 'ans', q.sid, q.pc.connectionState, q.pc.signalingState, q.pc.iceGatheringState]) }))); }
  console.log(`  (pictures back ${secs + 1} s after the reconnect)`);
  ok(c2.length === 2 && c2.every((x) => x.w > 0), 'Cy reconnects to the table and is still in the call');
  await join(C); await sleep(900);                    // the same menu item leaves
  ok((await cams(A)).length === 2 && (await cams(C)).length === 0, 'leaving the call removes the picture for everyone');
  ok(await C.evaluate(() => !__mj.call.local), 'and lets go of camera and microphone');
} catch (e) { console.log('ERROR', e.message.slice(0, 400)); } finally { await b.close(); srv.kill(); }
