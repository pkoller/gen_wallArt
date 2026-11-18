// Cloudflare Pages Function: "Request a print"
// GET  /api/request -> { enabled, siteKey }  (the app shows the button only when enabled)
// POST /api/request -> stores the request in D1 and emails it to the owner
//
// Abuse protection, from the outside in:
//  1. Cloudflare Turnstile: every request needs a fresh, single-use token
//  2. a hidden "website" field that people never fill in (bots do)
//  3. strict field and body size limits
//  4. hard caps per 24 hours: at most MAX_STORED requests are stored and at
//     most MAX_EMAILS emails are sent, however many requests come in
//
// Env: DB (D1), TURNSTILE_SITE_KEY, TURNSTILE_SECRET, and for the email either
//      RESEND_API_KEY + REQUEST_TO (+ optional REQUEST_FROM) or WEB3FORMS_KEY
import { ensureRequestsTable, insertedId, cleanThumb } from '../../server/db.js';
import { colourLabel } from '../../src/filaments.js';

const MAX_EMAILS = 25;
const MAX_STORED = 200;
const MAX_BYTES = 128 * 1024;
const SITE = 'https://gen-wallart.pages.dev';

const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
const fail = (status, error) => json({ ok: false, error }, status);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const str = (v, max) => (typeof v === 'string' ? v.trim().replace(/\s+\n/g, '\n') : '').slice(0, max);
const EMAIL = /^[^\s@<>()",;:]+@[^\s@<>()",;:]+\.[a-z]{2,}$/i;

const enabled = (env) => !!(env.DB && env.TURNSTILE_SITE_KEY && env.TURNSTILE_SECRET);

export async function onRequestGet({ env }) {
  return json({ enabled: enabled(env), siteKey: enabled(env) ? env.TURNSTILE_SITE_KEY : null });
}

async function turnstileOk(token, env, fetcher) {
  if (typeof token !== 'string' || !token || token.length > 2048) return false;
  const form = new FormData();
  form.append('secret', env.TURNSTILE_SECRET);
  form.append('response', token);
  const r = await fetcher('https://challenges.cloudflare.com/turnstile/v0/siteverify', { method: 'POST', body: form });
  if (!r.ok) return false;
  const out = await r.json();
  return out.success === true;
}

export async function onRequestPost({ request, env }, fetcher = fetch) {
  if (!enabled(env)) return fail(503, 'Print requests are not set up yet.');
  const body = await request.text();
  if (body.length > MAX_BYTES) return fail(413, 'Request too large.');
  let d;
  try { d = JSON.parse(body); } catch { return fail(400, 'Bad request.'); }
  if (!d || typeof d !== 'object') return fail(400, 'Bad request.');

  // bots fill in every field; people never see this one. Pretend all is well.
  if (d.website) return json({ ok: true });

  const name = str(d.name, 100), email = str(d.email, 200), place = str(d.place, 200), message = str(d.message, 2000);
  if (!name) return fail(400, 'Please enter your name.');
  if (!EMAIL.test(email)) return fail(400, 'Please enter a valid email address.');
  if (d.consent !== true) return fail(400, 'Please agree that we may contact you.');
  if (!d.settings || typeof d.settings !== 'object' || Array.isArray(d.settings)) return fail(400, 'Bad request.');

  let human = false;
  try { human = await turnstileOk(d.turnstile, env, fetcher); } catch { human = false; }
  if (!human) return fail(403, 'The security check failed. Please try again.');

  await ensureRequestsTable(env.DB);
  const day = await env.DB.prepare("SELECT COUNT(*) AS n, COALESCE(SUM(emailed), 0) AS e FROM requests WHERE ts >= datetime('now', '-1 day')").first();
  if ((day?.n || 0) >= MAX_STORED) return fail(429, 'Too many requests today. Please try again tomorrow.');

  const pieces = Number.isFinite(d.pieces) ? Math.round(d.pieces) : null;
  const grams = Number.isFinite(d.grams) ? Math.round(d.grams) : null;
  const settings = JSON.stringify(d.settings);
  if (settings.length > 32 * 1024) return fail(413, 'Request too large.');
  const thumb = cleanThumb(d.thumb);
  const res = await env.DB.prepare('INSERT INTO requests (name, email, place, message, pieces, grams, settings, thumb) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    .bind(name, email, place || null, message || null, pieces, grams, settings, thumb).run();
  const id = insertedId(res);

  // the email is only a notification: the request is already stored
  const mailer = env.RESEND_API_KEY && env.REQUEST_TO ? sendMail : env.WEB3FORMS_KEY ? sendWeb3Forms : null;
  if ((day?.e || 0) < MAX_EMAILS && mailer) {
    try {
      const sent = await mailer(env, fetcher, { id, name, email, place, message, pieces, grams, s: d.settings, settings, thumb });
      if (sent && id != null) await env.DB.prepare('UPDATE requests SET emailed = 1 WHERE id = ?').bind(id).run();
    } catch { /* stored anyway, visible in the gallery */ }
  }
  return json({ ok: true, id });
}

function summary(s, pieces, grams) {
  const n = Math.max(1, Math.min(6, s.colorCount || 1));
  return {
    size: `${s.width} × ${s.height} mm, ${s.shape}`,
    pieces: `${pieces ?? '?'} pieces${s.cell ? ` (${s.grid} grid, ${s.cell} mm)` : ''}${grams ? `, about ${grams} g` : ''}`,
    colours: (s.palette || []).slice(0, n).map((c) => colourLabel(c)),
    board: s.board ? `${s.wood} board, ${s.boardThickness} mm` : 'no board',
    price: typeof s.priceEstimate === 'string' ? s.priceEstimate.slice(0, 40) : '–', // what the customer saw
  };
}

// Alternative: Web3Forms (as on the Knochenwerk site). Sent from here, not the
// browser, so the key stays secret and the daily cap applies. Plain text only:
// no attachments on the free plan; the design is in the gallery.
async function sendWeb3Forms(env, fetcher, r) {
  const sm = summary(r.s, r.pieces, r.grams);
  const res = await fetcher('https://api.web3forms.com/submit', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({
      access_key: env.WEB3FORMS_KEY,
      subject: `Print request #${r.id}: ${r.s.width} × ${r.s.height} mm, ${r.pieces ?? '?'} pieces, from ${r.name}`.slice(0, 200),
      from_name: 'Wall Art Generator',
      replyto: r.email,
      Name: r.name, Email: r.email, Location: r.place || '–',
      Size: sm.size, Pieces: sm.pieces, Colours: sm.colours.join(', '), Board: sm.board, 'Price shown': sm.price,
      Message: r.message || '–',
      Gallery: `${SITE}/gallery/#requests`,
    }),
  });
  if (!res.ok) return false;
  return (await res.json().catch(() => ({}))).success === true;
}

async function sendMail(env, fetcher, r) {
  const sm = summary(r.s, r.pieces, r.grams);
  const subject = `Print request #${r.id}: ${r.s.width} × ${r.s.height} mm, ${r.pieces ?? '?'} pieces, from ${r.name}`.slice(0, 200);
  const rows = [
    ['Name', r.name], ['Email', r.email], ['Location', r.place || '–'],
    ['Size', sm.size], ['Pieces', sm.pieces], ['Colours', sm.colours.join(', ')], ['Board', sm.board], ['Price shown', sm.price],
  ];
  const html = `<div style="font:14px/1.5 system-ui,sans-serif;color:#1c1c1c">
    <h2 style="margin:0 0 12px">New print request #${r.id}</h2>
    ${r.thumb ? '<p><img src="cid:preview" alt="" width="400" style="border-radius:8px;max-width:100%"></p>' : ''}
    <table style="border-collapse:collapse">${rows.map(([k, v]) => `<tr><td style="padding:2px 12px 2px 0;color:#777">${esc(k)}</td><td>${esc(v)}</td></tr>`).join('')}</table>
    ${r.message ? `<p style="white-space:pre-wrap;background:#f5f3ef;padding:10px;border-radius:6px">${esc(r.message)}</p>` : ''}
    <p>Reply to this email to answer ${esc(r.name)} directly. The design is attached (design.json, open it with Load), and it is in the <a href="${SITE}/gallery/#requests">gallery</a>.</p>
  </div>`;
  const text = [`New print request #${r.id}`, '', ...rows.map(([k, v]) => `${k}: ${v}`), '', r.message || '', '', `Gallery: ${SITE}/gallery/#requests`].join('\n');
  const attachments = [{ filename: 'design.json', content: btoa(unescape(encodeURIComponent(r.settings))) }];
  if (r.thumb) attachments.push({ filename: 'preview.jpg', content: r.thumb, content_id: 'preview' });
  const res = await fetcher('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      from: env.REQUEST_FROM || 'Wall Art Generator <onboarding@resend.dev>',
      to: [env.REQUEST_TO],
      reply_to: r.email,
      subject, html, text, attachments,
    }),
  });
  return res.ok;
}
