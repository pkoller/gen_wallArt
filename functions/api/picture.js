// Cloudflare Pages Function: POST /api/picture
// Keeps the picture a design was made from, so the owner can recreate the
// design later (gallery: Open / JSON / Picture) and a shared link can bring it
// along. The body is the picture as a data URL; the answer is { ref }, the
// SHA-256 the design's settings (and a shared link) carry. The same picture is
// stored only once.
import { ensurePicturesTable, parsePicture, pictureRef, isPictureRef } from '../../server/db.js';

// D1 rows hold at most 2 MB; the app shrinks bigger pictures before sending
export const MAX_CHARS = 1_800_000;
// new pictures per 24 hours, whatever happens (pictures already stored don't count)
const MAX_PER_DAY = 300;

const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });

export async function onRequestPost({ request, env }) {
  if (!env.DB) return json({ error: 'no database bound' }, 503);
  const len = Number(request.headers.get('Content-Length') || 0);
  if (len > MAX_CHARS + 1024) return json({ error: 'too large' }, 413);
  const body = (await request.text()).trim();
  const pic = parsePicture(body, MAX_CHARS);
  if (!pic) return json({ error: body.length > MAX_CHARS ? 'too large' : 'not a picture' }, body.length > MAX_CHARS ? 413 : 400);
  const ref = await pictureRef(body);
  await ensurePicturesTable(env.DB);
  if (await env.DB.prepare('SELECT 1 FROM pictures WHERE hash = ?').bind(ref).first()) return json({ ref });
  const day = await env.DB.prepare("SELECT COUNT(*) AS n FROM pictures WHERE ts >= datetime('now', '-1 day')").first();
  if ((day?.n || 0) >= MAX_PER_DAY) return json({ error: 'daily limit' }, 429);
  await env.DB.prepare('INSERT OR IGNORE INTO pictures (hash, type, data) VALUES (?, ?, ?)').bind(ref, pic.type, pic.data).run();
  return json({ ref });
}

// GET /api/picture?ref=<ref> -> the picture, for a shared link that names it.
// A ref is the SHA-256 of the picture: only someone given the link (or the
// owner) knows it, the list of pictures is never public.
export async function onRequestGet({ request, env }) {
  if (!env.DB) return new Response('no database bound', { status: 503 });
  const ref = new URL(request.url).searchParams.get('ref');
  if (!isPictureRef(ref)) return new Response('bad ref', { status: 400 });
  await ensurePicturesTable(env.DB);
  const row = await env.DB.prepare('SELECT type, data FROM pictures WHERE hash = ?').bind(ref).first();
  if (!row) return new Response('no such picture', { status: 404 });
  const bytes = Uint8Array.from(atob(row.data), (c) => c.charCodeAt(0));
  return new Response(bytes, { headers: { 'Content-Type': row.type, 'Cache-Control': 'public, max-age=31536000, immutable', 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'" } });
}
