// Modular wall tiles: the backing is split into tiles that fit the build plate.
// Each tile follows the outline of the grid cells it carries, has countersunk
// screw holes, a click pin under every piece, and bow-tie pockets on the back
// that join it to its neighbours with printed bow-tie keys.
import { mountDims, mountPoint, textSection, scope, fromManifold } from './csg.js';
import { pointInPolygon, insetConvex } from './shapes.js';

const MARGIN = 6;     // mm from the plate edge
const SEAM = 0.15;    // gap on each side of a tile seam

function cellPolygon(s, cx, cy, grow = 0) {
  const pitch = s.cell + s.gap;
  const hex = s.grid === 'hex';
  const n = hex ? 6 : 4;
  const r = (hex ? pitch / Math.sqrt(3) : pitch / Math.SQRT2) + grow;
  const off = hex ? Math.PI / 6 : Math.PI / 4;
  const pts = [];
  for (let k = 0; k < n; k++) { const a = off + (k * 2 * Math.PI) / n; pts.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]); }
  return pts;
}

// Bow-tie outline centred at the origin pointing along +x, grown by `grow` mm.
function bowtie(s, grow = 0) {
  const pitch = s.cell + s.gap;
  const a = Math.min(14, 0.22 * pitch), b = 0.62 * a, n = 0.32 * a;
  return [[-a - grow, -b - grow], [0, -n - grow], [a + grow, -b - grow], [a + grow, b + grow], [0, n + grow], [-a - grow, b + grow]];
}

const place = (pts, x, y, ang) => {
  const c = Math.cos(ang), sn = Math.sin(ang);
  return pts.map(([px, py]) => [x + px * c - py * sn, y + px * sn + py * c]);
};

// Works out tiles, screws and connectors without any solid modelling.
export function planTiles(s, layout) {
  const pieces = layout.pieces;
  if (!pieces.length) return { tiles: [], connectors: [] };
  const pitch = s.cell + s.gap;
  // a tile reaches half a cell beyond its outermost piece centres
  const halfW = pitch / 2;
  const halfH = s.grid === 'hex' ? pitch / Math.sqrt(3) : pitch / 2;
  const size = Math.min(s.tileSize, s.plateSize - 2 * MARGIN);
  const spanX = Math.max(pitch * 0.99, size - 2 * halfW);
  const spanY = Math.max(pitch * 0.85, size - 2 * halfH);
  const xs = pieces.map((p) => p.x), ys = pieces.map((p) => p.y);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  const nx = Math.max(1, Math.ceil((x1 - x0) / spanX - 1e-6));
  const ny = Math.max(1, Math.ceil((y1 - y0) / spanY - 1e-6));
  const tw = (x1 - x0) / nx || 1, th = (y1 - y0) / ny || 1;

  const byCell = new Map();
  const groups = new Map();
  for (const p of pieces) {
    const ti = Math.min(nx - 1, Math.floor((p.x - x0) / tw + 1e-9));
    const tj = Math.min(ny - 1, Math.floor((y1 - p.y) / th + 1e-9)); // row 0 at the top
    const key = tj * nx + ti;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(p);
    p.tileKey = key;
    byCell.set(p.i + ',' + p.j, p);
  }
  const keys = [...groups.keys()].sort((a, b) => a - b);
  const tiles = keys.map((key, idx) => {
    const ps = groups.get(key);
    const cx = ps.reduce((a, p) => a + p.x, 0) / ps.length;
    const cy = ps.reduce((a, p) => a + p.y, 0) / ps.length;
    return { key, n: idx + 1, pieces: ps, cx, cy, screws: [], pockets: [] };
  });
  const tileOf = new Map(tiles.map((t) => [t.key, t]));
  for (const t of tiles) for (const p of t.pieces) p.tile = t.n;

  // neighbour pairs (each once)
  const pairs = [];
  for (const p of pieces) {
    for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
      if (!di && !dj) continue;
      const q = byCell.get((p.i + di) + ',' + (p.j + dj));
      if (!q || q.n < p.n) continue;
      if (Math.hypot(q.x - p.x, q.y - p.y) > pitch * 1.05) continue;
      pairs.push([p, q]);
    }
  }

  // screws sit between two pieces of the same tile, preferring horizontal neighbours
  const d = mountDims(s);
  const headR = s.screwDiameter + 0.3;
  // with an edge cut, screws and connectors must stay clear of the cut line
  const cut = layout.cut || null;
  const screwZone = cut ? insetConvex(cut, headR + 1.5) : null;
  const inZone = (zone, x, y) => !zone || pointInPolygon(x, y, zone);
  for (const t of tiles) {
    let cand = pairs.filter(([p, q]) => p.tileKey === t.key && q.tileKey === t.key)
      .map(([p, q]) => ({ x: (p.x + q.x) / 2, y: (p.y + q.y) / 2, horiz: Math.abs(p.y - q.y) < 1e-6 }))
      .filter((c) => inZone(screwZone, c.x, c.y));
    if (cand.filter((c) => c.horiz).length >= s.screws) cand = cand.filter((c) => c.horiz);
    if (!cand.length) cand = t.pieces.map((p) => ({ x: p.x, y: p.y - s.cell * 0.3 })).filter((c) => inZone(screwZone, c.x, c.y));
    const want = Math.min(s.screws, cand.length);
    const pick = [];
    if (want === 1) {
      pick.push(cand.reduce((a, c) => (Math.hypot(c.x - t.cx, c.y - t.cy) < Math.hypot(a.x - t.cx, a.y - t.cy) ? c : a)));
    } else if (want === 2) {
      let best = null, bs = -Infinity;
      for (const a of cand) for (const b of cand) {
        if (a === b) continue;
        const score = Math.abs(a.x - b.x) - 0.7 * Math.abs(a.y - b.y) - 0.4 * Math.abs((a.y + b.y) / 2 - t.cy);
        if (score > bs) { bs = score; best = [a, b]; }
      }
      pick.push(...best);
    } else if (want >= 3) {
      const ext = t.pieces.reduce((m, p) => Math.max(m, Math.abs(p.x - t.cx), Math.abs(p.y - t.cy)), 1);
      for (const [sx, sy] of [[-1, 1], [1, 1], [-1, -1], [1, -1]]) {
        const tx = t.cx + sx * ext * 0.6, ty = t.cy + sy * ext * 0.6;
        const c = cand.filter((c) => !pick.includes(c)).reduce((a, c) => (!a || Math.hypot(c.x - tx, c.y - ty) < Math.hypot(a.x - tx, a.y - ty) ? c : a), null);
        if (c) pick.push(c);
      }
    }
    t.screws = pick.map(({ x, y }) => ({ x, y }));
  }

  // connectors: bow-ties across tile seams, `s.connectors` per pair of tiles
  const connectors = [];
  if (s.connectors > 0) {
    const seams = new Map();
    for (const [p, q] of pairs) {
      if (p.tileKey === q.tileKey) continue;
      const k = Math.min(p.tileKey, q.tileKey) + '-' + Math.max(p.tileKey, q.tileKey);
      if (!seams.has(k)) seams.set(k, []);
      seams.get(k).push([p, q]);
    }
    const shape = bowtie(s, 0.5);
    const connZone = cut ? insetConvex(cut, 1) : null;
    for (const [k, list] of seams) {
      const [ka, kb] = k.split('-').map(Number);
      const ok = list.map(([p, q]) => {
        const x = (p.x + q.x) / 2, y = (p.y + q.y) / 2, ang = Math.atan2(q.y - p.y, q.x - p.x);
        // every corner must sit over one of the two tiles, clear of screws
        const corners = place(shape, x, y, ang);
        const inside = corners.every(([cx, cy]) => {
          let best = null, bd = Infinity;
          for (const r of [p, q, ...pieces.filter((r) => Math.abs(r.x - cx) < pitch && Math.abs(r.y - cy) < pitch)]) {
            const dd = Math.hypot(r.x - cx, r.y - cy);
            if (dd < bd) { bd = dd; best = r; }
          }
          return best && (best.tileKey === ka || best.tileKey === kb) && inZone(connZone, cx, cy);
        });
        const clear = [tileOf.get(ka), tileOf.get(kb)].every((t) => t.screws.every((sc) => Math.hypot(sc.x - x, sc.y - y) > shape[2][0] + headR + 1));
        return inside && clear ? { x, y, ang, a: ka, b: kb } : null;
      }).filter(Boolean);
      if (!ok.length) continue;
      const u = [Math.cos(ok[0].ang), Math.sin(ok[0].ang)];
      ok.sort((m, n) => (m.x * -u[1] + m.y * u[0]) - (n.x * -u[1] + n.y * u[0]));
      const want = Math.min(s.connectors, ok.length);
      const used = new Set();
      for (let c = 0; c < want; c++) {
        const idx = Math.round(((c + 0.5) / want) * ok.length - 0.5);
        if (used.has(idx)) continue;
        used.add(idx);
        connectors.push(ok[idx]);
        tileOf.get(ok[idx].a).pockets.push(ok[idx]);
        tileOf.get(ok[idx].b).pockets.push(ok[idx]);
      }
    }
  }
  connectors.forEach((c, i) => { c.n = i + 1; });
  for (const p of pieces) delete p.tileKey;
  return { tiles, connectors, keyY: d.keyY, cut };
}

// Flat tile outlines (CrossSection), one per tile. Caller frees them.
export function tileSections(W, s, plan) {
  return plan.tiles.map((t) => {
    const k = scope();
    try {
      const cells = t.pieces.map((p) => cellPolygon(s, p.x, p.y, 0.02));
      let cs = k(new W.CrossSection(cells, 'Positive'));
      if (plan.cut) cs = k(cs.intersect(k(new W.CrossSection([plan.cut], 'Positive'))));
      return cs.offset(-(SEAM + 0.02), 'Miter', 2);
    } finally { k.free(); }
  });
}

// Full tile solid in panel coordinates, z = 0 at the wall.
export function tileSolid(W, s, plan, tile, section) {
  const k = scope();
  try {
    const d = mountDims(s);
    const T = s.tileThickness;
    let man = k(section.extrude(T));
    const adds = [];
    if (s.clickMount) {
      // split pin with a barb: two springy halves that click into the piece's socket.
      // Profile (radius, height) revolved around z; it starts 0.3 mm inside the tile.
      const { PIN_R: r, BARB: b, barbZ: zb, PIN_H: h } = d;
      const profile = k(new W.CrossSection([[[0, -0.3], [r, -0.3], [r, zb - b], [r + b, zb], [r - 0.25, h], [0, h]]]));
      let pin = k(profile.revolve(36));
      const slot = k(W.Manifold.cube([d.SLOT, 2 * (r + 1), h], true).translate([0, 0, 0.8 + h / 2]));
      pin = k(pin.subtract(slot));
      const key = d.hasKey ? k(W.Manifold.cylinder(d.KEY_H + 0.3, d.KEY_R, d.KEY_R - 0.2, 20).translate([0, d.keyY, -0.3])) : null;
      for (const p of tile.pieces) {
        const mp = mountPoint(s, p);
        if (!mp.socket) continue; // too little of a cut piece left: it is glued
        adds.push(k(pin.translate([p.x + mp.x, p.y + mp.y, T])));
        if (key && mp.key) adds.push(k(key.translate([p.x + mp.x, p.y + mp.y, T])));
      }
    }
    if (adds.length) man = k(man.add(k(W.Manifold.union(adds))));
    const cuts = [];
    const hole = s.screwDiameter / 2 + 0.3;
    const head = s.screwDiameter + 0.3;
    for (const sc of tile.screws) {
      cuts.push(k(W.Manifold.cylinder(T + 2, hole, hole, 32).translate([sc.x, sc.y, -1])));
      const sink = head - hole; // 90 degree countersink
      cuts.push(k(W.Manifold.cylinder(sink + 0.01, hole, head, 32).translate([sc.x, sc.y, T - sink])));
    }
    const pocketDepth = Math.min(2, T / 2);
    for (const c of tile.pockets) {
      const cs = k(new W.CrossSection([place(bowtie(s, 0.15), c.x, c.y, c.ang)], 'Positive'));
      cuts.push(k(cs.extrude(pocketDepth + 0.05).translate([0, 0, -0.05])));
    }
    // tile number on the back (wall side), readable from behind
    const whole = tile.pieces.filter((p) => !p.cut);
    const host = (whole.length ? whole : tile.pieces).reduce((a, p) => (Math.hypot(p.x - tile.cx, p.y - tile.cy) < Math.hypot(a.x - tile.cx, a.y - tile.cy) ? p : a));
    const th = Math.min(10, s.cell * 0.28);
    cuts.push(k(k(textSection(W, String(tile.n), th, true)).extrude(0.65).translate([host.x, host.y, -0.05])));
    if (cuts.length) man = k(man.subtract(k(W.Manifold.union(cuts))));
    return { mesh: fromManifold(man), volume: man.getProperties().volume };
  } finally { k.free(); }
}

// One bow-tie key (prints flat), slightly smaller than its pockets.
export function connectorSolid(W, s) {
  const k = scope();
  try {
    const h = Math.min(2, s.tileThickness / 2) - 0.2; // sits flush (slightly below) in the back pockets
    const cs = k(new W.CrossSection([bowtie(s, -0.1)], 'Positive'));
    return fromManifold(k(cs.extrude(h)));
  } finally { k.free(); }
}

export function bowtieOutline(s) { return bowtie(s, 0); }
export const TILE_MARGIN = MARGIN;
