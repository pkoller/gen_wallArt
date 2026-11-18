// Only the owner may read the exports. Cloudflare Access (Zero Trust) sits in
// front of /gallery and /api/exports and asks for a login; it then sends a
// signed token (Cf-Access-Jwt-Assertion) with every request. We check that
// token here too, so a missing or wrong Access rule fails closed.
// Env: ACCESS_TEAM (team name or <team>.cloudflareaccess.com) and ACCESS_AUD
// (the application's Audience tag).

const b64url = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4)), (c) => c.charCodeAt(0));
const json = (s) => JSON.parse(new TextDecoder().decode(b64url(s)));

let certs = { url: '', keys: [], at: 0 };
async function keysFor(teamUrl, fetcher) {
  if (certs.url === teamUrl && Date.now() - certs.at < 3600e3) return certs.keys;
  const r = await fetcher(`${teamUrl}/cdn-cgi/access/certs`);
  if (!r.ok) throw new Error('certs ' + r.status);
  certs = { url: teamUrl, keys: (await r.json()).keys || [], at: Date.now() };
  return certs.keys;
}

export function teamUrl(team) {
  const t = String(team || '').trim().replace(/^https?:\/\//, '').replace(/\/.*$/, '');
  return 'https://' + (t.includes('.') ? t : `${t}.cloudflareaccess.com`);
}

// true when the token is a valid, unexpired Access token for this app
export async function verifyAccessToken(token, env, fetcher = fetch) {
  const parts = String(token || '').split('.');
  if (parts.length !== 3) return false;
  const [h, p, sig] = parts;
  const header = json(h), payload = json(p);
  const iss = teamUrl(env.ACCESS_TEAM);
  const aud = [].concat(payload.aud || []);
  if (header.alg !== 'RS256' || payload.iss !== iss || !aud.includes(env.ACCESS_AUD)) return false;
  const now = Date.now() / 1000;
  if (!(payload.exp > now) || (payload.nbf && payload.nbf > now + 60)) return false;
  const jwk = (await keysFor(iss, fetcher)).find((k) => k.kid === header.kid);
  if (!jwk) return false;
  const key = await crypto.subtle.importKey('jwk', jwk, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
  return crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, b64url(sig), new TextEncoder().encode(`${h}.${p}`));
}

// null when allowed, otherwise the error response to send
export async function requireOwner(request, env, fetcher) {
  if (!env.ACCESS_TEAM || !env.ACCESS_AUD) return new Response('gallery not configured', { status: 503 });
  let ok = false;
  try { ok = await verifyAccessToken(request.headers.get('Cf-Access-Jwt-Assertion'), env, fetcher); } catch { ok = false; }
  return ok ? null : new Response('forbidden', { status: 403 });
}
