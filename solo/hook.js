// Single-player build: run the table's referee (the same Room the server uses) inside the page,
// behind an object that looks like a WebSocket to the client.
import { Room, makeTutorialRoom } from '../server/room.js';
window.__MJ_LOCAL = () => {
  const sock = { readyState: 0, onopen: null, onmessage: null, onclose: null, close() { if (room) room.destroy(); room = client = null; sock.readyState = 3; } };
  const wire = { send: (str) => setTimeout(() => sock.onmessage && sock.onmessage({ data: str }), 0), close() {} };
  let room = null, client = null;
  sock.send = (str) => {
    const m = JSON.parse(str);
    if (m.t === 'ping') return;
    if (m.t === 'join') {
      const token = m.token || 'a'.repeat(32);
      if (m.tutorial) room = makeTutorialRoom(m.variant === 'tw' ? 'tw' : 'hk'); else if (!room) room = new Room('SOLO', () => {});
      wire.send(JSON.stringify({ t: 'joined', token, room: room.code, tutorial: !!m.tutorial }));
      client = room.join(wire, token, m.name || 'You');
      return;
    }
    if (room && client) room.handle(client, m);
  };
  setTimeout(() => { sock.readyState = 1; sock.onopen && sock.onopen(); }, 0);
  return sock;
};
