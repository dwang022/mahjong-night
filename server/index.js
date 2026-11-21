// HTTP (static files) + WebSocket (game) server. No build step: `npm install && npm start`.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { Room, makeTutorialRoom, cleanName } from './room.js';

if (!globalThis.crypto) globalThis.crypto = crypto.webcrypto;   // Node 18: the shuffle draws on this
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = +(process.env.PORT || 3000);
const PUBLIC_URL = (process.env.PUBLIC_URL || '').replace(/\/+$/, '');   // e.g. https://mahjong.example.com — makes link previews absolute
import { iceServers, relayKind } from './ice.js';
const MAX_ROOMS = +(process.env.MAX_ROOMS || 500), MAX_SOCKETS = +(process.env.MAX_SOCKETS || 2500);
const MOUNTS = [
  ['/vendor/three/', path.join(ROOT, 'node_modules/three/')],
  ['/shared/', path.join(ROOT, 'shared/')],
  ['/', path.join(ROOT, 'public/')],
];
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.woff2': 'font/woff2', '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json', '.txt': 'text/plain; charset=utf-8' };
const ZIPPED = ['.html', '.js', '.css', '.json', '.svg', '.webmanifest', '.txt'];
const HEADERS = { 'x-content-type-options': 'nosniff', 'referrer-policy': 'strict-origin-when-cross-origin', 'cross-origin-opener-policy': 'same-origin', vary: 'Accept-Encoding' };
const cache = new Map(); // path -> { mtime, raw, gz, type, etag, csp }

const rooms = new Map();
const ALPHA = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
function newCode() { for (;;) { let c = ''; for (let i = 0; i < 4; i++) c += ALPHA[crypto.randomInt(ALPHA.length)]; if (!rooms.has(c)) return c; } }

// The page may run only its own scripts: the two inline ones are allowed by hash, nothing else inline can run.
function pagePolicy(html) {
  const hashes = [...html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g)].map((m) => `'sha256-${crypto.createHash('sha256').update(m[1]).digest('base64')}'`);
  return `default-src 'self'; script-src 'self' ${hashes.join(' ')}; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self' ws: wss:; object-src 'none'; base-uri 'none'; form-action 'none'`;
}

function serve(req, res) {
  if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405, { allow: 'GET, HEAD' }).end(); return; }
  let url;
  try { url = decodeURIComponent(new URL(req.url, 'http://x').pathname); } catch { res.writeHead(400).end(); return; }
  if (url === '/healthz') { res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' }).end(JSON.stringify({ ok: true, rooms: rooms.size, uptime: process.uptime() | 0, relay: relayKind })); return; }
  if (url === '/' || /^\/r\/[A-Za-z]{4}$/.test(url)) url = '/index.html';
  for (const [prefix, dir] of MOUNTS) {
    if (!url.startsWith(prefix)) continue;
    const file = path.normalize(path.join(dir, url.slice(prefix.length)));
    if (!file.startsWith(dir)) break;
    let st; try { st = fs.statSync(file); } catch { continue; }
    if (!st.isFile()) continue;
    let e = cache.get(file);
    if (!e || e.mtime !== st.mtimeMs) {
      let raw = fs.readFileSync(file);
      const ext = path.extname(file), page = ext === '.html';
      if (page) raw = Buffer.from(raw.toString('utf8').replaceAll('%ORIGIN%', PUBLIC_URL));
      e = { mtime: st.mtimeMs, raw, gz: ZIPPED.includes(ext) ? zlib.gzipSync(raw) : null, type: TYPES[ext] || 'application/octet-stream', csp: page ? pagePolicy(raw.toString('utf8')) : null,
        etag: '"' + crypto.createHash('sha1').update(raw).digest('hex').slice(0, 16) + '"' };
      cache.set(file, e);
    }
    const h = { ...HEADERS, 'content-type': e.type, etag: e.etag, 'cache-control': prefix === '/vendor/three/' || e.type === 'font/woff2' ? 'public, max-age=604800' : 'no-cache' };
    if (e.csp) h['content-security-policy'] = e.csp;
    if (req.headers['if-none-match'] === e.etag) { res.writeHead(304, h).end(); return; }
    const body = e.gz && /\bgzip\b/.test(req.headers['accept-encoding'] || '') ? (h['content-encoding'] = 'gzip', e.gz) : e.raw;
    h['content-length'] = body.length;
    res.writeHead(200, h).end(req.method === 'HEAD' ? undefined : body);
    return;
  }
  res.writeHead(404, { ...HEADERS, 'content-type': 'text/plain; charset=utf-8' }).end('Not found');
}

const server = http.createServer(serve);
const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 16 * 1024 });
function sendIce(ws) {
  ws.iceAt = Date.now();
  iceServers(ws.client ? ws.client.id : 'guest').then((ice) => { if (ws.readyState === 1) ws.send(JSON.stringify({ t: 'ice', ice })); }, () => {});
}
const fail = (ws, msg) => ws.send(JSON.stringify({ t: 'error', msg, fatal: true }));

wss.on('connection', (ws) => {
  if (wss.clients.size > MAX_SOCKETS) { ws.close(1013, 'busy'); return; }
  ws.alive = true; ws.msgs = 0; ws.made = 0; ws.missed = 0; ws.beat = '';
  ws.on('pong', (d) => { if (String(d) === ws.beat) ws.alive = true; });      // only an answer to our own ping counts
  ws.on('message', (data) => {
    if (++ws.msgs > 2000) return;                // crude flood guard, reset every 30s below
    let m; try { m = JSON.parse(data); } catch { return; }
    if (!m || typeof m !== 'object') return;
    if (m.t === 'ping') { ws.send('{"t":"pong"}'); return; }
    if (m.t === 'ice') { if (Date.now() - (ws.iceAt || 0) > 60e3) sendIce(ws); return; }      // a long call asks for fresh relay passwords
    if (m.t === 'join') {
      const token = typeof m.token === 'string' && /^[a-f0-9]{24,64}$/.test(m.token) ? m.token : crypto.randomBytes(16).toString('hex');
      const name = cleanName(m.name) || 'Guest';
      let code = typeof m.room === 'string' ? m.room.toUpperCase().slice(0, 8) : '';
      let room = m.tutorial ? makeTutorialRoom(m.variant === 'tw' ? 'tw' : 'hk') : rooms.get(code);   // lesson tables are private and never listed
      if (m.tutorial) code = room.code;
      else if (!room) {
        if (code && !m.create) { fail(ws, `There is no table ${code.replace(/[^A-Z]/g, '')}.`); if (++ws.missed > 8) ws.close(1008, 'too many tries'); return; }   // no guessing at codes
        if (rooms.size >= MAX_ROOMS || ++ws.made > 5) return fail(ws, 'Every table is taken just now. Try again in a little while.');
        code = newCode();
        room = new Room(code, () => {});
        rooms.set(code, room);
      }
      // one connection is one person: joining elsewhere, or as someone else, gives up the place it held
      if (ws.room && (ws.room !== room || (ws.client && ws.client.token !== token))) { ws.room.leave(ws); if (ws.room.tutorial) ws.room.destroy(); ws.room = ws.client = null; }
      if (!room.hasRoomFor(token)) return fail(ws, room.removed.has(token) ? 'The host removed you from that table.' : 'That table is full.');
      ws.room = room;
      ws.send(JSON.stringify({ t: 'joined', token, room: code, tutorial: !!m.tutorial }));
      ws.client = room.join(ws, token, name);
      if (!m.tutorial) sendIce(ws);
      return;
    }
    if (ws.room && ws.client) ws.room.handle(ws.client, m);
  });
  ws.on('close', () => { if (ws.room) { ws.room.leave(ws); if (ws.room.tutorial) ws.room.destroy(); } });
  ws.on('error', () => {});
});

setInterval(() => {
  for (const ws of wss.clients) { ws.msgs = 0; ws.made = 0; if (!ws.alive) { ws.terminate(); continue; } ws.alive = false; ws.beat = crypto.randomBytes(6).toString('hex'); try { ws.ping(ws.beat); } catch {} }
  const now = Date.now();
  for (const [code, room] of rooms) {
    const anyone = [...room.clients.values()].some((c) => c.ws);
    const idle = now - room.touched;
    // an empty lobby goes within a minute or so; a game someone may come back to is kept for two hours
    if ((!anyone && idle > (room.phase === 'lobby' ? 60e3 : 2 * 3600e3)) || idle > 24 * 3600e3) { room.destroy(); rooms.delete(code); }
  }
}, 30000).unref();

// One table's bug should not end everyone's evening.
process.on('uncaughtException', (e) => console.error('uncaught', e));
process.on('unhandledRejection', (e) => console.error('unhandled', e));
server.listen(PORT, () => console.log(`Mahjong Night listening on http://localhost:${PORT} (video relay: ${relayKind})`));
process.on('SIGTERM', () => { server.close(); process.exit(0); });
