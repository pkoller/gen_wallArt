// Cloudflare Pages Function: POST /api/export
// Counts exports anonymously. The app sends which button was used and the
// design settings (never the uploaded image). Nothing about the person is
// stored: no IP, no user agent, no cookie. Needs a D1 database bound as DB
// (see README, "Usage statistics").

const ACTIONS = new Set(['kit', 'save', 'png', 'map']);
const MAX_BYTES = 64 * 1024;

let tableReady = false;
async function ensureTable(db) {
  if (tableReady) return;
  await db.prepare(`CREATE TABLE IF NOT EXISTS exports (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ts TEXT NOT NULL DEFAULT (datetime('now')),
    action TEXT NOT NULL,
    pieces INTEGER,
    settings TEXT NOT NULL
  )`).run();
  tableReady = true;
}

const reply = (status, text) => new Response(text ?? null, { status });

export async function onRequestPost({ request, env }) {
  if (!env.DB) return reply(503, 'no database bound');
  const body = await request.text();
  if (body.length > MAX_BYTES) return reply(413, 'too large');
  let data;
  try { data = JSON.parse(body); } catch { return reply(400, 'bad json'); }
  if (!data || !ACTIONS.has(data.action) || typeof data.settings !== 'object' || !data.settings) return reply(400, 'bad request');
  const pieces = Number.isFinite(data.pieces) ? Math.round(data.pieces) : null;
  await ensureTable(env.DB);
  await env.DB.prepare('INSERT INTO exports (action, pieces, settings) VALUES (?, ?, ?)')
    .bind(data.action, pieces, JSON.stringify(data.settings))
    .run();
  return reply(204);
}
