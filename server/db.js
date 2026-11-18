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
