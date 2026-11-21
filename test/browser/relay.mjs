// Video calls forced through a TURN relay (?relay=1), with relay passwords minted by the game server (coturn's
// shared-secret scheme). A small JS TURN server stands in for coturn. Needs: npm i --no-save playwright node-turn
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';
import { chromium } from 'playwright';
const require = createRequire(import.meta.url);
const Turn = require('node-turn');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const SECRET = 'test-secret-' + crypto.randomBytes(4).toString('hex'), PORT = 3961;
const turn = new Turn({ authMech: 'long-term', realm: 'mahjong', listeningPort: 3479, listeningIps: ['127.0.0.1'], relayIps: ['127.0.0.1'], debugLevel: 'OFF' });
turn.start();
let relayed = 0; const orig = turn.authentification ? null : null;
const srv = spawn('node', ['server/index.js'], { cwd: new URL('../..', import.meta.url).pathname, env: { ...process.env, PORT, MJ_FAST: '3', TURN_SECRET: SECRET, TURN_URLS: 'turn:127.0.0.1:3479?transport=udp' }, stdio: ['ignore', 'pipe', 'inherit'] });
console.log(String(await new Promise((r) => srv.stdout.once('data', r))).trim());
const b = await chromium.launch({ executablePath: process.env.CHROME || undefined, args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required'] });
const fakeMic = () => { const real = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices); navigator.mediaDevices.getUserMedia = async (c) => { const out = new MediaStream(); if (c.video) for (const t of (await real({ video: c.video })).getVideoTracks()) out.addTrack(t); if (c.audio) { const ac = new AudioContext(), d = ac.createMediaStreamDestination(), o = ac.createOscillator(); o.connect(d); o.start(); out.addTrack(d.stream.getAudioTracks()[0]); } return out; }; };
let ok = 0, bad = 0; const check = (c, m) => { c ? ok++ : bad++; console.log((c ? 'PASS ' : 'FAIL ') + m); };
try {
  const ps = [];
  for (const [i, n] of ['Ann', 'Bo', 'Cy'].entries()) {
    const p = await (await b.newContext({ viewport: { width: 900, height: 560 }, permissions: ['camera', 'microphone'] })).newPage();
    p.on('pageerror', (e) => console.log('PAGEERROR', e.message)); await p.addInitScript(fakeMic);
    const code = i ? await ps[0].evaluate(() => __mj.S.room.code) : '';
    await p.goto(`http://localhost:${PORT}/?gfx=min&relay=1${code ? '&room=' + code : ''}`); await p.waitForSelector('#name'); await p.fill('#name', n);
    await p.click(code ? '[data-do=join-url]' : '[data-do=create]'); await p.waitForSelector('.seats'); ps.push(p);
  }
  await sleep(500); await ps[0].click('[data-do=start]');
  for (const p of ps) await p.waitForFunction(() => __mj.S && __mj.S.hand);
  // every relay password must be signed with the shared secret, coturn style; register the good ones with the stand-in relay
  for (const p of ps) {
    const ice = await p.evaluate(() => __mj.call.ice);
    const t = ice.find((x) => x.username);
    const [exp, who] = t.username.split(':');
    const good = crypto.createHmac('sha1', SECRET).update(t.username).digest('base64') === t.credential;
    check(good && +exp > Date.now() / 1000 + 11 * 3600 && who.length > 4, `relay password for ${who} is signed with the secret and lasts 12 hours`);
    if (good) turn.addUser(t.username, t.credential);
  }
  for (const p of ps) { await p.evaluate(() => { document.querySelector('[data-do=menu]').click(); document.querySelector('[data-tool=call]').click(); }); await sleep(300); }
  await sleep(6000);
  const look = (p) => p.evaluate(async () => {
    const out = [];
    for (const [id, peer] of __mj.call.peers) {
      const st = await peer.pc.getStats(); let pair = null, local = null;
      st.forEach((r) => { if (r.type === 'transport' && r.selectedCandidatePairId) pair = st.get(r.selectedCandidatePairId); });
      if (pair) local = st.get(pair.localCandidateId);
      const v = [...document.querySelectorAll('#cams .cam')].find((el) => el.dataset.id === id)?.querySelector('video');
      out.push({ id, state: peer.pc.connectionState, via: local && local.candidateType, w: v ? v.videoWidth : 0, t: v ? v.currentTime : 0 });
    }
    return out;
  });
  const a = await Promise.all(ps.map(look)); await sleep(2000); const z = await Promise.all(ps.map(look));
  z.forEach((links, i) => check(links.length === 2 && links.every((l, j) => l.state === 'connected' && l.via === 'relay' && l.w > 0 && l.t > a[i][j].t), `${['Ann', 'Bo', 'Cy'][i]}: both links go through the relay and the pictures move (${JSON.stringify(links.map((l) => [l.via, l.w, +l.t.toFixed(1)]))})`));
  // a relay password that was not signed with the secret is refused: the relay keeps out strangers
  const p2 = await (await b.newContext()).newPage(); await p2.goto(`http://localhost:${PORT}/icon.svg`);
  const stranger = await p2.evaluate(async () => {
    const pc = new RTCPeerConnection({ iceServers: [{ urls: 'turn:127.0.0.1:3479?transport=udp', username: `${(Date.now() / 1000 | 0) + 999}:x`, credential: 'made-up' }], iceTransportPolicy: 'relay' });
    pc.createDataChannel('x'); await pc.setLocalDescription(await pc.createOffer());
    const got = await new Promise((r) => { const c = []; pc.onicecandidate = (e) => { if (!e.candidate) r(c); else c.push(e.candidate.type); }; setTimeout(() => r(c), 5000); });
    return got;
  });
  check(!stranger.includes('relay'), `a made-up relay password gets no relay (${JSON.stringify(stranger)})`);
} catch (e) { bad++; console.log('ERROR', e.message.slice(0, 400)); } finally { await b.close(); srv.kill(); turn.stop(); }
console.log(bad ? `${bad} FAILED` : `relay OK (${ok} checks)`);
process.exit(0);
