// Cloudflare Pages Function: POST /api/export
// Counts exports anonymously. The app sends which button was used, the design
// settings (never the uploaded image) and a small JPEG of the 3D view. Nothing
// about the person is stored: no IP, no user agent, no cookie. Needs a D1
// database bound as DB (see README, "Usage statistics").
import { ensureTable } from '../../server/db.js';

const ACTIONS = new Set(['kit', 'save', 'png', 'map']);
const MAX_BYTES = 96 * 1024;
const THUMB_PREFIX = 'data:image/jpeg;base64,';
const MAX_THUMB = 60000;

const reply = (status, text) => new Response(text ?? null, { status });

export async function onRequestPost({ request, env }) {
  if (!env.DB) return reply(503, 'no database bound');
  const body = await request.text();
  if (body.length > MAX_BYTES) return reply(413, 'too large');
  let data;
  try { data = JSON.parse(body); } catch { return reply(400, 'bad json'); }
  if (!data || !ACTIONS.has(data.action) || typeof data.settings !== 'object' || !data.settings) return reply(400, 'bad request');
  const pieces = Number.isFinite(data.pieces) ? Math.round(data.pieces) : null;
  const t = typeof data.thumb === 'string' && data.thumb.startsWith(THUMB_PREFIX) ? data.thumb.slice(THUMB_PREFIX.length) : '';
  const thumb = t && t.length <= MAX_THUMB && /^[A-Za-z0-9+/]+=*$/.test(t) ? t : null;
  await ensureTable(env.DB);
  await env.DB.prepare('INSERT INTO exports (action, pieces, settings, thumb) VALUES (?, ?, ?, ?)')
    .bind(data.action, pieces, JSON.stringify(data.settings), thumb)
    .run();
  return reply(204);
}
