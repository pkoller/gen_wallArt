// Cloudflare Pages Function: the owner's view of the export counter.
// GET    /api/exports?before=<id>&limit=<n>&action=<kit|save|png|map>  -> newest first
// GET    /api/exports?thumb=<id>                                       -> JPEG preview
// DELETE /api/exports?id=<id>                                          -> remove one (spam)
// Behind Cloudflare Access; requireOwner checks the Access token as well.
import { ensureTable } from '../../server/db.js';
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

  const thumbId = int(q.get('thumb'));
  if (thumbId !== null) {
    const row = await env.DB.prepare('SELECT thumb FROM exports WHERE id = ?').bind(thumbId).first();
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

export async function onRequestDelete({ request, env }) {
  const denied = await requireOwner(request, env);
  if (denied) return denied;
  if (!env.DB) return new Response('no database bound', { status: 503 });
  const id = int(new URL(request.url).searchParams.get('id'));
  if (id === null) return new Response('bad id', { status: 400 });
  await env.DB.prepare('DELETE FROM exports WHERE id = ?').bind(id).run();
  return new Response(null, { status: 204 });
}
