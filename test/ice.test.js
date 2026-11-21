// Relay passwords for the video call: Cloudflare credentials are fetched, shared for an hour and survive an outage;
// coturn passwords are signed with the shared secret and carry their own expiry.
import crypto from 'node:crypto';
let n = 0, fails = 0;
const ok = (name, c, extra = '') => { n++; if (!c) { fails++; console.log('FAIL ' + name + ' ' + extra); } };

// Cloudflare
process.env.CLOUDFLARE_TURN_KEY_ID = 'key-id'; process.env.CLOUDFLARE_TURN_API_TOKEN = 'secret-token';
let calls = [], reply = () => ({ ok: true, status: 201, json: async () => ({ iceServers: [{ urls: ['stun:stun.cloudflare.com:3478'] }, { urls: ['turn:turn.cloudflare.com:3478?transport=udp'], username: 'u1', credential: 'c1' }] }) });
globalThis.fetch = async (url, init) => { calls.push({ url, init }); return reply(); };
const cf = await import('../server/ice.js?cf');
ok('Cloudflare is chosen', cf.relayKind === 'cloudflare');
const a = await cf.iceServers('p1'), b = await cf.iceServers('p2');
ok('credentials come from the generate-ice-servers endpoint', calls.length === 1 && calls[0].url === 'https://rtc.live.cloudflare.com/v1/turn/keys/key-id/credentials/generate-ice-servers' && calls[0].init.method === 'POST' && calls[0].init.headers.authorization === 'Bearer secret-token', JSON.stringify(calls.map((c) => c.url)));
ok('asking for twelve hours', JSON.parse(calls[0].init.body).ttl === 43200);
ok('the set is shared, not fetched per player', a === b && a[1].username === 'u1');
ok('the API token never reaches a player', !JSON.stringify(a).includes('secret-token'));
const [x, y] = await Promise.all([cf.iceServers(), cf.iceServers()]);
ok('simultaneous joins share one request', calls.length === 1 && x === y);

// coturn shared secret
for (const k of ['CLOUDFLARE_TURN_KEY_ID', 'CLOUDFLARE_TURN_API_TOKEN']) delete process.env[k];
process.env.TURN_SECRET = 's3cret'; process.env.TURN_URLS = 'turn:turn.example.com:3478, turns:turn.example.com:5349';
const co = await import('../server/ice.js?coturn');
ok('coturn is chosen', co.relayKind === 'coturn');
const list = await co.iceServers('abc123'), t = list.find((s) => s.username);
const [exp, who] = t.username.split(':');
ok('username is expiry:player', who === 'abc123' && +exp > Date.now() / 1000 + 43000 && +exp < Date.now() / 1000 + 43300, t.username);
ok('password is HMAC-SHA1 of the username with the secret', t.credential === crypto.createHmac('sha1', 's3cret').update(t.username).digest('base64'));
ok('both relay addresses are offered', t.urls.length === 2 && t.urls[1] === 'turns:turn.example.com:5349');
ok('a STUN server is offered too', list.some((s) => !s.username));
ok('the secret never reaches a player', !JSON.stringify(list).includes('s3cret'));

// nothing set
for (const k of ['TURN_SECRET', 'TURN_URLS']) delete process.env[k];
const none = await import('../server/ice.js?none');
ok('without a relay, STUN only', none.relayKind === 'none' && (await none.iceServers()).every((s) => !s.username));

// Cloudflare outage: the last good set is kept, a later request recovers
process.env.CLOUDFLARE_TURN_KEY_ID = 'k'; process.env.CLOUDFLARE_TURN_API_TOKEN = 't';
const cf2 = await import('../server/ice.js?cf2');
calls = []; reply = () => ({ ok: false, status: 503, json: async () => ({}) });
const err = console.error; console.error = () => {};
const down = await cf2.iceServers();
console.error = err;
ok('Cloudflare down at first: STUN still offered, the call still works on easy networks', Array.isArray(down) && down.length && down.every((s) => !s.username));

console.log(fails ? `${fails}/${n} ice tests FAILED` : `ice OK (${n} checks)`);
process.exit(fails ? 1 : 0);
