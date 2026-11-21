// Four players in the video call while the game is played, then a rough evening: people leave and re-join the call,
// reload the page, lose their connection, switch cameras off and on. At every check each player must have a moving
// picture and sound from each of the others, and nothing may pile up.   node test/browser/call-soak.mjs [seconds]
import { startServer, sleep } from './pw.mjs';
import { chromium } from 'playwright';
const SECS = +(process.argv[2] || 60), port = 3896, srv = await startServer(port, '3');
const b = await chromium.launch({ executablePath: process.env.CHROME || undefined, args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--no-sandbox', '--autoplay-policy=no-user-gesture-required'] });
let fails = 0; const ok = (c, m) => { if (!c) fails++; console.log((c ? 'PASS ' : 'FAIL ') + m); };
const fakeMic = () => { const real = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices); navigator.mediaDevices.getUserMedia = async (c) => { const out = new MediaStream(); if (c.video) for (const t of (await real({ video: c.video })).getVideoTracks()) out.addTrack(t); if (c.audio) { const ac = new AudioContext(), d = ac.createMediaStreamDestination(), o = ac.createOscillator(), g = ac.createGain(); g.gain.value = 0.01; o.connect(g).connect(d); o.start(); out.addTrack(d.stream.getAudioTracks()[0]); } return out; };
  // count every connection this page ever opens, so a leak shows
  const RPC = window.RTCPeerConnection; window.__pcs = []; window.RTCPeerConnection = function (...a) { const pc = new RPC(...a); window.__pcs.push(pc); return pc; }; window.RTCPeerConnection.prototype = RPC.prototype; };
const auto = () => { clearInterval(window.__auto); window.__auto = setInterval(() => { const S = __mj.S; if (!S || !S.hand || S.you.seat < 0) return; if (S.room.phase === 'handEnd') { const r = document.querySelector('[data-do=ready]'); if (r) r.click(); return; } if (S.room.phase !== 'playing') return; const o = __mj.can, h = S.hand.hands[S.you.seat];
  if (o.claim) __mj.act(o.claim.win ? { type: 'claim', claim: 'win' } : { type: 'pass' }); else if (o.draw) __mj.act({ type: 'draw' }); else if (o.win) __mj.act({ type: 'win' }); else if (o.discard) __mj.act({ type: 'discard', uid: h[h.length - 1] }); }, 700); };
const names = ['Ann', 'Bo', 'Cy', 'Di'], pages = [];
try {
  let code = '';
  for (const n of names) {
    const p = await (await b.newContext({ viewport: { width: 1000, height: 600 }, permissions: ['camera', 'microphone'] })).newPage();
    p.on('pageerror', (e) => { fails++; console.log('PAGEERROR', n, e.message); }); await p.addInitScript(fakeMic);
    await p.goto(`http://localhost:${port}/?gfx=min${code ? '&room=' + code : ''}`); await p.waitForSelector('#name'); await p.fill('#name', n);
    await p.click(code ? '[data-do=join-url]' : '[data-do=create]'); await p.waitForSelector('.seats');
    if (!code) code = await p.evaluate(() => __mj.S.room.code);
    pages.push(p);
  }
  await sleep(500); await pages[0].click('[data-do=start]');
  for (const p of pages) { await p.waitForFunction(() => __mj.S && __mj.S.hand); await p.evaluate(auto); }
  const toggle = async (p) => { await p.evaluate(() => { document.querySelector('[data-do=menu]').click(); document.querySelector('[data-tool=call]').click(); }); };
  const inCall = (p) => p.evaluate(() => __mj.call.on);
  const settle = (p) => p.waitForFunction(() => !__mj.call.joining, null, { timeout: 10000 });
  const snap = (p) => p.evaluate(() => ({ cams: [...document.querySelectorAll('#cams .cam:not(.me)')].map((el) => { const v = el.querySelector('video'); return { id: el.dataset.id, t: v.currentTime, w: v.videoWidth, audio: !!(v.srcObject && v.srcObject.getAudioTracks().some((t) => t.readyState === 'live')), wait: el.classList.contains('wait') }; }),
    peers: __mj.call.peers.size, openPcs: window.__pcs.filter((pc) => pc.connectionState !== 'closed').length, everPcs: window.__pcs.length, videos: document.querySelectorAll('video').length, tracks: __mj.call.local ? __mj.call.local.getTracks().length : 0 }));
  // every player has moving picture and live sound from each of the others
  const allGood = async (label, want = 3) => {
    let last = '';
    for (let tries = 0; tries < 12; tries++) {
      const a = await Promise.all(pages.map(snap)); await sleep(1500); const z = await Promise.all(pages.map(snap));
      const bad = [];
      z.forEach((s, i) => { if (s.cams.length !== want) bad.push(`${names[i]} sees ${s.cams.length}`); for (const c of s.cams) { const before = a[i].cams.find((x) => x.id === c.id); if (!(c.w > 0 && before && c.t > before.t && c.audio && !c.wait)) bad.push(`${names[i]}<-${c.id} stalled`); } if (s.peers !== want || s.openPcs !== want) bad.push(`${names[i]} holds ${s.peers} links, ${s.openPcs} open connections`); if (s.videos !== want + 1) bad.push(`${names[i]} has ${s.videos} video elements`); });
      if (!bad.length) { ok(true, `${label}: all ${pages.length} see and hear each other (open connections ${z.map((s) => s.openPcs).join('/')}, ever made ${z.map((s) => s.everPcs).join('/')})`); return; }
      last = bad.join('; '); await sleep(1500);
    }
    ok(false, `${label}: ${last}`);
  };
  for (const p of pages) { await toggle(p); await sleep(300); }
  await allGood('everyone joined');
  // steady play
  const t0 = Date.now(); let checks = 0;
  while (Date.now() - t0 < SECS * 1000) { await sleep(8000); checks++; if (checks % 3 === 0) await allGood(`after ${Math.round((Date.now() - t0) / 1000)} s of play`); }
  const hands = await pages[0].evaluate(() => __mj.S.room.game.history.length);
  console.log(`(${hands} hands finished during the soak)`);
  // churn
  for (let i = 0; i < 8; i++) { await toggle(pages[1]); await sleep(250 + (i % 3) * 400); await toggle(pages[1]); await sleep(300 + (i % 2) * 900); }
  await settle(pages[1]);
  if (!(await inCall(pages[1]))) await toggle(pages[1]);
  await allGood('after Bo left and re-joined the call 8 times');
  if (process.env.DBG) { console.log(await pages[1].evaluate(() => JSON.stringify(window.__pcs.map((pc) => [pc.connectionState, pc.signalingState, pc.iceConnectionState, [...__mj.call.peers.values()].some((p) => p.pc === pc)])))); console.log('healthz', await (await fetch(`http://localhost:${port}/healthz`)).text()); const t = Date.now(); await pages[0].evaluate(() => fetch('/healthz').then((r) => r.text())).then((x) => console.log('page fetch ok', Date.now() - t, x), (e) => console.log('page fetch ERR', e.message)); }
  for (let i = 0; i < 4; i++) { await pages[2].evaluate(() => __mj.sock.close()); await sleep(1500 + i * 500); }
  await allGood('after Cy lost the connection 4 times');
  if (process.env.DBG) console.log('CY', await pages[2].evaluate(() => JSON.stringify(window.__pcs.filter((pc) => pc.connectionState !== 'closed').map((pc) => [pc.connectionState, pc.signalingState, pc.iceConnectionState, [...__mj.call.peers.entries()].filter(([, p]) => p.pc === pc).map(([id, p]) => id + (p.offerer ? ' offerer' : ' answerer'))[0] || 'ORPHAN', pc.getTransceivers().length]))), await pages[2].evaluate(() => __mj.S.you.id + ' peers ' + [...__mj.call.peers.keys()]));
  for (let i = 0; i < 12; i++) { await pages[3].evaluate(() => document.querySelector('#cams .me [data-do=cam]').click()); await sleep(350); }
  await sleep(1500); await allGood('after Di switched the camera off and on 6 times');
  for (let i = 0; i < 3; i++) { const t = Date.now(); await pages[0].reload({ waitUntil: 'commit' }); await pages[0].waitForFunction(() => window.__mj && __mj.S && __mj.S.hand, null, { timeout: 90000 }); if (process.env.DBG) console.log('reload took', Date.now() - t); await pages[0].evaluate(auto); await sleep(800); await toggle(pages[0]); await sleep(2500); }
  await allGood('after Ann reloaded the page 3 times');
  // two leave: the other two carry on with exactly one link each
  await toggle(pages[0]); await toggle(pages[1]); await sleep(1500);
  const rest = await Promise.all([snap(pages[2]), snap(pages[3])]);
  ok(rest.every((s) => s.cams.length === 1 && s.peers === 1 && s.openPcs === 1), `two leave, two carry on (links ${rest.map((s) => s.peers)}, open connections ${rest.map((s) => s.openPcs)})`);
  const gone = await Promise.all([snap(pages[0]), snap(pages[1])]);
  ok(gone.every((s) => s.cams.length === 0 && s.peers === 0 && s.openPcs === 0 && s.tracks === 0), 'those who left hold no links, no camera, no microphone');
} catch (e) { fails++; console.log('ERROR', e.message.slice(0, 500)); } finally { await b.close(); srv.kill(); }
console.log(fails ? `${fails} FAILED` : 'call soak OK');
