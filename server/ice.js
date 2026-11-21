// Who helps two browsers reach each other for the video call.
// STUN is enough on most home networks. Phones on mobile data and strict office networks need a TURN relay, which
// passes the video through. Relay passwords are handed out here, short-lived, never kept in the page.
//
// Choose one (environment variables):
//   CLOUDFLARE_TURN_KEY_ID + CLOUDFLARE_TURN_API_TOKEN   Cloudflare's TURN service
//   TURN_URLS + TURN_SECRET                              your own coturn with use-auth-secret (comma-separated urls)
//   ICE_SERVERS                                          a fixed JSON list (anyone who opens the page can read it)
import crypto from 'node:crypto';

const STUN = [{ urls: ['stun:stun.cloudflare.com:3478', 'stun:stun.l.google.com:19302'] }];
const TTL = 12 * 3600;                     // a relay password lasts longer than any evening's game
const env = process.env;

let fixed = null;
try { if (env.ICE_SERVERS) fixed = JSON.parse(env.ICE_SERVERS); } catch { console.error('ICE_SERVERS is not valid JSON; ignoring it'); }

export const relayKind = env.CLOUDFLARE_TURN_KEY_ID && env.CLOUDFLARE_TURN_API_TOKEN ? 'cloudflare' : env.TURN_SECRET && env.TURN_URLS ? 'coturn' : fixed ? 'fixed' : 'none';

// Cloudflare: one set of credentials, shared for an hour and then renewed (each lasts TTL seconds).
let cf = { at: 0, ice: null, pending: null };
async function cloudflare() {
  if (cf.ice && Date.now() - cf.at < 3600e3) return cf.ice;
  if (!cf.pending) cf.pending = (async () => {
    try {
      const r = await fetch(`https://rtc.live.cloudflare.com/v1/turn/keys/${encodeURIComponent(env.CLOUDFLARE_TURN_KEY_ID)}/credentials/generate-ice-servers`, {
        method: 'POST', headers: { authorization: `Bearer ${env.CLOUDFLARE_TURN_API_TOKEN}`, 'content-type': 'application/json' },
        body: JSON.stringify({ ttl: TTL }), signal: AbortSignal.timeout(5000),
      });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const j = await r.json(), list = [].concat(j.iceServers || []);
      if (!list.length) throw new Error('no iceServers in the reply');
      cf = { at: Date.now(), ice: list, pending: null };
    } catch (e) {
      console.error('Cloudflare TURN credentials:', e.message);
      cf.pending = null; cf.at = Date.now() - 3600e3 + 60e3;      // try again in a minute; meanwhile keep the last good set
    }
    return cf.ice;
  })();
  return cf.pending;
}

// coturn's shared-secret scheme (TURN REST API): the username carries its own expiry, the password is signed with the secret.
function coturn(who) {
  const username = `${Math.floor(Date.now() / 1000) + TTL}:${who}`;
  const credential = crypto.createHmac('sha1', env.TURN_SECRET).update(username).digest('base64');
  return [{ urls: env.TURN_URLS.split(',').map((u) => u.trim()).filter(Boolean), username, credential }];
}

export async function iceServers(who = 'guest') {
  if (relayKind === 'cloudflare') { const list = await cloudflare(); return list ? list : STUN; }
  if (relayKind === 'coturn') return [...STUN, ...coturn(who)];
  if (relayKind === 'fixed') return fixed;
  return STUN;
}
