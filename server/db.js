// D1 table for the export counter, shared by the Pages Functions.
let ready = false;
export async function ensureTable(db) {
  if (ready) return;
  await db.prepare(`CREATE TABLE IF NOT EXISTS exports (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ts TEXT NOT NULL DEFAULT (datetime('now')),
    action TEXT NOT NULL,
    pieces INTEGER,
    settings TEXT NOT NULL,
    thumb TEXT
  )`).run();
  // tables made before thumbnails existed get the column added
  try { await db.prepare('ALTER TABLE exports ADD COLUMN thumb TEXT').run(); } catch { /* already there */ }
  ready = true;
}

// Print requests from the "Request a print" form
let requestsReady = false;
export async function ensureRequestsTable(db) {
  if (requestsReady) return;
  await db.prepare(`CREATE TABLE IF NOT EXISTS requests (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ts TEXT NOT NULL DEFAULT (datetime('now')),
    name TEXT NOT NULL,
    email TEXT NOT NULL,
    place TEXT,
    message TEXT,
    pieces INTEGER,
    grams INTEGER,
    settings TEXT NOT NULL,
    thumb TEXT,
    emailed INTEGER NOT NULL DEFAULT 0
  )`).run();
  requestsReady = true;
}

// D1 returns meta.last_row_id; the local test shim returns lastInsertRowid
export const insertedId = (r) => r?.meta?.last_row_id ?? (r?.lastInsertRowid != null ? Number(r.lastInsertRowid) : null);

// "data:image/jpeg;base64,..." from the app -> plain base64, or null if it is anything else
export function cleanThumb(t, max = 60000) {
  const P = 'data:image/jpeg;base64,';
  const b = typeof t === 'string' && t.startsWith(P) ? t.slice(P.length) : '';
  return b && b.length <= max && /^[A-Za-z0-9+/]+=*$/.test(b) ? b : null;
}

// Pictures a design was made from (a shape picture or a photo for the height /
// colour pattern). Stored once per picture, under the SHA-256 of its data URL;
// a design's settings carry that hash (imageRef, shapeImageRef), so the owner
// can download it from the gallery or open the design with its picture again.
let picturesReady = false;
export async function ensurePicturesTable(db) {
  if (picturesReady) return;
  await db.prepare(`CREATE TABLE IF NOT EXISTS pictures (
    hash TEXT PRIMARY KEY,
    ts TEXT NOT NULL DEFAULT (datetime('now')),
    type TEXT NOT NULL,
    data TEXT NOT NULL
  )`).run();
  picturesReady = true;
}

// "data:image/png;base64,..." -> { type, data } (plain base64), or null.
// Only raster types a browser shows as a picture (no SVG: it can carry script).
const PICTURE = /^data:(image\/(?:png|jpeg|webp|gif));base64,([A-Za-z0-9+/]+=*)$/;
export function parsePicture(s, max) {
  if (typeof s !== 'string' || s.length > max) return null;
  const m = PICTURE.exec(s);
  return m ? { type: m[1], data: m[2] } : null;
}
export const isPictureRef = (h) => typeof h === 'string' && /^[0-9a-f]{64}$/.test(h);
export async function pictureRef(dataURL) {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(dataURL));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
