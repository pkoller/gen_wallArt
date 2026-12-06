// Cloudflare Pages Function: the owner's view of the export counter.
// GET    /api/exports?before=<id>&limit=<n>&action=<kit|save|png|map>  -> newest first
// GET    /api/exports?thumb=<id>                                       -> JPEG preview
// GET    /api/exports?requests&before=<id>                             -> print requests
// GET    /api/exports?rthumb=<id>                                      -> JPEG of a print request
// GET    /api/exports?picture=<ref>                                    -> a design's uploaded picture
// DELETE /api/exports?id=<id>  or  ?request=<id>                       -> remove one (spam)
// Behind Cloudflare Access; requireOwner checks the Access token as well.
import { ensureTable, ensureRequestsTable, ensurePicturesTable, isPictureRef } from '../../server/db.js';
import { requireOwner } from '../../server/access.js';

const ACTIONS = ['kit', 'save', 'png', 'map'];
const json = (data) => new Response(JSON.stringify(data), { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'private, no-store' } });
const int = (v) => (/^\d+$/.test(v || '') ? Number(v) : null);

export async function onRequestGet({ request, env }) {
  const denied = await requireOwner(request, env);
  if (denied) return denied;
  if (!env.DB) return new Response('no database bound', { status: 503 });
  await ensureTable(env.DB);
  const q = new URL(request.url).searchParams;

  if (q.has('requests')) return listRequests(env, q);

  if (q.has('picture')) {
    const ref = q.get('picture');
    if (!isPictureRef(ref)) return new Response('bad picture ref', { status: 400 });
    await ensurePicturesTable(env.DB);
    const row = await env.DB.prepare('SELECT type, data FROM pictures WHERE hash = ?').bind(ref).first();
    if (!row) return new Response('no such picture', { status: 404 });
    const bytes = Uint8Array.from(atob(row.data), (c) => c.charCodeAt(0));
    return new Response(bytes, { headers: { 'Content-Type': row.type, 'Cache-Control': 'private, max-age=31536000, immutable', 'X-Content-Type-Options': 'nosniff' } });
  }

  const thumbId = int(q.get('thumb')), rthumbId = int(q.get('rthumb'));
  if (thumbId !== null || rthumbId !== null) {
    const table = rthumbId !== null ? 'requests' : 'exports';
    if (table === 'requests') await ensureRequestsTable(env.DB);
    const row = await env.DB.prepare(`SELECT thumb FROM ${table} WHERE id = ?`).bind(rthumbId ?? thumbId).first();
    if (!row?.thumb) return new Response('no thumbnail', { status: 404 });
    const bytes = Uint8Array.from(atob(row.thumb), (c) => c.charCodeAt(0));
    return new Response(bytes, { headers: { 'Content-Type': 'image/jpeg', 'Cache-Control': 'private, max-age=86400' } });
  }

  const before = int(q.get('before'));
  const limit = Math.min(100, Math.max(1, int(q.get('limit')) || 48));
  const action = ACTIONS.includes(q.get('action')) ? q.get('action') : null;
  const where = [], args = [];
  if (before !== null) { where.push('id < ?'); args.push(before); }
  if (action) { where.push('action = ?'); args.push(action); }
  const sql = `SELECT id, ts, action, pieces, settings, thumb IS NOT NULL AS hasThumb FROM exports
    ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY id DESC LIMIT ?`;
  const { results } = await env.DB.prepare(sql).bind(...args, limit).all();
  const totals = (await env.DB.prepare('SELECT action, COUNT(*) AS n, SUM(pieces) AS pieces FROM exports GROUP BY action').all()).results;
  const items = results.map((r) => {
    let settings = {};
    try { settings = JSON.parse(r.settings); } catch { /* keep empty */ }
    return { id: r.id, ts: r.ts, action: r.action, pieces: r.pieces, hasThumb: !!r.hasThumb, settings };
  });
  return json({ totals, items, more: results.length === limit });
}

// print requests, newest first (contact details: owner only)
async function listRequests(env, q) {
  await ensureRequestsTable(env.DB);
  const before = int(q.get('before'));
  const limit = Math.min(100, Math.max(1, int(q.get('limit')) || 48));
  const { results } = await env.DB.prepare(`SELECT id, ts, name, email, place, message, pieces, grams, settings, emailed, thumb IS NOT NULL AS hasThumb
    FROM requests ${before !== null ? 'WHERE id < ?' : ''} ORDER BY id DESC LIMIT ?`).bind(...(before !== null ? [before] : []), limit).all();
  const total = (await env.DB.prepare('SELECT COUNT(*) AS n FROM requests').first())?.n || 0;
  const items = results.map((r) => {
    let settings = {};
    try { settings = JSON.parse(r.settings); } catch { /* keep empty */ }
    return { ...r, hasThumb: !!r.hasThumb, emailed: !!r.emailed, settings };
  });
  return json({ total, items, more: results.length === limit });
}

export async function onRequestDelete({ request, env }) {
  const denied = await requireOwner(request, env);
  if (denied) return denied;
  if (!env.DB) return new Response('no database bound', { status: 503 });
  const q = new URL(request.url).searchParams;
  const id = int(q.get('id')), rid = int(q.get('request'));
  if (id === null && rid === null) return new Response('bad id', { status: 400 });
  if (rid !== null) { await ensureRequestsTable(env.DB); await env.DB.prepare('DELETE FROM requests WHERE id = ?').bind(rid).run(); }
  else await env.DB.prepare('DELETE FROM exports WHERE id = ?').bind(id).run();
  return new Response(null, { status: 204 });
}
