// Seats, spectators, dropping out and sitting in — over real WebSockets.
import { spawn } from 'node:child_process';
import WebSocket from 'ws';

const PORT = 4000 + ((Math.random() * 90) | 0);
const srv = spawn('node', ['server/index.js'], { env: { ...process.env, PORT, MJ_FAST: '300' }, stdio: ['ignore', 'pipe', 'inherit'] });
await new Promise((r) => srv.stdout.once('data', r));
let fails = 0, n = 0;
const ok = (name, c, extra = '') => { n++; if (!c) { fails++; console.log('FAIL ' + name + ' ' + extra); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function client(name, room, token) {
  const c = { name, state: null, errors: [], token: null, room: null };
  c.ws = new WebSocket(`ws://localhost:${PORT}/ws`);
  c.send = (m) => c.ws.send(JSON.stringify(m));
  c.ready = new Promise((res) => {
    c.ws.on('open', () => c.send({ t: 'join', room: room || '', create: !room, name, token }));
    c.ws.on('message', (d) => { const m = JSON.parse(d); if (m.t === 'joined') { c.token = m.token; c.room = m.room; } else if (m.t === 'error') { if (!m.soft) c.errors.push(m.msg); } else if (m.t === 'state') { c.state = m; res(c); } });
  });
  c.until = async (pred, ms = 4000) => { const t = Date.now(); while (Date.now() - t < ms) { if (c.state && pred(c.state)) return true; await sleep(10); } return false; };
  return c;
}
try {
  const A = await client('Ann').ready, code = A.room;
  const B = await client('Bo', code).ready, C = await client('Cy', code).ready, D = await client('Di', code).ready;
  await A.until((s) => s.room.seats.every(Boolean));
  ok('four friends seated', A.state.room.seats.every((s) => s && !s.bot));
  { const before = A.state.room.seats.map((s) => s.name).join(); let changed = false;
    for (let i = 0; i < 12 && !changed; i++) { A.send({ t: 'shuffle' }); await sleep(40); changed = A.state.room.seats.map((s) => s.name).join() !== before; }
    const names = A.state.room.seats.map((s) => s.name).sort().join();
    ok('host can shuffle seats; everyone keeps a seat', changed && names === 'Ann,Bo,Cy,Di' && [A, B, C, D].every((c) => c.state.room.seats[c.state.you.seat].name === c.name)); }
  const E = await client('Eve', code).ready;
  ok('fifth person watches', E.state.you.seat === -1);
  B.send({ t: 'start' }); B.send({ t: 'opts', opts: { minFaan: 0 } }); await sleep(60);
  ok('only the host starts or changes rules', A.state.room.phase === 'lobby' && A.state.room.opts.minFaan === 3);
  A.send({ t: 'opts', opts: { minFaan: 99, rounds: 1, claimSeconds: 8 } }); await sleep(60);
  ok('out-of-range rule ignored, valid ones applied', A.state.room.opts.minFaan === 3 && A.state.room.opts.rounds === 1);
  A.send({ t: 'start' });
  ok('game starts', await A.until((s) => s.room.phase === 'playing' && s.hand));
  ok('spectator sees no hands', [0, 1, 2, 3].every((s) => E.state.hand.hands[s].every((u) => E.state.hand.faces[u] === undefined)));
  ok('late joiner to a full game cannot act', (E.send({ t: 'act', a: { type: 'draw' } }), await sleep(40), E.errors.length === 0 && E.state.you.seat === -1));
  // rearranging the hand
  await A.until((s) => s.hand.phase !== 'dealing');
  const mine = A.state.hand.hands[A.state.you.seat].slice().reverse();
  A.send({ t: 'order', order: mine });
  ok('hand order is shared', await B.until((s) => JSON.stringify(s.hand.hands[A.state.you.seat]) === JSON.stringify(mine)));
  A.send({ t: 'order', order: [...mine.slice(1), 999] }); await sleep(50);
  ok('bogus order ignored', JSON.stringify(B.state.hand.hands[A.state.you.seat]) === JSON.stringify(mine));
  // B drops; the table carries on and Eve sits in
  const bSeat = B.state.you.seat; B.ws.close();
  ok('others see Bo away', await A.until((s) => !s.room.seats[bSeat].connected));
  E.send({ t: 'takeover', seat: A.state.you.seat }); await sleep(60);
  ok('cannot take a live seat', E.errors.length === 1 && E.state.you.seat === -1);
  await sleep(150);                                   // a dropped seat is kept for its owner for a moment first
  E.send({ t: 'takeover', seat: bSeat });
  ok('Eve sits in for Bo', await E.until((s) => s.you.seat === bSeat && s.room.seats[bSeat].name === 'Eve'));
  ok('Eve sees her tiles', E.state.hand.hands[bSeat].every((u) => E.state.hand.faces[u] !== undefined));
  const B2 = await client('Bo', code, B.token).ready;
  ok('Bo returns as a spectator', B2.state.you.seat === -1);
  // A reconnects on the same token and keeps the seat
  const aSeat = A.state.you.seat; A.ws.close(); await sleep(80);
  const A2 = await client('Ann', code, A.token).ready;
  ok('reconnect keeps seat and tiles', A2.state.you.seat === aSeat && A2.state.hand.hands[aSeat].every((u) => A2.state.hand.faces[u] !== undefined));
  ok('host follows the reconnect', A2.state.you.host || A2.state.room.seats.some((s) => s.host));
  const Z = client('Zed', 'QQQQ'); await sleep(200);
  ok('unknown table code gives a clear error', Z.errors.length === 1 && /no table/.test(Z.errors[0]));
} catch (e) { fails++; console.log('ERROR', e); }
console.log(fails ? `${fails}/${n} seat tests FAILED` : `seats OK (${n} checks)`);
srv.kill(); process.exit(fails ? 1 : 0);
