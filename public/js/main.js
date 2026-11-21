// Client glue: connection, lobby, HUD, calls, results.
import { Table } from './table.js';
import { Sound } from './audio.js';
import { fontsReady, faceURL } from './tileart.js';
import { createTutorial } from './tutorial.js';
import { Call } from './call.js';
import { WIND_ZH, WIND_EN, tileName, parseTiles } from '/shared/tiles.js';
import { basePoints, scoreHand, isWinningShape } from '/shared/rules.js';
import { scoreTaiwan, TW_BASE } from '/shared/taiwan.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const store = { get: (k) => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch {} } };

let ws = null, S = null, busy = false, retry = 0, skew = 0, want = null, homeError = '';
let token = store.get('mj_token') || '', myName = store.get('mj_name') || '';
let urlRoom = (new URLSearchParams(location.search).get('room') || (location.pathname.match(/^\/r\/([A-Za-z]{4})$/) || [])[1] || '').toUpperCase();
let menuOpen = false, leaving = false, moreOpen = false, resultKey = null, resultAt = 0, peek = false, orderKey = null, lastTurnKey = '', lastActionsHTML = '', lastPanelHTML = '', lastToolsHTML = '', lastSlipHTML = '';
const sound = new Sound();
const settings = { tap: store.get('mj_tap') !== '0', index: store.get('mj_index') === '1', waits: store.get('mj_waits') === '1' };

let table, tut = null, live = false;      // live: S came over the connection we have now, not one that has dropped
const call = new Call((m) => send(m), () => renderCams());
const IDLE = { no: 0, dealer: 0, roundWind: 0, dice: [1, 1, 1], brk: 0, wallOrder: Array.from({ length: 144 }, (_, i) => i + 1), phase: 'dealing', turn: 0, drawn: null, hands: [[], [], [], []], flowers: [[], [], [], []], discards: [[], [], [], []], melds: [[], [], [], []], faces: {}, options: {}, result: null, claim: null, lastDiscard: null };

// The start screen looks in on a hand already under way.
const HOME = (() => {
  const v = { ...IDLE, dealer: 1, dice: [3, 5, 2], brk: 10, hands: [[], [], [], []], flowers: [[], [], [], []], discards: [[], [], [], []], melds: [[], [], [], []], faces: {} };
  let u = 0;
  const lay = (str) => parseTiles(str).map((k) => { v.faces[++u] = k; return u; });
  const hide = (n) => Array.from({ length: n }, () => ++u);
  v.hands = [lay('2c 3c 4c 6d 7d 8d 3b 4b 5b R R Wh Wh'), hide(13), hide(10), hide(13)];
  v.melds[2] = [{ type: 'pung', uids: lay('S S S'), from: 1, concealed: false }];
  v.flowers = [lay('F3'), [], lay('X2 F1'), lay('X4')];
  v.discards = [lay('N 1b 9c W 8b'), lay('1c 9d E 2b G 7c'), lay('W 1d 4c 9b 6b'), lay('N 2d 8c 1b 5d')];
  return v;
})();

// ---------- helpers ----------
let wantDraw = '';
function options() {
  if (!(S && S.room.phase === 'playing' && S.hand && !busy)) return {};
  const o = S.hand.options, h = S.hand;
  // The next player may simply reach for the wall instead of pressing Pass.
  if (o.claim && !o.claim.win && h.claim && !h.claim.rob && (h.claim.from + 1) % 4 === S.you.seat) return { ...o, passDraw: true };
  return o;
}
function passDraw() { wantDraw = S.hand.no + ':' + S.hand.lastDiscard.uid; act({ type: 'pass' }); }
const send = (m) => { if (ws && ws.readyState === 1) ws.send(JSON.stringify(m)); };
function act(a) {
  if (busy) return false;
  if (tut && tut.active && !tut.allows(a, true)) return false;      // the lesson allows one move at a time
  busy = true; send({ t: 'act', a }); setTimeout(() => { busy = false; }, 1500); return true;
}
function toast(msg, ms = 2200) { const t = $('toast'); t.textContent = msg; t.hidden = false; clearTimeout(toast.id); toast.id = setTimeout(() => { t.hidden = true; }, ms); }
function banner(msg) { $('banner').hidden = !msg; $('banner').textContent = msg || ''; }
const seatName = (s) => (S.room.seats[s] ? S.room.seats[s].name : 'Empty');
const windOf = (s) => (S.hand ? (s - S.hand.dealer + 4) % 4 : s);
const img = (kind, cls = '') => `<img class="${cls}" src="${faceURL(kind)}" alt="${esc(tileName(kind))}" title="${esc(tileName(kind))}" draggable="false">`;

// ---------- connection ----------
const LOCAL = typeof window.__MJ_LOCAL === 'function';   // single-player build: the referee runs in this page
function connect() {
  const sock = ws = LOCAL ? window.__MJ_LOCAL() : new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`);
  // a socket we have walked away from must not speak for the table we are at now
  sock.onopen = () => { if (sock !== ws) return; retry = 0; banner(null); if (want && want.tutorial) tut.start(); else if (want) send({ t: 'join', room: want.room, create: want.create, name: myName, token }); };
  sock.onmessage = (e) => { if (sock !== ws) return; let m; try { m = JSON.parse(e.data); } catch { return; } onMessage(m); };
  sock.onclose = (e) => {
    if (sock !== ws) return;
    live = false; call.reset();
    if (e && e.code === 4000) { call.leave(); want = null; banner('This seat is open in another tab. Reload to play here.'); return; }
    if (want) banner('Reconnecting…'); setTimeout(() => { if (sock === ws) connect(); }, Math.min(5000, 500 * 2 ** retry++));
  };
}
setInterval(() => send({ t: 'ping' }), 20000);
// Free hosting tiers put a server to sleep when no web requests arrive; a table in play keeps it awake.
setInterval(() => { if (!LOCAL && S && S.room.phase !== 'lobby') fetch('/healthz').catch(() => {}); }, 4 * 60 * 1000);
function join(room, create) { want = { room, create }; homeError = ''; if (ws && ws.readyState === 1) send({ t: 'join', room, create, name: myName, token }); }

function onMessage(m) {
  if (m.t === 'joined' && m.tutorial) { want = { tutorial: true }; return; }
  if (m.t === 'ice') { call.setIce(m.ice); return; }
  if (m.t === 'rtc') { call.signal(m.from, m.d); return; }
  if (m.t === 'joined') { setTimeout(() => call.announce(), 0); token = m.token; store.set('mj_token', token); want = { room: m.room, create: false }; urlRoom = m.room; if (!LOCAL) try { history.replaceState(null, '', '/?room=' + m.room); } catch {} return; }
  if (m.t === 'error') {
    busy = false;
    if (m.soft) return;
    if (m.fatal) { call.leave(); sound.duck(false); want = null; S = null; homeError = m.msg; urlRoom = ''; try { history.replaceState(null, '', '/'); } catch {} render(); } else toast(m.msg);
    return;
  }
  if (m.t === 'hold') { if (S && S.room.phase === 'playing' && table) table.remoteHold(m.seat, m.h); return; }
  if (m.t !== 'state') return;
  S = m; busy = false; skew = m.now - Date.now(); live = true;
  if (wantDraw && m.hand) { const h = m.hand; if (m.room.phase !== 'playing' || !h.lastDiscard || wantDraw !== h.no + ':' + h.lastDiscard.uid) wantDraw = ''; else if (h.options.draw) { wantDraw = ''; act({ type: 'draw' }); } }
  render();
}

// Walk away from the current table: back to the start, or straight into a practice table with computer players.
function leaveTable(practice) {
  if (practice && !myName) myName = 'You';
  if (tut && tut.active) tut.end();
  call.leave(); sound.duck(false);
  send({ t: 'leave' }); menuOpen = leaving = false; $('modal').hidden = true; restAwake(); if (!LOCAL) try { history.replaceState(null, '', '/'); } catch {}
  want = practice ? { room: '', create: true } : null; S = null; busy = false; urlRoom = '';
  const old = ws; ws = null;
  try { old.close(); } catch {}
  connect(); render();
}

// ---------- render ----------
function render() {
  $('boot').classList.add('done');
  if (tut && tut.active && (!S || S.room.phase === 'lobby')) {       // the lesson's opening cards, over a quiet table
    $('hud').hidden = true; $('result').hidden = true; $('panel').hidden = true; lastPanelHTML = ''; resultKey = null;
    table.setState(IDLE, 0, { snap: true }); table.setStill(true); tut.render(); return;
  }
  if (!S || S.room.phase === 'lobby') {
    $('hud').hidden = true; $('result').hidden = true; resultKey = null; menuOpen = leaving = false; renderCams();
    table.myOrder = []; orderKey = null;
    table.setState(S ? IDLE : HOME, 0, { snap: true }); table.setStill(true);
    $('panel').hidden = false; $('panel').className = S ? 'lobby' : 'home';
    const html = S ? lobbyHTML() : homeHTML();
    if (html !== lastPanelHTML) { lastPanelHTML = html; $('panel').innerHTML = html; if (!S && matchMedia('(pointer: fine)').matches) { const n = $('name'); if (n && !n.value) n.focus(); } }
    return;
  }
  $('panel').hidden = true; lastPanelHTML = ''; $('hud').hidden = false; table.setStill(false);
  const { hand, you, events } = S;
  const fresh = events.some((e) => e.t === 'deal');
  const key = `${S.room.code}_${hand.no}`;
  if (orderKey !== key) { orderKey = key; table.myOrder = you.seat >= 0 ? hand.hands[you.seat].slice() : []; }
  table.setState(hand, you.seat, { fresh });
  for (const e of events) onEvent(e);
  renderHud(); renderResult(); renderCams();
  if (tut && tut.active) tut.render();
}

function onEvent(e) {
  const rel = (e.seat - Math.max(0, S.you.seat) + 4) % 4;
  if (e.t === 'call') {
    const map = { pung: ['碰', 'Pong'], chow: ['上', 'Chi'], kong: ['槓', 'Kong'], win: e.self ? ['自摸', 'Self-drawn'] : ['食糊', 'Mahjong'] };
    const [zh, en] = map[e.call];
    callout(rel, zh, en); sound.say(zh, en, e.seat);
    if (e.call === 'win') setTimeout(() => sound.play('win'), 500);
  } else if (e.t === 'flower') { callout(rel, '花', '', true); sound.play('pick'); }
  else if (e.t === 'draw') sound.play('draw');
  else if (e.t === 'end' && e.result === 'draw') callout(0, '流局', 'Drawn hand');
}
function callout(rel, zh, en, soft = false) {
  const d = document.createElement('div'); d.className = 'call' + (soft ? ' soft' : '');
  d.innerHTML = `${zh}${en ? `<small>${en}</small>` : ''}`;
  const p = rel === 0 && zh === '流局' ? { x: innerWidth / 2, y: innerHeight * 0.4 } : table.project(rel, 0, 9, rel === 0 ? 30 : 33);
  d.style.left = Math.max(70, Math.min(innerWidth - 70, p.x)) + 'px'; d.style.top = Math.max(80, p.y) + 'px';
  $('calls').appendChild(d); setTimeout(() => d.remove(), 1600);
}

// ---------- home & lobby ----------
const musicKey = () => `<button class="note-key${sound.music ? ' on' : ''}" data-do="music" aria-pressed="${sound.music}" title="Music">♪</button>`;
function homeHTML() {
  return `${musicKey()}<div class="sheet single"><div>
    <div class="brand"><span class="zh">麻雀夜</span><h1>Mahjong Night</h1></div>
    <p class="lede">Hong Kong and Taiwanese mahjong, with friends</p>
    ${homeError ? `<p class="err">${esc(homeError)}</p>` : ''}
    <input class="text" id="name" maxlength="16" autocomplete="nickname" value="${esc(myName)}" placeholder="Your name" aria-label="Your name">
    ${LOCAL ? `<div class="row"><button class="key" data-do="solo">Play</button></div>`
      : `<div class="row">${urlRoom ? `<button class="key" data-do="join-url">Join table ${esc(urlRoom)}</button><button class="key quiet" data-do="create">Open a new table</button>`
        : `<button class="key" data-do="create">Open a table</button><span class="join"><input class="text code" id="code" maxlength="4" placeholder="CODE" aria-label="Table code" autocapitalize="characters" autocomplete="off" spellcheck="false"><button class="key quiet" data-do="join-code">Join</button></span>`}</div>`}
    <div class="row links"><button class="link" data-do="learn">Learn to play</button><button class="link" data-do="rules">Rules</button></div>
  </div></div>`;
}
// A horseshoe-back armchair (圈椅) seen from above, facing the table: rosewood rail, brass tips, a silk cushion.
const CHAIR = `<svg viewBox="0 0 100 100" aria-hidden="true"><defs>
  <linearGradient id="ch-wood" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#b0623c"/><stop offset=".5" stop-color="#7a341d"/><stop offset="1" stop-color="#4a1a0d"/></linearGradient>
  <radialGradient id="ch-silk" cx=".5" cy=".4" r=".7"><stop offset="0" stop-color="#c9372b"/><stop offset="1" stop-color="#7d130e"/></radialGradient></defs>
  <rect x="43" y="72" width="14" height="18" rx="2" fill="#2e0f08"/>
  <rect x="19" y="13" width="62" height="64" rx="9" fill="url(#ch-wood)" stroke="#260c06" stroke-width="1.5"/>
  <rect class="silk" x="25.5" y="19.5" width="49" height="51" rx="6" fill="url(#ch-silk)" stroke="#c8a04a" stroke-width="1.3"/>
  <g fill="none" stroke="#e2bf6e" stroke-width="1.2" opacity=".9"><circle cx="50" cy="45" r="11.5"/><circle cx="50" cy="45" r="8.2" stroke-width=".7"/>
    <path d="M50 38.5v13M43.5 45h13M45.4 40.4l9.2 9.2M54.6 40.4l-9.2 9.2" stroke-width=".8"/><circle cx="50" cy="45" r="2.2" fill="#e2bf6e" stroke="none"/>
    <path d="M30 28h5v-4M70 28h-5v-4M30 62h5v4M70 62h-5v4" stroke-width="1" opacity=".75"/></g>
  <path d="M8.5 15.5Q15 21 15 34V58C15 83 32 93 50 93S85 83 85 58V34Q85 21 91.5 15.5" fill="none" stroke="#1d0804" stroke-width="10.5" stroke-linecap="round" opacity=".55"/>
  <path d="M8.5 15.5Q15 21 15 34V58C15 83 32 93 50 93S85 83 85 58V34Q85 21 91.5 15.5" fill="none" stroke="url(#ch-wood)" stroke-width="8" stroke-linecap="round"/>
  <path d="M10 17.5Q13.4 22 13.4 34V58C13.4 81 30 91 50 91S86.6 81 86.6 58" fill="none" stroke="#ffd0a6" stroke-width="1.3" stroke-linecap="round" opacity=".5"/>
  <path d="M41 91.5Q50 96 59 91.5" fill="none" stroke="#d9b25c" stroke-width="1.6" stroke-linecap="round"/>
  <circle cx="8.5" cy="15.5" r="3.6" fill="#d9b25c" stroke="#7a5a1c" stroke-width=".8"/><circle cx="91.5" cy="15.5" r="3.6" fill="#d9b25c" stroke="#7a5a1c" stroke-width=".8"/></svg>`;
// Money matters only show when the table plays with payment.
const PAY_OPTS = ['minFaan', 'faanCap', 'fullPay'], HK_OPTS = ['minFaan', 'faanCap', 'fullPay', 'sevenPairs'];
const tw = () => !!S && S.room.opts.variant === 'tw';
const unit = () => (tw() ? 'tai' : 'faan');
const paid = () => !S || S.room.opts.scoring !== false;
const pts = (n) => (paid() ? (n > 0 ? '+' + n : String(n)) : `${n} ${n === 1 ? 'win' : 'wins'}`);
const OPTS = [
  ['variant', 'Style', [['hk', 'Hong Kong'], ['tw', 'Taiwan · 16 tiles']]],
  ['scoring', 'Play with payment', [[false, 'Off'], [true, 'On']]],
  ['minFaan', 'Minimum to go out', [[0, 'None'], [1, '1 faan'], [2, '2 faan'], [3, '3 faan'], [4, '4 faan']]],
  ['faanCap', 'Limit', [[8, '8 faan'], [10, '10 faan'], [13, '13 faan']]],
  ['fullPay', 'A discard win is paid by', [[true, 'The discarder 全銃'], [false, 'Everyone, discarder double 半銃']]],
  ['rounds', 'Game length', [[0, 'One hand'], [1, 'East round · 4+ hands'], [2, 'East and South · 8+ hands'], [4, 'Four rounds · 16+ hands']]],
];
const MORE_OPTS = [
  ['claimSeconds', 'Time to call', [[8, '8 seconds'], [12, '12 seconds'], [20, '20 seconds'], [30, '30 seconds'], [60, '1 minute']]],
  ['turnSeconds', 'Turn clock', [[0, 'Off'], [20, '20 seconds'], [30, '30 seconds'], [60, '1 minute']]],
  ['multiWin', 'Two can win on one discard', [[false, 'Nearest takes it 截糊'], [true, 'Both win']]],
  ['sevenPairs', 'Seven pairs 七對子', [[false, 'Off'], [true, 'On']]],
  ['sortHelp', 'Sort button', [[false, 'Off'], [true, 'On']]],
  ['botSpeed', 'Computer players', [[1, 'Unhurried'], [2, 'Normal'], [3, 'Quick']]],
];
function lobbyHTML() {
  const { room, you } = S, me = you.seat, host = you.host;
  const link = `${location.origin}/?room=${room.code}`;
  // An empty chair is the invitation to sit. Whatever is still empty at the start is taken by a computer player.
  const seat = (s) => {
    const rel = me >= 0 ? (s - me + 4) % 4 : s, p = room.seats[s], mine = s === me, free = !p || p.bot;
    const tag = p && !p.bot ? [mine ? 'You' : '', p.host ? 'host' : '', p.connected ? '' : 'away'].filter(Boolean).join(' · ') : '';
    const chair = free ? `<button class="chair" data-do="sit" data-seat="${s}" title="Sit here" aria-label="Sit here">${CHAIR}</button>` : `<span class="chair">${CHAIR}</span>`;
    const label = p ? `<div class="label"><div class="who">${esc(p.name)}</div>${tag ? `<div class="tag">${tag}</div>` : ''}${host && !mine && !p.bot ? `<button class="link" data-do="kick" data-seat="${s}">Remove</button>` : ''}</div>` : '';
    return `<div class="seat s${rel}${mine ? ' me' : ''}${p ? '' : ' empty'}">${chair}${label}</div>`;
  };
  const filled = room.seats.every(Boolean);
  const shown = ([k]) => (room.opts.scoring !== false || !PAY_OPTS.includes(k)) && (room.opts.variant !== 'tw' || !HK_OPTS.includes(k));
  const opt = ([k, label, choices]) => `<label class="opt"><b>${label}</b><select data-opt="${k}" ${host ? '' : 'disabled'}>${choices.map(([v, t]) => `<option value="${v}" ${room.opts[k] === v ? 'selected' : ''}>${t}</option>`).join('')}</select></label>`;
  return `${musicKey()}<div class="sheet"><div class="col">
      ${LOCAL ? '' : `<p class="sub">Table</p><div class="row"><p class="tablecode">${room.code}</p><button class="key small" data-do="copy" data-link="${esc(link)}">Copy invite link</button></div>`}
      <div class="seats">${[0, 1, 2, 3].map(seat).join('')}</div>
      ${host && room.seats.filter(Boolean).length > 1 ? `<button class="link" data-do="shuffle">Shuffle the seats</button>` : ''}
      ${me < 0 ? '<p class="note">The table is full. You are watching.</p>' : ''}
    </div><div class="col rules">
      <h2>House rules</h2>
      ${OPTS.filter(shown).map(opt).join('')}
      <details class="more" ${moreOpen ? 'open' : ''}><summary>More</summary>${MORE_OPTS.filter(shown).map(opt).join('')}</details>
      <div class="startbar">${host ? `<button class="key" data-do="start">${filled ? 'Start' : 'Start with computer players'}</button>` : `<span class="note">Waiting for ${esc((room.seats.find((s) => s && s.host) || {}).name || 'the host')} to start.</span>`}
      <button class="key quiet" data-do="rules">Rules</button><button class="link" data-do="home">Leave</button></div>
    </div></div>`;
}
document.addEventListener('toggle', (e) => { if (e.target.matches && e.target.matches('details.more')) moreOpen = e.target.open; }, true);
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-do]');
  if (menuOpen && !(e.target.closest && e.target.closest('#tools'))) { menuOpen = leaving = false; if (S && S.room.phase !== 'lobby') renderHud(); }
  if (!b) return;
  const d = b.dataset.do, seat = +b.dataset.seat;
  const nameOk = (need = true) => { const n = $('name'); if (n) myName = n.value.trim().slice(0, 16); if (!myName && need) { toast('Your name first'); n && n.focus(); return false; } if (myName) store.set('mj_name', myName); return true; };
  if (d === 'create') { if (nameOk()) join('', true); }
  else if (d === 'solo') { nameOk(false); if (!myName) myName = 'You'; join('', true); }
  else if (d === 'home') leaveTable(false);
  else if (d === 'music') { sound.setMusic(!sound.music); b.classList.toggle('on', sound.music); b.setAttribute('aria-pressed', sound.music); lastPanelHTML = ''; }
  else if (d === 'join-url') { if (nameOk()) join(urlRoom, false); }
  else if (d === 'join-code') { const c = ($('code').value || '').trim().toUpperCase(); if (!/^[A-Z]{4}$/.test(c)) return toast('Table codes are four letters'); if (nameOk()) join(c, false); }
  else if (d === 'sit') send({ t: 'sit', seat });
  else if (d === 'kick') send({ t: 'kick', seat });
  else if (d === 'takeover') send({ t: 'takeover', seat });
  else if (d === 'start') { S.room.seats.forEach((p, i) => { if (!p) send({ t: 'bot', seat: i, on: true }); }); send({ t: 'start' }); }
  else if (d === 'shuffle') send({ t: 'shuffle' });
  else if (d === 'copy') { const l = b.dataset.link; (navigator.clipboard ? navigator.clipboard.writeText(l) : Promise.reject()).then(() => toast('Invite link copied'), () => prompt('Copy this link', l)); }
  else if (d === 'rules') showRules(b.dataset.style || undefined);
  else if (d === 'close') $('modal').hidden = true;
  else if (d === 'learn') { nameOk(false); tut.start(); render(); }
  else if (d === 'ready') send({ t: 'ready' });
  else if (d === 'force') send({ t: 'ready', force: true });
  else if (d === 'finish') send({ t: 'finish' });
  else if (d === 'again') send({ t: 'start' });
  else if (d === 'tolobby') send({ t: 'lobby' });
  else if (d === 'peek') { peek = !peek; renderResult(); }
  else if (d === 'claim') act({ type: 'claim', claim: b.dataset.claim, kinds: b.dataset.kinds ? b.dataset.kinds.split(',').map(Number) : undefined });
  else if (d === 'pass') act({ type: 'pass' });
  else if (d === 'win') act({ type: 'win' });
  else if (d === 'kong') act({ type: 'kong', kind: +b.dataset.kind });
  else if (d === 'tool') tool(b.dataset.tool);
  else if (d === 'mic') call.toggleMic();
  else if (d === 'cam') call.toggleCam();
  else if (d === 'menu') { menuOpen = !menuOpen; leaving = false; renderHud(); }
});
document.addEventListener('change', (e) => { const k = e.target.dataset && e.target.dataset.opt; if (!k) return; let v = e.target.value; v = v === 'true' ? true : v === 'false' ? false : isNaN(+v) ? v : +v; send({ t: 'opts', opts: { [k]: v } }); });
document.addEventListener('keydown', (e) => {
  if (e.target.tagName === 'INPUT') { if (e.key === 'Enter') { const b = document.querySelector(e.target.id === 'code' ? '[data-do=join-code]' : '#panel .key'); b && b.click(); } return; }
  if (e.target.tagName === 'SELECT') return;
  if (e.key === 'Escape') { $('modal').hidden = true; if (menuOpen) { menuOpen = leaving = false; if (S && S.room.phase !== 'lobby') renderHud(); } return; }
  if (!S || S.room.phase !== 'playing') return;
  const o = options();
  if ((e.key === 'p' || e.key === 'P') && o.claim) { act({ type: 'pass' }); return; }
  if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); if (o.draw) act({ type: 'draw' }); else if (o.passDraw && e.key === ' ') passDraw(); else if (e.key === 'Enter') table.throwSelected(); }
  else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { const ord = table.myOrder; if (!ord.length || table.dealing()) return; let i = ord.indexOf(table.selected); i = i < 0 ? (e.key === 'ArrowLeft' ? ord.length - 1 : 0) : (i + (e.key === 'ArrowLeft' ? -1 : 1) + ord.length) % ord.length; table.selected = ord[i]; table.layout(); }
});

// ---------- HUD ----------
function tool(t) {
  if (t === 'sound') { sound.set(!sound.on); renderHud(); }
  else if (t === 'voice') { sound.setVoice(!sound.voice); renderHud(); }
  else if (t === 'music') { sound.setMusic(!sound.music); renderHud(); }
  else if (t === 'call') { menuOpen = false; (call.on || call.joining ? Promise.resolve(call.leave()) : call.join()).then(() => { sound.duck(call.on); if (S && S.room.phase !== 'lobby') renderHud(); }); }
  else if (t === 'leave') { if (leaving) leaveTable(false); else { leaving = true; renderHud(); } }
  else if (t === 'sort') { const f = S.hand.faces; table.setOrder(table.myOrder.slice().sort((a, b) => f[a] - f[b])); saveOrder(); }
  else if (t === 'auto') send({ t: 'auto', on: !S.room.seats[S.you.seat].auto });
  else if (/^auto\d$/.test(t)) send({ t: 'bot', seat: +t[4], on: !S.room.seats[+t[4]].auto });
  else if (t === 'rules') { menuOpen = false; renderHud(); showRules(); }
  else if (t === 'sheet') { menuOpen = false; renderHud(); showSheet(); }
  else if (t === 'waits') { settings.waits = !settings.waits; store.set('mj_waits', settings.waits ? '1' : '0'); renderHud(); }
  else if (t === 'tap') { settings.tap = !settings.tap; store.set('mj_tap', settings.tap ? '1' : '0'); renderHud(); }
  else if (t === 'index') { settings.index = !settings.index; store.set('mj_index', settings.index ? '1' : '0'); table.setHintFaces(settings.index); renderHud(); }
  else if (t === 'full') { if (document.fullscreenElement) document.exitFullscreen(); else document.documentElement.requestFullscreen?.().catch(() => {}); }
}
function saveOrder() { send({ t: 'order', order: table.myOrder }); }

function renderHud() {
  const { room, hand, you } = S, me = you.seat, o = options();
  const g = room.game;
  $('info').innerHTML = `<span class="zh">${WIND_ZH[hand.roundWind]}</span><span><b>${WIND_EN[hand.roundWind]} round</b><br>${hand.phase === 'dealing' ? '&nbsp;' : hand.wallLeft + ' tiles left'}</span>`;
  const seatMe = me >= 0 ? room.seats[me] : null, learning = !!(tut && tut.active);
  const items = [
    room.opts.sortHelp && me >= 0 ? ['sort', 'Sort my tiles', null] : null,
    ['music', 'Music', sound.music], ['sound', 'Sound', sound.on], ['voice', 'Spoken calls', sound.voice],
    ['tap', 'Tap twice to throw', settings.tap], me >= 0 ? ['waits', 'Show winning tiles', settings.waits] : null, ['index', 'Numbers on tiles', settings.index],
    me >= 0 && !learning && !LOCAL && Call.supported ? ['call', 'Video call', call.on] : null,
    me >= 0 && !learning ? ['auto', 'Computer plays for me', seatMe.auto] : null,
    ...(you.host && !learning ? room.seats.map((p, i) => (i !== me && !p.bot ? ['auto' + i, `Computer plays for ${esc(p.name)}`, p.auto] : null)) : []),
    ['sheet', 'Score sheet', null], ['rules', 'Rules', null], document.fullscreenEnabled ? ['full', 'Full screen', null] : null, ['leave', leaving ? 'Leave? Tap again' : 'Leave', null],
  ].filter(Boolean);
  const toolsHTML = `<button class="tool" data-do="menu" aria-expanded="${menuOpen}">Menu</button>${menuOpen ? `<div class="menu">${items.map(([t, label, on]) => `<button data-do="tool" data-tool="${t}"><span>${label}</span>${on === null ? '' : `<i class="${on ? 'on' : ''}">${on ? 'On' : 'Off'}</i>`}</button>`).join('')}</div>` : ''}`;
  if (toolsHTML !== lastToolsHTML) { lastToolsHTML = toolsHTML; $('tools').innerHTML = toolsHTML; }      // a button rewritten mid-press loses its click
  // name plates
  const base = Math.max(0, me);
  $('plates').innerHTML = [0, 1, 2, 3].map((s) => {
    const p = room.seats[s], rel = (s - base + 4) % 4, w = windOf(s);
    const turn = room.phase === 'playing' && hand.phase !== 'dealing' && hand.phase !== 'end' && hand.turn === s && hand.phase !== 'claim';
    const st = !p.connected ? 'away' : p.auto ? 'autoplay' : room.phase === 'handEnd' && p.ready && !p.bot ? 'ready' : '';
    return `<div class="plate r${rel}${rel === 0 && me >= 0 ? ' me' : ''}${turn ? ' turn' : ''}${w === 0 ? ' dealer' : ''}${p.connected ? '' : ' off'}" data-rel="${rel}"><span class="wind">${WIND_ZH[w]}</span><span><div class="nm">${esc(p.name)}${st ? ` <span class="st">${st}</span>` : ''}</div><div class="sc">${pts(p.score)}</div></span></div>`;
  }).join('');
  // prompt + action buttons
  let prompt = '', mine = false, html = '';
  if (me < 0) {
    const open = room.seats.map((p, i) => ({ p, i })).filter(({ p }) => p.bot || !p.connected);
    prompt = 'Watching';
    html = open.map(({ p, i }) => `<button class="key" data-do="takeover" data-seat="${i}">Sit in for ${esc(p.name)}</button>`).join('');
  } else if (room.phase === 'playing') {
    if (o.claim) {
      mine = true; const c = o.claim, k = hand.faces[hand.claim.uid];
      if (c.win) html += stamp('win wide', hand.claim.rob ? '搶槓' : '食糊', paid() ? `Win<br>${c.win.faan} ${unit()}` : 'Win', 'data-do="claim" data-claim="win"');
      if (c.kong) html += stamp('', '槓', 'Kong', 'data-do="claim" data-claim="kong"');
      if (c.pung) html += stamp('', '碰', 'Pong', 'data-do="claim" data-claim="pung"');
      for (const ch of c.chows || []) {
        const three = [...ch, k].sort((a, b) => a - b);
        html += `<button class="stamp wide" data-do="claim" data-claim="chow" data-kinds="${ch.join(',')}"><span><span class="zh">上</span><span style="display:block">Chi</span></span><span class="tiles">${three.map((x) => img(x, x === k ? 'claimed' : '')).join('')}</span></button>`;
      }
      html += stamp('pass', '過', 'Pass', 'data-do="pass" title="Pass (P)"');
    } else if (o.draw) { mine = true; prompt = 'Your turn'; }
    else if (o.discard) {
      mine = true; prompt = 'Your turn';
      if (o.win) html += stamp('win wide', '自摸', paid() ? `Win<br>${o.win.faan} ${unit()}` : 'Win', 'data-do="win"');
      for (const kg of o.kongs || []) html += `<button class="stamp wide" data-do="kong" data-kind="${kg.kind}"><span><span class="zh">槓</span><span style="display:block">Kong</span></span><span class="tiles">${img(kg.kind)}</span></button>`;
    }
    if (html && S.deadline) html += `<div class="clock"><i id="clock"></i></div>`;
  }
  $('prompt').textContent = prompt; $('prompt').classList.toggle('mine', mine);
  renderWaits();
  if (html !== lastActionsHTML) { lastActionsHTML = html; $('actions').innerHTML = html; }
  const tk = `${hand.no}:${hand.turn}:${hand.phase}:${!!o.draw}:${!!o.claim}`;
  if (tk !== lastTurnKey) { lastTurnKey = tk; if (o.draw || o.claim) { sound.play('turn'); try { if (navigator.vibrate && navigator.userActivation && navigator.userActivation.hasBeenActive) navigator.vibrate(25); } catch {} } }
  document.title = (mine && document.hidden ? '● Your move · ' : '') + 'Mahjong Night 麻雀夜';
}
// Optional helper for rusty players: which tiles would complete the hand right now.
let waitsKey = '';
function renderWaits() {
  const el = $('waits'), { room, hand, you } = S, me = you.seat;
  if (!settings.waits || me < 0 || room.phase !== 'playing' || hand.phase === 'dealing' || hand.hands[me].length % 3 !== 1) { el.hidden = true; waitsKey = ''; return; }
  const f = hand.faces, mine = hand.hands[me].map((u) => f[u]);
  const key = hand.no + ':' + mine.slice().sort((a, b) => a - b).join(',') + ':' + hand.melds[me].length + ':' + hand.flowers[me].length + ':' + Object.keys(f).length;
  if (key === waitsKey) return; waitsKey = key;
  const melds = hand.melds[me].map((m) => ({ type: m.type, kind: Math.min(...m.uids.map((u) => f[u])), concealed: m.concealed }));
  const seen = new Array(34).fill(0); for (const u in f) if (f[u] < 34) seen[f[u]]++;
  const base = { melds, flowers: hand.flowers[me].map((u) => f[u]), seatWind: windOf(me), roundWind: hand.roundWind };
  const out = [];
  for (let k = 0; k < 34; k++) {
    const conc = [...mine, k];
    if (!isWinningShape(conc, melds.length, room.opts)) continue;
    const score = (selfDrawn) => (tw() ? scoreTaiwan({ ...base, concealed: conc, winKind: k, selfDrawn }) : scoreHand({ ...base, concealed: conc, winKind: k, selfDrawn }, room.opts));
    const d = score(false), sd = score(true), min = tw() ? 0 : room.opts.minFaan;
    out.push({ k, left: 4 - seen[k], any: !paid() || d.faan >= min, self: !paid() || sd.faan >= min, faan: d.faan, sfaan: sd.faan });
  }
  if (!out.length) { el.hidden = true; return; }
  el.hidden = false;
  el.innerHTML = `<b>You win on</b>${out.map((w) => `<span class="${w.any ? '' : 'thin'}" title="${!paid() ? 'Completes your hand' : w.any ? `${w.faan} ${unit()} off a discard, ${w.sfaan} self-drawn` : w.self ? `Only self-drawn (${w.sfaan} faan) — a discard is short of the minimum` : 'Completes the hand, but short of the minimum faan'}">${img(w.k)}<i>${w.left} left${w.any ? '' : w.self ? ' · self-draw only' : ' · too few faan'}</i></span>`).join('')}`;
}
const stamp = (cls, zh, en, attrs) => `<button class="stamp ${cls}" ${attrs}><span class="zh">${zh}</span><span>${en}</span></button>`;

function frame() {
  if (tut && tut.active) tut.render();
  if (!S || $('hud').hidden) return;
  for (const el of $('plates').children) {
    const rel = +el.dataset.rel; if (el.classList.contains('me')) continue;
    const small = innerWidth < 900 || innerHeight < 520;
    const p = rel === 2 ? table.project(2, small ? 0 : 28, small ? 9 : 5, small ? 52 : 45) : table.project(rel, rel === 1 ? 25 : -25, 6, 50);
    const hw = el.offsetWidth / 2 + 6;
    el.style.left = Math.max(hw, Math.min(innerWidth - hw - (rel === 1 && p.y < 60 ? 80 : 0), p.x)) + 'px'; el.style.top = Math.max(small ? 22 : 30, p.y) + 'px';
  }
  for (const el of $('cams').children) {       // each picture sits by its owner's name
    const plate = $('plates').querySelector(`[data-rel="${el.dataset.rel}"]`); if (!plate) continue;
    const r = plate.getBoundingClientRect(), w = el.offsetWidth, h = el.offsetHeight;
    const x = el.dataset.rel === '0' ? r.left : Math.max(6, Math.min(innerWidth - w - 6, r.left + r.width / 2 - w / 2));
    const y = el.dataset.rel === '0' ? r.top - h - 8 : Math.min(innerHeight - h - 6, r.bottom + 6);      // yours sits above your name
    el.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
  }
  const a = table.project(0, 0, 8.5, 36.5), ah = $('actions').offsetHeight;
  const top = Math.min(a.y, innerHeight - 150);
  $('actions').style.top = top + 'px';
  $('prompt').style.top = top - (ah ? ah + 22 : 0) + 'px';
  const c = $('clock');
  if (c && S.deadline) { const total = (S.hand.phase === 'claim' ? S.room.opts.claimSeconds : S.room.opts.turnSeconds) * 1000; c.style.transform = `scaleX(${Math.max(0, Math.min(1, (S.deadline - (Date.now() + skew)) / total))})`; }
}

// ---------- the video call: a small picture beside each name ----------
function renderCams() {
  const box = $('cams'); if (!box) return;
  const seated = S && S.you.seat >= 0, seats = seated ? S.room.seats : [];
  const mine = seated ? S.you.id : null;
  if (call.on && S && !seated) { call.leave(); sound.duck(false); }      // no longer at the table: no longer in its call
  // only once the table knows we are in the call: notes sent before that are not passed on, and would be lost
  if (live && seated && seats[S.you.seat] && seats[S.you.seat].call) call.sync(mine, seats.filter((p) => p && p.call && p.id && p.id !== mine).map((p) => p.id));
  const want = new Map();           // id -> seat index, for everyone in the call (ourselves included)
  if (seated && call.on) seats.forEach((p, i) => { if (p && p.id && (p.id === mine || p.call)) want.set(p.id, i); });
  for (const el of [...box.children]) if (!want.has(el.dataset.id)) el.remove();
  box.hidden = !S || S.room.phase === 'lobby';      // out of sight in the lobby, but the voices carry on
  document.body.classList.toggle('incall', want.size > 0);
  for (const [id, s] of want) {
    const me = id === mine, p = seats[s], state = me ? { cam: call.cam, mic: call.mic } : p.call;
    let el = [...box.children].find((x) => x.dataset.id === id);
    if (!el) {
      el = document.createElement('div'); el.className = 'cam' + (me ? ' me' : ''); el.dataset.id = id;
      el.innerHTML = `<video autoplay playsinline ${me ? 'muted' : ''}></video><span class="zh"></span><i></i><b class="link-state"></b>${me ? '<div class="ctl"><button data-do="mic" title="Microphone">Mic</button><button data-do="cam" title="Camera">Cam</button></div>' : ''}`;
      box.appendChild(el);
    }
    const v = el.firstChild, stream = me ? call.local : call.streamOf(id);
    if (v.srcObject !== stream) { v.srcObject = stream || null; if (me) v.muted = true; }
    if (stream && v.paused) v.play().catch(() => {});
    el.dataset.rel = (s - S.you.seat + 4) % 4;
    el.classList.toggle('novid', !state.cam); el.classList.toggle('nomic', !state.mic); el.classList.toggle('wait', !me && !call.linked(id)); el.classList.toggle('stuck', !me && !call.linked(id) && call.stuck(id));
    el.children[1].textContent = [...(p.name || '?')][0];
    if (me) { el.querySelector('[data-do=mic]').classList.toggle('off', !call.mic); el.querySelector('[data-do=cam]').classList.toggle('off', !call.cam); }
  }
}

// ---------- result slip ----------
function renderResult() {
  const el = $('result');
  if (!S || !S.hand || !S.hand.result || (S.room.phase !== 'handEnd' && S.room.phase !== 'gameEnd')) { el.hidden = true; resultKey = null; lastSlipHTML = ''; return; }
  const { room, hand, you } = S, r = hand.result;
  const key = room.code + ':' + hand.no;
  if (resultKey !== key) { resultKey = key; peek = false; resultAt = Date.now() + (r.type === 'win' ? 3200 : 2000); }
  if (Date.now() < resultAt) { el.hidden = true; clearTimeout(renderResult.id); renderResult.id = setTimeout(renderResult, resultAt - Date.now() + 30); return; }
  const f = hand.faces;
  let body = '';
  if (r.type === 'win') {
    for (const w of r.winners) {
      const s = w.seat, selfUid = r.selfDrawn ? r.uid : null;
      const conc = hand.hands[s].filter((u) => u !== selfUid).map((u) => f[u]).sort((a, b) => a - b);
      const melds = hand.melds[s].map((m) => `<span class="grp">${m.uids.map((u) => img(f[u])).join('')}</span>`).join('');
      const fl = hand.flowers[s].length ? `<span class="grp fl">${hand.flowers[s].map((u) => img(f[u])).join('')}</span>` : '';
      const liable = w.liable >= 0 ? ` ${esc(seatName(w.liable))} fed the last set and pays for all.` : '';
      body += `<h2><span class="zh">${r.selfDrawn ? '自摸' : '食糊'}</span>${s === you.seat ? 'You win' : esc(seatName(s)) + ' wins'}</h2>
        <p class="how">${r.selfDrawn ? 'Self-drawn.' : `Off ${esc(seatName(r.from))}'s ${hand.faces[r.uid] !== undefined ? esc(tileName(f[r.uid])) : 'tile'}.`}${liable}</p>
        <div class="handrow">${melds}<span class="grp">${conc.map((k) => img(k)).join('')}</span>${r.uid ? `<span class="grp win">${img(f[r.uid])}</span>` : ''}${fl}</div>`;
      body += paid() ? `<div class="cols"><table class="faan">${w.items.map((it) => `<tr><td>${it.zh}</td><td>${esc(it.en)}</td><td>${paid() ? it.faan : ''}</td></tr>`).join('')}
        ${paid() ? `<tr class="total"><td colspan="2">${w.raw > w.faan ? `Limit hand (${w.raw} counted)` : 'Total'}</td><td>${tw() ? `${w.faan} tai${w.dealerPlus ? ` · dealer +${w.dealerPlus}` : ''} · ${TW_BASE} + ${w.faan} pts` : `${w.faan} faan · ${basePoints(w.faan)} pts`}</td></tr>` : ''}</table>${payTable()}</div>` : payTable();
    }
  } else body = `<h2><span class="zh">流局</span>Drawn hand</h2><p class="how">No winner. The dealer stays.</p>${payTable()}`;
  let foot;
  if (room.phase === 'gameEnd') {
    const rank = room.seats.map((p, i) => ({ ...p, i })).sort((a, b) => b.score - a.score);
    body += `<h2 style="margin-top:20px">${paid() ? 'Final scores' : 'Hands won'}</h2><ol class="rank">${rank.map((p) => `<li>${esc(p.name)}<span>${pts(p.score)}</span></li>`).join('')}</ol>`;
    foot = you.host ? `<button class="key" data-do="again">Start again from zero</button><button class="key quiet" data-do="tolobby">Back to the lobby</button>` : `<span class="wait">Waiting for the host.</span>`;
  } else {
    const nx = room.game.next, meSeat = you.seat >= 0 ? room.seats[you.seat] : null;
    const waiting = room.seats.filter((p) => !p.bot && p.connected && !p.auto && !p.ready).map((p) => p.name);
    foot = `${meSeat && !meSeat.ready ? `<button class="key" data-do="ready">Next hand</button>` : ''}${you.host && waiting.length && meSeat && meSeat.ready ? `<button class="key quiet" data-do="force">Deal now</button>` : ''}
      ${you.host ? `<button class="key quiet" data-do="finish">Finish for tonight</button>` : ''}
      <span class="wait">${meSeat && meSeat.ready && waiting.length ? `Waiting for ${esc(waiting.join(', '))}.` : `Next: ${WIND_EN[nx.roundWind]} round, ${esc(seatName(nx.dealer))} deals.`}</span>`;
  }
  if (tut && tut.active) foot = '';
  el.className = peek ? 'peek' : ''; el.hidden = false;
  const slipHTML = `<div class="slip"><div class="peekbar"><button class="key small" data-do="peek">Back to the score</button></div>${body}<div class="foot">${foot}<button class="key quiet" data-do="peek">See the table</button></div></div>`;
  if (slipHTML !== lastSlipHTML) { lastSlipHTML = slipHTML; el.innerHTML = slipHTML; }
}
function payTable() {
  const { room, hand } = S, d = hand.result.deltas;
  return `<table class="pay">${[0, 1, 2, 3].map((s) => `<tr><td><span class="zh">${WIND_ZH[windOf(s)]}</span>${esc(seatName(s))}</td><td class="tot">${room.seats[s].score}</td><td class="${d[s] > 0 ? 'pos' : d[s] < 0 ? 'neg' : ''}">${paid() ? (d[s] > 0 ? '+' : '') + d[s] : d[s] > 0 ? 'won' : ''}</td></tr>`).join('')}</table>`;
}

// ---------- score sheet ----------
// the sheets scroll; their close button stays in the corner
const CLOSE = '<div class="slipbar"><button class="x" data-do="close" aria-label="Close" title="Close">×</button></div>';
function showSheet() {
  const { room } = S, hist = room.game ? room.game.history : [];
  const sign = (n) => (n > 0 ? '+' + n : String(n));
  const rows = hist.map((h) => {
    const what = h.type === 'draw' ? 'Drawn hand' : h.winners.map((w) => `${esc(seatName(w.seat))}${paid() ? ` ${w.faan} ${unit()}` : ' won'}`).join(', ') + (h.from >= 0 ? `, off ${esc(seatName(h.from))}` : ', self-drawn');
    return `<tr><td>${h.no}</td><td><span class="zh">${WIND_ZH[h.roundWind]}</span> ${esc(seatName(h.dealer))} dealt</td><td>${what}</td>${h.deltas.map((d) => `<td class="${d > 0 ? 'pos' : d < 0 ? 'neg' : ''}">${d ? (paid() ? sign(d) : '✓') : '·'}</td>`).join('')}</tr>`;
  }).join('');
  $('modal').innerHTML = `<div class="slip">${CLOSE}<h2><span class="zh">番</span>Score sheet</h2>
    <div style="overflow-x:auto"><table class="sheet"><tr><th>#</th><th>Deal</th><th>Result</th>${room.seats.map((p) => `<th>${esc(p.name)}</th>`).join('')}</tr>
    ${rows || '<tr><td colspan="7">No hands finished yet.</td></tr>'}
    <tr class="total"><td colspan="3">Total</td>${room.seats.map((p) => `<td>${paid() ? sign(p.score) : p.score}</td>`).join('')}</tr></table></div>
    </div>`;
  $('modal').hidden = false;
}

// ---------- rules sheet ----------
const HK_ROWS = [['平糊', 'All chi', 1], ['對對糊', 'All pongs', 3], ['混一色', 'One suit with honours', 3], ['清一色', 'One suit only', 7], ['小三元', 'Small three dragons', 5], ['大三元', 'Great three dragons', 8], ['小四喜', 'Small four winds', 6], ['大四喜', 'Great four winds', 13], ['字一色', 'All honours', 10], ['清么九', 'All terminals', 10], ['混么九', 'Terminals and honours, all pongs', '+1'], ['坎坎糊', 'Four concealed pongs', 8], ['十三么', 'Thirteen orphans', 13], ['九子連環', 'Nine gates', 10], ['十八羅漢', 'Four kongs', 13],
    ['紅中 發財 白板', 'Pong of dragons', 1], ['門風 圈風', 'Pong of your seat wind, or the round wind', 1], ['門前清', 'Concealed hand', 1], ['自摸', 'Self-drawn', 1], ['無花', 'No flowers', 1], ['正花', 'Your own flower or season', 1], ['一台花', 'All four flowers, or all four seasons', 2], ['花糊', 'Seven flowers, or all eight', '3 / 8'], ['搶槓', 'Robbing a kong', 1], ['槓上開花', 'Winning on a kong replacement', 1], ['槓上槓', 'On a second kong replacement', 8], ['花上自摸', 'Winning on a flower replacement', 1], ['海底撈月 河底撈魚', 'Winning on the last tile, or the last discard', 1], ['天糊 地糊', 'Winning on the deal, or on the dealer\'s first discard', 13]];
const TW_ROWS = [['門清', 'Concealed hand', 1], ['自摸', 'Self-drawn', 1], ['門清自摸', 'Concealed and self-drawn', 3], ['全求人', 'All five sets claimed, won on a discard', 2], ['半求人', 'All five sets claimed, self-drawn', 1], ['獨聽', 'Only one tile could win', 1], ['平胡', 'All chi, no honours or flowers, off a discard', 2],
  ['紅中 發財 白板', 'Pong of dragons', 1], ['門風 圈風', 'Pong of your seat wind, or the round wind', 1], ['正花', 'Your own flower or season', 1], ['花槓', 'All four flowers, or all four seasons', 2], ['三暗刻 四暗刻 五暗刻', 'Three, four or five concealed pongs', '2 / 5 / 8'], ['碰碰胡', 'All pongs', 4], ['混一色', 'One suit with honours', 4], ['清一色', 'One suit only', 8],
  ['小三元 大三元', 'Small or great three dragons', '4 / 8'], ['小四喜 大四喜', 'Small or great four winds', '8 / 16'], ['字一色', 'All honours', 16], ['搶槓', 'Robbing a kong', 1], ['槓上開花', 'Winning on a replacement tile', 1], ['海底撈月 河底撈魚', 'Winning on the last tile, or the last discard', 1],
  ['八仙過海 七搶一', 'All eight flowers, or seven and the eighth taken', 8], ['天胡 人胡', 'Winning on the deal, or on the dealer\'s first discard', '16 / 8']];
const TW_RULES = () => `<h3>Taiwanese sixteen tiles</h3><ul>
    <li>A winning hand is <b>five</b> sets and a pair, so you hold sixteen tiles. A set is a <b>pong</b> (碰): three the same; a <b>kong</b> (槓): four the same; or a <b>chi</b> (上): a run of three in one suit.</li>
    <li>Pong and kong may be called from anyone, chi only from the player on your left. A win beats pong and kong, which beat chi.</li>
    <li>Any complete hand may go out: there is no minimum.</li>
    <li>The last sixteen tiles of the wall are never drawn. If play reaches them, the hand is drawn.</li>
    <li>Play runs counter-clockwise. The dealer stays after winning or a drawn hand; otherwise the deal passes to the right. A <b>round</b> ends when all four players have dealt and lost the deal.</li></ul>
    <h3>Tai</h3>
    <p><b>Tai</b> (台) measure how good a hand is. Each pattern in the table below adds its tai. A win is paid a base of ${TW_BASE} points (底) plus 1 point for every tai.</p><ul>
    <li>Off a discard, only the discarder pays. Self-drawn, all three pay.</li>
    <li>The dealer's seat is worth 1 tai, and 2 more for each hand the deal has been held (連莊). It counts when the dealer wins, and when the dealer pays.</li>
    <li>With payment off there are no tai: any complete hand wins.</li></ul>
    <table class="faan">${TW_ROWS.map(([zh, en, n]) => `<tr><td>${zh}</td><td>${en}</td><td>${n}</td></tr>`).join('')}</table>`;

// Both styles are always a tap apart; the sheet opens on the one this table is playing.
function showRules(style = tw() ? 'tw' : 'hk') {
  const top = $('modal').hidden ? 0 : ($('modal').querySelector('.slip') || {}).scrollTop || 0;
  const tab = (v, label) => `<button class="${style === v ? 'on' : ''}" data-do="rules" data-style="${v}" aria-pressed="${style === v}">${label}</button>`;
  $('modal').innerHTML = `<div class="slip">${CLOSE}<h2><span class="zh">牌章</span>Rules</h2>
    <div class="styles" role="group" aria-label="Style">${tab('hk', 'Hong Kong · 13 tiles')}${tab('tw', 'Taiwan · 16 tiles')}</div>
    <h3>At the table</h3><ul>
    <li><b>Arrange</b>: drag your tiles left and right.</li>
    <li><b>Draw</b>: tap the glowing tile on the wall, or press Space.</li>
    <li><b>Throw</b>: drag a tile onto the table, flick it up, or tap it twice.</li>
    <li><b>Call</b>: press the red button, or drag the thrown tile into your hand.</li>
    <li><b>Pass</b>: press 過. If you are next, just draw.</li>
    <li><b>Look closer</b>: hover a tile; scroll or pinch to lean in.</li>
    <li><b>Keys</b>: Space draws, arrows choose a tile, Enter throws it, P passes.</li></ul>
    ${style === 'tw' ? TW_RULES() : `    <h3>Hong Kong old style</h3><ul>
    <li>A winning hand is four sets and a pair. A set is a <b>pong</b> (碰): three the same; a <b>kong</b> (槓): four the same; or a <b>chi</b> (上): a run of three in one suit.</li>
    <li>Pong and kong may be called from anyone, chi only from the player on your left. A win beats pong and kong, which beat chi.</li>
    <li>Play runs counter-clockwise. The dealer stays after winning or a drawn hand; otherwise the deal passes to the right.</li>
    <li>A <b>round</b> ends when all four players have dealt and lost the deal: at least four hands, usually five to seven. The rounds are East, South, West, North, and a pong of the round's wind is worth a faan.</li></ul>
    <h3>Faan</h3>
    <p><b>Faan</b> (番) measure how good a hand is. Each pattern in the table below adds its faan, and the total decides two things: whether the hand may go out at all (it needs the table's minimum, usually 3), and what it is paid.</p><ul>
    <li>Each faan roughly doubles the payment. From 0 to 10 faan: 1, 2, 4, 8, 16, 24, 32, 48, 64, 96, 128.</li>
    <li>Self-drawn, all three pay double. Off a discard, the discarder pays for all (全銃), or pays double while the others pay single (半銃).</li>
    <li>Feed the third dragon pong or the fourth wind pong and you pay for all if that hand is then self-drawn (包自摸).</li>
    <li>With payment off there are no faan: any complete hand wins.</li></ul>
    <table class="faan">${HK_ROWS.map(([zh, en, n]) => `<tr><td>${zh}</td><td>${en}</td><td>${n}</td></tr>`).join('')}</table>
`}
    </div>`;
  $('modal').hidden = false;
}

document.addEventListener('visibilitychange', () => { if (!document.hidden) { document.title = 'Mahjong Night 麻雀夜'; keepAwake(); } });
// keep phones and laptops from dimming mid-hand, where the browser allows it
let wake = null;
function keepAwake() { try { if (navigator.wakeLock && !wake && S && S.room.phase !== 'lobby') navigator.wakeLock.request('screen').then((w) => { wake = w; w.addEventListener('release', () => { wake = null; }); }).catch(() => {}); } catch {} }
window.addEventListener('pointerdown', keepAwake);
function restAwake() { if (wake) { wake.release().catch(() => {}); wake = null; } }

// ---------- boot ----------
(async function boot() {
  await fontsReady();
  try { table = makeTable(); } catch (e) {
    console.error(e);
    $('boot').innerHTML = 'This device could not start 3D graphics (WebGL).<br>Try another browser, or turn on hardware acceleration in its settings.';
    return;
  }
  table.setHintFaces(settings.index);
  window.__mj = { table, sound, call, get S() { return S; }, get can() { return options(); }, act, send, get sock() { return ws; }, at: (uid) => { const v = table.tiles[uid].mesh.position.clone().project(table.camera); return [(v.x * 0.5 + 0.5) * innerWidth, (-v.y * 0.5 + 0.5) * innerHeight]; } };
  tut = createTutorial({
    state: () => S, table, send, toast,
    sort: () => { const f = S.hand.faces; table.setOrder(table.myOrder.slice().sort((a, b) => f[a] - f[b])); saveOrder(); tut.onReorder(); },
    join: (variant) => { want = { tutorial: true }; S = null; send({ t: 'join', tutorial: true, variant, name: myName || 'You', token }); },
    leave: leaveTable,
  });
  render();
  connect();
  if (urlRoom && myName && !LOCAL) join(urlRoom, false);
  if (innerHeight > innerWidth * 1.15 && matchMedia('(pointer: coarse)').matches) setTimeout(() => toast('Turn your phone sideways for a bigger table', 4000), 1500);
})();

function makeTable() {
  return new Table($('gl'), {
    options, toast, frame,
    sound: (n) => sound.play(n),
    tapDiscard: () => settings.tap,
    draw: () => act({ type: 'draw' }),
    passDraw,
    discard: (uid) => act({ type: 'discard', uid }),
    reordered: () => { saveOrder(); if (tut) tut.onReorder(); },
    mayThrow: (uid) => !tut || !tut.active || tut.allows({ type: 'discard', uid }, false),
    hold: (h) => send({ t: 'hold', h }),
    peek: (kind, x, y) => {       // hover a face-up tile across the table for a closer look
      const el = $('peek'); if (kind < 0) { el.hidden = true; return; }
      if (el.dataset.kind !== String(kind)) { el.dataset.kind = kind; el.innerHTML = `${img(kind)}<span>${esc(tileName(kind))}</span>`; }
      el.hidden = false; el.style.left = Math.min(innerWidth - 110, x + 18) + 'px'; el.style.top = Math.max(8, y - 150) + 'px';
    },
    grab: () => {
      const c = options().claim; if (!c) return;
      if (c.win) return act({ type: 'claim', claim: 'win' });
      const n = (c.pung ? 1 : 0) + (c.kong ? 1 : 0) + (c.chows ? c.chows.length : 0);
      if (n === 1) return act(c.pung ? { type: 'claim', claim: 'pung' } : { type: 'claim', claim: 'chow', kinds: c.chows[0] });
      toast('Choose your call');
    },
  });
}

