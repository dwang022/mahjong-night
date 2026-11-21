// Protocol-level test: boots the real server, seats 2 scripted "humans" + 2 bots, plays a whole game.
import { spawn } from 'node:child_process';
import WebSocket from 'ws';

const PORT = 3900 + ((Math.random() * 90) | 0);
const srv = spawn('node', ['server/index.js'], { env: { ...process.env, PORT, MJ_FAST: '400' }, stdio: ['ignore', 'pipe', 'inherit'] });
await new Promise((r) => srv.stdout.once('data', r));
const done = (code, msg) => { console.log(msg); srv.kill(); process.exit(code); };
const timeout = setTimeout(() => done(1, 'net test TIMEOUT'), 120000);

let roomCode = null, hands = 0, finished = false;
function client(name, isHost) {
  return new Promise((resolve) => {
    const ws = new WebSocket(`ws://localhost:${PORT}/ws`);
    const send = (m) => ws.send(JSON.stringify(m));
    let started = false, lastNo = 0;
    ws.on('open', () => send({ t: 'join', room: roomCode || '', create: !roomCode, name }));
    ws.on('message', (d) => {
      const m = JSON.parse(d);
      if (m.t === 'joined') { roomCode = m.room; resolve(); return; }
      if (m.t === 'error') { if (m.soft) return; return done(1, 'server error to ' + name + ': ' + m.msg); }
      if (m.t !== 'state') return;
      const { room, hand, you } = m;
      if (room.phase === 'lobby' && isHost && !started && room.seats.filter(Boolean).length === 2) {
        started = true;
        send({ t: 'opts', opts: { scoring: true, rounds: 1, minFaan: 1 } });
        for (let s = 0; s < 4; s++) if (!room.seats[s]) send({ t: 'bot', seat: s, on: true });
        send({ t: 'start' });
      }
      if (room.phase === 'handEnd') { if (hand.no !== lastNo) { lastNo = hand.no; hands++; send({ t: 'ready' }); } return; }
      if (room.phase === 'gameEnd') { if (!finished) { finished = true; clearTimeout(timeout); const sum = room.seats.reduce((a, s) => a + s.score, 0); done(sum === 0 ? 0 : 1, `net OK: ${room.game.history.length} hands, scores ${room.seats.map((s) => s.score).join(' / ')}`); } return; }
      if (room.phase !== 'playing' || !hand) return;
      const o = hand.options;
      if (hand.hands[you.seat].some((u) => hand.faces[u] === undefined)) done(1, 'own tile face missing');
      for (let s = 0; s < 4; s++) if (s !== you.seat && hand.phase !== 'end' && hand.hands[s].some((u) => hand.faces[u] !== undefined)) done(1, 'LEAK: opponent tile face visible');
      if (o.claim) send({ t: 'act', a: o.claim.win ? { type: 'claim', claim: 'win' } : o.claim.pung && Math.random() < 0.5 ? { type: 'claim', claim: 'pung' } : o.claim.chows && Math.random() < 0.3 ? { type: 'claim', claim: 'chow', kinds: o.claim.chows[0] } : { type: 'pass' } });
      else if (o.draw) send({ t: 'act', a: { type: 'draw' } });
      else if (o.win) send({ t: 'act', a: { type: 'win' } });
      else if (o.kongs) send({ t: 'act', a: { type: 'kong', kind: o.kongs[0].kind } });
      else if (o.discard) { const h = hand.hands[you.seat]; send({ t: 'act', a: { type: 'discard', uid: h[(Math.random() * h.length) | 0] } }); }
    });
  });
}
await client('Ann', true);
await client('Bo', false);
