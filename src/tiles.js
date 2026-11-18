// Modular wall tiles: the backing is split into tiles that fit the build plate.
// Each tile follows the outline of the grid cells it carries, has countersunk
// screw holes, a click pin under every piece, and bow-tie pockets on the back
// that join it to its neighbours with printed bow-tie keys.
import { mountDims, mountPoint, textSection, scope, fromManifold } from './csg.js';
import { pointInPolygon, insetConvex, edgeDistance } from './shapes.js';
import { pieceBase } from './layout.js';

const MARGIN = 6;     // mm from the plate edge
const SEAM = 0.15;    // gap on each side of a tile seam

// The grid cell a piece sits in (pitch size, so neighbouring cells touch),
// panel mm, grown by `grow` mm.
function cellPolygon(s, p, grow = 0) {
  return insetConvex(p.cell, -(s.gap / 2 + grow)).map(([x, y]) => [x + p.x, y + p.y]);
}

// Where two cells share an edge: { x, y, ang } (middle of the shared part,
// direction p -> q), or null. Works for any grid, also when the corners of
// neighbouring cells do not meet.
function sharedEdge(s, p, q) {
  const tol = 0.02 * (s.cell + s.gap);
  const A = cellPolygon(s, p), B = cellPolygon(s, q);
  const onB = (x, y) => edgeDistance(x, y, B) < tol;
  const onA = (x, y) => edgeDistance(x, y, A) < tol;
  let best = null;
  for (const [P, on] of [[A, onB], [B, onA]]) {
    for (let k = 0; k < P.length; k++) {
      const [x1, y1] = P[k], [x2, y2] = P[(k + 1) % P.length];
      const len = Math.hypot(x2 - x1, y2 - y1);
      if (len < 0.15 * (s.cell + s.gap) || !on((x1 + x2) / 2, (y1 + y2) / 2)) continue;
      // the part of this edge that lies on the other cell
      const ts = [];
      for (let i = 0; i <= 20; i++) { const t = i / 20; if (on(x1 + (x2 - x1) * t, y1 + (y2 - y1) * t)) ts.push(t); }
      const t0 = Math.min(...ts), t1 = Math.max(...ts), shared = (t1 - t0) * len;
      if (!best || shared > best.len) {
        const tm = (t0 + t1) / 2;
        best = { x: x1 + (x2 - x1) * tm, y: y1 + (y2 - y1) * tm, len: shared, nx: (y2 - y1) / len, ny: -(x2 - x1) / len };
      }
    }
  }
  if (!best) return null;
  // point the normal from p to q
  const s1 = (q.x - p.x) * best.nx + (q.y - p.y) * best.ny >= 0 ? 1 : -1;
  return { x: best.x, y: best.y, ang: Math.atan2(best.ny * s1, best.nx * s1), len: best.len };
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

// Where a wall screw can go under piece p (panel frame, relative to its centre):
// fully covered by the piece's base and its blade, so it cannot be seen, and
// clear of the click pin and key pin. On a piece too small for both, the screw
// takes the pin's place (replacesPin) and that piece is glued. null if no spot.
function screwSpot(s, p, d, headR) {
  const mp = mountPoint(s, p);
  const base = pieceBase(s, p);
  const c = Math.cos(p.theta), sn = Math.sin(p.theta);
  const foot = p.foot.map(([x, y]) => [x * c - y * sn, x * sn + y * c]);
  const covered = (x, y) =>
    pointInPolygon(x, y, foot) && edgeDistance(x, y, foot) >= headR + 0.5 &&
    (!base || (pointInPolygon(x, y, base) && edgeDistance(x, y, base) >= headR + 0.8));
  if (!mp.socket) {
    // no pin on this piece: the middle is best
    if (covered(mp.x, mp.y)) return { x: mp.x, y: mp.y, replacesPin: false };
  }
  const clear = d.PIN_R + d.BARB + headR + 1.2;
  for (const r of [clear, clear + 2, clear + 4, clear + 7]) {
    for (const deg of [-90, -60, -120, -30, -150, 0, 180, 30, 150]) {
      const a = (deg * Math.PI) / 180;
      const x = mp.x + r * Math.cos(a), y = mp.y + r * Math.sin(a);
      if (mp.key && Math.hypot(x - mp.x, y - mp.y - d.keyY) < d.KEY_R + headR + 1) continue;
      if (covered(x, y)) return { x, y, replacesPin: false };
    }
  }
  if (mp.socket && covered(mp.x, mp.y)) return { x: mp.x, y: mp.y, replacesPin: true };
  return null;
}

// Works out tiles, screws and connectors without any solid modelling.
export function planTiles(s, layout) {
  const pieces = layout.pieces;
  if (!pieces.length) return { tiles: [], connectors: [] };
  const pitch = s.cell + s.gap;
  // a tile reaches as far beyond its outermost piece centres as the cells do
  let halfW = 0, halfH = 0;
  for (const p of pieces) for (const [x, y] of p.cell) { halfW = Math.max(halfW, Math.abs(x) + s.gap / 2); halfH = Math.max(halfH, Math.abs(y) + s.gap / 2); }
  const size = Math.min(s.tileSize, s.plateSize - 2 * MARGIN);
  const spanX = Math.max(pitch * 0.99, size - 2 * halfW);
  const spanY = Math.max(pitch * 0.85, size - 2 * halfH);
  const xs = pieces.map((p) => p.x), ys = pieces.map((p) => p.y);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  const nx = Math.max(1, Math.ceil((x1 - x0) / spanX - 1e-6));
  const ny = Math.max(1, Math.ceil((y1 - y0) / spanY - 1e-6));
  const tw = (x1 - x0) / nx || 1, th = (y1 - y0) / ny || 1;

  const groups = new Map();
  for (const p of pieces) {
    const ti = Math.min(nx - 1, Math.floor((p.x - x0) / tw + 1e-9));
    const tj = Math.min(ny - 1, Math.floor((y1 - p.y) / th + 1e-9)); // row 0 at the top
    const key = tj * nx + ti;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(p);
    p.tileKey = key;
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

  // neighbour pairs that share an edge (each once), with that edge
  const pairs = [];
  const maxR = Math.max(...pieces.map((p) => p.R));
  const near = new Map();
  const bucket = 2 * maxR + pitch;
  for (const p of pieces) { const k = Math.floor(p.x / bucket) + ',' + Math.floor(p.y / bucket); if (!near.has(k)) near.set(k, []); near.get(k).push(p); }
  for (const p of pieces) {
    const bx = Math.floor(p.x / bucket), by = Math.floor(p.y / bucket);
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      for (const q of near.get((bx + dx) + ',' + (by + dy)) || []) {
        if (q.n <= p.n || Math.hypot(q.x - p.x, q.y - p.y) > p.R + q.R + s.gap + 0.5) continue;
        const edge = sharedEdge(s, p, q);
        if (edge) pairs.push([p, q, edge]);
      }
    }
  }
  const cellOf = new Map(pieces.map((p) => [p, cellPolygon(s, p)]));

  // screws sit under a piece (hidden by its blade), one per piece at most
  const d = mountDims(s);
  const headR = s.screwDiameter + 0.3;
  // with an edge cut, screws and connectors must stay clear of the cut line
  const cut = layout.cut || null;
  const screwZone = cut ? insetConvex(cut, headR + 1.5) : null;
  const inZone = (zone, x, y) => !zone || pointInPolygon(x, y, zone);
  for (const t of tiles) {
    const host = t.pieces.length > 1 ? tileHost(t) : null; // keep the tile-number piece free
    let cand = t.pieces.filter((p) => p !== host).map((p) => {
      const spot = screwSpot(s, p, d, headR);
      return spot ? { x: p.x + spot.x, y: p.y + spot.y, piece: p, replacesPin: spot.replacesPin } : null;
    }).filter((c) => c && inZone(screwZone, c.x, c.y));
    // prefer spots that keep every pin
    if (cand.filter((c) => !c.replacesPin).length >= s.screws) cand = cand.filter((c) => !c.replacesPin);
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
    t.screws = pick.map(({ x, y, piece, replacesPin }) => {
      if (replacesPin) piece.screwAtPin = true; // that piece is glued instead of clicked
      return { x, y, piece: piece.n, replacesPin };
    });
  }

  // connectors: bow-ties across tile seams, `s.connectors` per pair of tiles
  const connectors = [];
  if (s.connectors > 0) {
    const seams = new Map();
    for (const [p, q, edge] of pairs) {
      if (p.tileKey === q.tileKey) continue;
      const k = Math.min(p.tileKey, q.tileKey) + '-' + Math.max(p.tileKey, q.tileKey);
      if (!seams.has(k)) seams.set(k, []);
      seams.get(k).push([p, q, edge]);
    }
    const shape = bowtie(s, 0.5);
    const connZone = cut ? insetConvex(cut, 1) : null;
    for (const [k, list] of seams) {
      const [ka, kb] = k.split('-').map(Number);
      const ok = list.map(([p, q, edge]) => {
        const { x, y, ang } = edge;
        // every corner must sit over one of the two tiles, clear of screws
        const corners = place(shape, x, y, ang);
        const inside = corners.every(([cx, cy]) => {
          const host = [p, q, ...pieces.filter((r) => Math.abs(r.x - cx) < r.R + s.gap && Math.abs(r.y - cy) < r.R + s.gap)]
            .find((r) => pointInPolygon(cx, cy, cellOf.get(r)));
          return host && (host.tileKey === ka || host.tileKey === kb) && inZone(connZone, cx, cy);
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
      const cells = t.pieces.map((p) => cellPolygon(s, p, 0.02));
      let cs = k(new W.CrossSection(cells, 'Positive'));
      if (plan.cut) cs = k(cs.intersect(k(new W.CrossSection([plan.cut], 'Positive'))));
      return cs.offset(-(SEAM + 0.02), 'Miter', 2);
    } finally { k.free(); }
  });
}

// The piece that carries the tile number on the tile's back (kept solid)
function tileHost(tile) {
  const whole = tile.pieces.filter((p) => !p.cut);
  return (whole.length ? whole : tile.pieces).reduce((a, p) => (Math.hypot(p.x - tile.cx, p.y - tile.cy) < Math.hypot(a.x - tile.cx, a.y - tile.cy) ? p : a));
}

// Lightweight tiles: a window through the tile under each piece, leaving a rim
// around the piece, a hub for its click pin and three spokes (one through the
// key pin). Screws, connectors, glued pieces and the tile number stay solid.
// Returns a CrossSection (panel mm) the caller frees, or null.
export function tileHoles(W, s, plan, tile, section) {
  if (!s.lightweight) return null;
  const k = scope();
  try {
    const d = mountDims(s);
    const rim = s.rimWidth, spoke = s.spokeWidth;
    const host = tileHost(tile);
    let holes = null;
    for (const p of tile.pieces) {
      const mp = mountPoint(s, p);
      if (!mp.socket || p === host) continue; // glued pieces and the number host stay solid
      const base = pieceBase(s, p) || p.cell; // piece-sized cell
      const outline = k(new W.CrossSection([base.map(([x, y]) => [x + p.x, y + p.y])], 'Positive'));
      let win = k(outline.offset(-rim, 'Miter', 2));
      if (win.area() < 1) continue;
      const cx = p.x + mp.x, cy = p.y + mp.y;
      // hub around the pin, with spokes out to the rim
      let keep = k(W.CrossSection.circle(d.PIN_R + d.BARB + spoke, 32).translate([cx, cy]));
      for (const deg of [90, 210, 330]) {
        const bar = k(W.CrossSection.square([spoke, s.cell * 1.2], false).translate([-spoke / 2, 0]).rotate(deg - 90).translate([cx, cy]));
        keep = k(keep.add(bar));
      }
      if (mp.key) keep = k(keep.add(k(W.CrossSection.circle(d.KEY_R + spoke, 20).translate([cx, cy + d.keyY]))));
      win = k(win.subtract(keep));
      // only worth it if the material removed beats the extra walls printed around the window
      const T = s.tileThickness, tb = Math.min(s.topBottom, T / 2);
      let perim = 0;
      for (const loop of win.toPolygons()) {
        const pts = loop.map((q) => (Array.isArray(q) ? q : [q.x, q.y]));
        for (let i = 0; i < pts.length; i++) { const [x1, y1] = pts[i], [x2, y2] = pts[(i + 1) % pts.length]; perim += Math.hypot(x2 - x1, y2 - y1); }
      }
      const saved = win.area() * (2 * tb + (T - 2 * tb) * (s.infill / 100));
      const added = perim * T * s.wallThickness;
      if (saved <= added) continue;
      holes = holes ? k(holes.add(win)) : win;
    }
    if (!holes) return null;
    // keep material around screws and connector pockets
    const keepOut = [];
    for (const sc of tile.screws) keepOut.push(k(W.CrossSection.circle(s.screwDiameter + 0.3 + rim, 32).translate([sc.x, sc.y])));
    for (const c of tile.pockets) keepOut.push(k(new W.CrossSection([place(bowtie(s, 0.15 + rim), c.x, c.y, c.ang)], 'Positive')));
    for (const ko of keepOut) holes = k(holes.subtract(ko));
    // never break through the tile's own edge
    holes = k(holes.intersect(k(section.offset(-rim, 'Miter', 2))));
    return holes.area() > 1 ? holes.offset(0, 'Miter', 2) : null; // copy that survives free()
  } finally { k.free(); }
}

// Full tile solid in panel coordinates, z = 0 at the wall.
// holes: the tile's lightweight windows (from tileHoles) or null.
export function tileSolid(W, s, plan, tile, section, holes = undefined) {
  const k = scope();
  try {
    const d = mountDims(s);
    const T = s.tileThickness;
    let man = k(section.extrude(T));
    const win = holes === undefined ? tileHoles(W, s, plan, tile, section) : holes;
    if (win) {
      man = k(man.subtract(k(k(win.extrude(T + 2)).translate([0, 0, -1]))));
      if (holes === undefined) win.delete();
    }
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
        if (!mp.socket || p.screwAtPin) continue; // glued: too little left of a cut piece, or a screw is here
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
    const host = tileHost(tile);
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
