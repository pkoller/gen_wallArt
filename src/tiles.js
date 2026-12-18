// Modular wall tiles: the backing is split into tiles that fit the build plate.
// Each tile follows the outline of the grid cells it carries, has countersunk
// screw holes and a click pin under every piece. The tiles click into each other
// with tabs (src/joints.js). Bow-tie keys in pockets on the back are the fallback,
// for seams with no room for a tab (very small pieces) and bridges to islands.
import { mountDims, mountPoint, mountObstacles, socketTooShallow, textSection, textWidth, scope, fromManifold } from './csg.js';
import { pointInPolygon, insetConvex, edgeDistance, polygonArea, ccw } from './shapes.js';
import { pieceBase } from './layout.js';
import { SEAM, planTabs, previewTabs, tabKeepOut, jointOutline, joinTile, tabsClash, tileGroups, pinLengths, pinManifold, tabBoxes } from './joints.js';

const MARGIN = 6;     // mm from the plate edge
// Bow-tie fit: pockets are 0.15 mm larger than the bow-tie outline, keys are
// KEY_FIT smaller than the pockets on each side. 0.05 mm snaps in firmly
// (tested on 25 mm pieces; 0.1 mm and more wobble and fall out).
const POCKET_GROW = 0.15, KEY_FIT = 0.05;
// at least this much tile between two bow-tie pockets
const KEY_WALL = 1;
// Bow-tie sizes: a seam with no room for the full key gets a smaller one
export const KEY_SCALES = [1, 0.7, 0.5];

// The grid cell a piece sits in (pitch size, so neighbouring cells touch),
// panel mm, grown by `grow` mm.
function cellPolygon(s, p, grow = 0) {
  // the grid cell itself: growing the piece back by half the gap would not
  // restore corners where the gap swallowed a short edge (Voronoi), and leave holes
  const poly = p.grid ? (grow ? insetConvex(p.grid, -grow) : p.grid) : insetConvex(p.cell, -(s.gap / 2 + grow));
  return poly.map(([x, y]) => [x + p.x, y + p.y]);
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

// Keyhole for hanging the panel on one nail: the nail head goes in through the
// round opening, then the panel drops so the head slides up behind a thin lip
// on the wall side. The pocket for the head is open to the front, where the
// piece above covers it. (x, y): middle of the opening; the nail ends up at
// (x, y + LEN). Panel mm.
export const KEYHOLE = { HEAD_R: 5, SHANK_W: 4.5, LEN: 12 };
const keyholeLip = (s) => Math.min(1.6, s.tileThickness - 1.2);

// stadium (two half circles joined) around the vertical segment y0..y1
function stadium(x, y0, y1, r, n = 16) {
  const pts = [];
  for (let k = 0; k <= n; k++) { const a = (k / n) * Math.PI; pts.push([x + r * Math.cos(a), y1 + r * Math.sin(a)]); }
  for (let k = 0; k <= n; k++) { const a = Math.PI + (k / n) * Math.PI; pts.push([x + r * Math.cos(a), y0 + r * Math.sin(a)]); }
  return pts;
}

// Top-centre spot for the keyhole: as high and as central as possible, fully
// inside one tile and clear of pins, key pins, screws and connector pockets.
function placeKeyhole(s, tiles, connectors, cut) {
  const pieces = tiles.flatMap((t) => t.pieces);
  if (!pieces.length) return null;
  const pitch = s.cell + s.gap;
  const d = mountDims(s);
  const { HEAD_R, LEN } = KEYHOLE;
  const obstacles = []; // [x, y, r, piece whose click pin this is (or null)]
  for (const p of pieces) for (const o of mountObstacles(s, p)) obstacles.push([...o, p]);
  for (const t of tiles) for (const sc of t.screws) obstacles.push([sc.x, sc.y, s.screwDiameter + 0.3, null]);
  for (const c of connectors) obstacles.push([c.x, c.y, bowtie(s, POCKET_GROW, c.scale)[2][0] + 0.5, null]);
  const zone = cut ? insetConvex(cut, 2) : null;
  const cells = tiles.map((t) => t.pieces.map((p) => cellPolygon(s, p)));
  const outline = (x, y) => stadium(x, y, y + LEN, HEAD_R + 2, 8);
  const segDist = (px, py, x, y0, y1) => Math.hypot(px - x, py - Math.max(y0, Math.min(y1, py)));
  // On one nail the panel turns until its centre of mass hangs straight below
  // the nail, so the nail goes right above it (pieces and tiles, by area and height).
  let wsum = 0, mx = 0, my = 0;
  for (const p of pieces) {
    const w = polygonArea(p.cell) * (s.tileThickness + s.base + 0.3 * p.h);
    wsum += w; mx += w * p.x; my += w * p.y;
  }
  const cx = Math.round((mx / wsum) * 2) / 2;
  const top = Math.max(...pieces.map((p) => p.y + p.R));
  // hit: click pins, key pins, screws or connectors in the way (a click pin is
  // never given up for the keyhole)
  const hit = (x, y) => obstacles.some(([ox, oy, r]) => segDist(ox, oy, x, y, y + LEN) < HEAD_R + r + 1.5);
  const tileAt = (x, y) => {
    const pts = outline(x, y);
    if (zone && !pts.every(([px, py]) => pointInPolygon(px, py, zone))) return -1;
    return cells.findIndex((cs) => pts.every(([px, py]) => cs.some((c) => pointInPolygon(px, py, c))));
  };
  const ys = [];
  for (let y = top - LEN - HEAD_R; y > top - LEN - HEAD_R - 4 * pitch; y -= 1) ys.push(y);
  const found = (x, y, t) => ({ x, y, tile: tiles[t].n, nailX: x, nailY: y + LEN, offCentre: x - cx });
  const line = [cx, cx + 0.5, cx - 0.5, cx + 1, cx - 1];
  // 1. on the centre line (within 1 mm), as high as possible
  for (const x of line) for (const y of ys) {
    if (hit(x, y)) continue;
    const t = tileAt(x, y);
    if (t >= 0) return found(x, y, t);
  }
  // 2. still on the centre line, further down: the panel hangs straight as long
  // as the nail is above its centre of mass
  const low = my / wsum + pitch;
  for (let y = ys[ys.length - 1] - 1; y > low; y -= 1) for (const x of line) {
    if (hit(x, y)) continue;
    const t = tileAt(x, y);
    if (t >= 0) return found(x, y, t);
  }
  // 3. on the centre line, with the click pins in the way moved sideways inside
  // their pieces (never removed)
  const screws = tiles.flatMap((t) => t.screws);
  const headR = s.screwDiameter + 0.3;
  const pinOK = (p, shift, others) => {
    const was = mountPoint(s, p), mp = mountPoint(s, p, shift);
    if (!mp.socket || mp.key !== was.key || mp.pins.length !== was.pins.length) return false;
    // moved aside, the socket must still stay inside the blade
    if (socketTooShallow(s, p, shift) && !socketTooShallow(s, p, null)) return false;
    return mountObstacles(s, p, mp).every(([px, py, pr]) =>
      !screws.some((sc) => Math.hypot(sc.x - px, sc.y - py) < pr + headR + 1) &&
      others.every(([ox, oy, r, q]) => q === p || Math.hypot(ox - px, oy - py) >= pr + r + 1));
  };
  for (const y of [...ys, ...Array.from({ length: Math.max(0, Math.floor(ys[ys.length - 1] - 1 - low)) }, (_, i) => ys[ys.length - 1] - 1 - i)]) {
    const t = tileAt(cx, y);
    if (t < 0) continue;
    const blocking = obstacles.filter(([ox, oy, r]) => segDist(ox, oy, cx, y, y + LEN) < HEAD_R + r + 1.5);
    if (!blocking.length || blocking.some((o) => !o[3])) continue; // a screw or connector: no
    const moves = new Map();
    for (const [ox, oy, r, p] of blocking) {
      const need = HEAD_R + r + 1.6, dy = oy - Math.max(y, Math.min(y + LEN, oy));
      if (Math.abs(dy) >= need) continue;
      const dx = Math.sqrt(need * need - dy * dy) - Math.abs(ox - cx);
      const dir = ox >= cx ? 1 : -1;
      // the pin and the key pin of one piece move together: by the bigger of the two
      moves.set(p, Math.max(Math.abs(moves.get(p) || 0), dx) * dir);
    }
    let ok = true;
    for (const [p, mx] of moves) if (!pinOK(p, [mx, 0], obstacles)) { ok = false; break; }
    if (!ok) continue;
    for (const [p, mx] of moves) p.pinShift = [mx, 0];
    return found(cx, y, t);
  }
  // 4. nearest spot beside the centre line
  for (let k = 3; k <= 4 * pitch; k++) {
    const x = cx + (k & 1 ? 1 : -1) * Math.ceil(k / 2) * 0.5;
    for (const y of ys) {
      if (hit(x, y)) continue;
      const t = tileAt(x, y);
      if (t >= 0) return found(x, y, t);
    }
  }
  return null;
}

// Does piece p's cell touch the keyhole (with a rim around it)?
function aroundKeyhole(s, p, kh, tile) {
  if (!kh || kh.tile !== tile.n) return false;
  const cell = cellPolygon(s, p);
  const R = KEYHOLE.HEAD_R + s.rimWidth + 1;
  const ring = stadium(kh.x, kh.y, kh.y + KEYHOLE.LEN, R, 8);
  if (ring.some(([x, y]) => pointInPolygon(x, y, cell))) return true;
  // or the keyhole lies inside the cell, or a cell corner pokes into it
  if (pointInPolygon(kh.x, kh.y + KEYHOLE.LEN / 2, cell)) return true;
  return cell.some(([x, y]) => Math.hypot(x - kh.x, y - Math.max(kh.y, Math.min(kh.y + KEYHOLE.LEN, y))) < R);
}

// Bow-tie outline centred at the origin pointing along +x, grown by `grow` mm.
function bowtie(s, grow = 0, scale = 1) {
  const pitch = s.cell + s.gap;
  const a = Math.min(14, 0.22 * pitch) * (scale || 1), b = 0.62 * a, n = 0.32 * a;
  return [[-a - grow, -b - grow], [0, -n - grow], [a + grow, -b - grow], [a + grow, b + grow], [0, n + grow], [-a - grow, b + grow]];
}

// Do two polygons overlap (an edge crossing, or one inside the other)?
function polygonsOverlap(A, B) {
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  for (let i = 0; i < A.length; i++) {
    const a1 = A[i], a2 = A[(i + 1) % A.length];
    for (let j = 0; j < B.length; j++) {
      const b1 = B[j], b2 = B[(j + 1) % B.length];
      if (cross(a1, a2, b1) * cross(a1, a2, b2) < 0 && cross(b1, b2, a1) * cross(b1, b2, a2) < 0) return true;
    }
  }
  return pointInPolygon(A[0][0], A[0][1], B) || pointInPolygon(B[0][0], B[0][1], A);
}

// Do any two connector pockets (with a wall of KEY_WALL mm between) overlap?
// Returns the pairs of connectors that do.
export function overlappingConnectors(s, connectors) {
  const polys = connectors.map((c) => place(bowtie(s, POCKET_GROW + KEY_WALL / 2, c.scale), c.x, c.y, c.ang));
  const bad = [];
  for (let i = 0; i < polys.length; i++) for (let j = i + 1; j < polys.length; j++) {
    if (polygonsOverlap(polys[i], polys[j])) bad.push([connectors[i], connectors[j]]);
  }
  return bad;
}

const place = (pts, x, y, ang) => {
  const c = Math.cos(ang), sn = Math.sin(ang);
  return pts.map(([px, py]) => [x + px * c - py * sn, y + px * sn + py * c]);
};

// Where a wall screw can go under piece p (panel frame, relative to its centre):
// fully covered by the piece's base and its blade, so it cannot be seen, and
// clear of the click pins and key pin. null if there is no such spot (the screw
// then goes between pieces: a click pin is never given up for a screw).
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
    if (covered(mp.x, mp.y)) return { x: mp.x, y: mp.y };
  }
  const clear = d.MOAT_R + headR + 1.2;
  const obst = mountObstacles(s, { x: 0, y: 0 }, mp); // relative to the piece centre
  const free = (x, y) => obst.every(([ox, oy, r]) => Math.hypot(x - ox, y - oy) >= r + headR + 1.2);
  // two pins: between them first (on the side away from the key pin)
  if (mp.pins.length > 1 && free(mp.x - clear, mp.y) && covered(mp.x - clear, mp.y)) return { x: mp.x - clear, y: mp.y };
  // around the (lower) pin
  const [lx, ly] = mp.pins.length ? mp.pins[mp.pins.length - 1] : [mp.x, mp.y];
  for (const r of [clear, clear + 2, clear + 4, clear + 7]) {
    for (const deg of [-90, -60, -120, -30, -150, 0, 180, 30, 150]) {
      const a = (deg * Math.PI) / 180;
      const x = lx + r * Math.cos(a), y = ly + r * Math.sin(a);
      if (free(x, y) && covered(x, y)) return { x, y };
    }
  }
  return null;
}

// Works out tiles, screws and connectors without any solid modelling.
export function planTiles(s, layout) {
  const pieces = layout.pieces;
  if (!pieces.length) return { tiles: [], connectors: [] };
  for (const p of pieces) delete p.pinShift; // set again by placeKeyhole
  const pitch = s.cell + s.gap;
  // a tile reaches as far beyond its outermost piece centres as the cells do
  let halfW = 0, halfH = 0;
  for (const p of pieces) for (const [x, y] of p.cell) { halfW = Math.max(halfW, Math.abs(x) + s.gap / 2); halfH = Math.max(halfH, Math.abs(y) + s.gap / 2); }
  const frame = Math.max(0, s.frameSize || 0);
  const size = Math.min(s.tileSize, s.plateSize - 2 * MARGIN);
  // with a frame the tiles are planned a bit smaller: room for the frame bits
  // of a neighbouring square that only this tile touches
  const slack = Math.min(frame, size / 5);
  const spanX = Math.max(pitch * 0.99, size - 2 * halfW - slack);
  const spanY = Math.max(pitch * 0.85, size - 2 * halfH - slack);
  const xs = pieces.map((p) => p.x), ys = pieces.map((p) => p.y);
  // a frame widens the grid of tile squares: the outer squares hold the frame
  // and fewer pieces, so every tile with its part of the frame still fits
  const x0 = Math.min(...xs) - frame, x1 = Math.max(...xs) + frame, y0 = Math.min(...ys) - frame, y1 = Math.max(...ys) + frame;
  let nx = Math.max(1, Math.ceil((x1 - x0) / spanX - 1e-6));
  // with a keyhole: an odd number of tile columns, so one tile sits on the centre line
  if (s.keyhole && nx % 2 === 0) nx += 1;
  const ny = Math.max(1, Math.ceil((y1 - y0) / spanY - 1e-6));
  const tw = (x1 - x0) / nx || 1, th = (y1 - y0) / ny || 1;

  const rectKey = (p) => {
    const ti = Math.min(nx - 1, Math.floor((p.x - x0) / tw + 1e-9));
    const tj = Math.min(ny - 1, Math.floor((y1 - p.y) / th + 1e-9)); // row 0 at the top
    return tj * nx + ti;
  };
  for (const p of pieces) p.tileKey = rectKey(p);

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

  // The backing is always one piece: groups of pieces that share no edge with
  // the rest (islands along an outline, cells that only meet at a corner) are
  // joined to the nearest piece by a bridge of tile. A small island moves onto
  // that piece's tile; a big one keeps its tiles and gets a bow-tie key across
  // the bridge.
  const bridges = bridgeIslands(s, pieces, pairs, cellOf);
  const maxTile = s.plateSize - 2 * MARGIN - (frame ? Math.min(2 * frame, (s.plateSize - 2 * MARGIN) / 2) : 0);
  for (const b of bridges) {
    if (b.p.tileKey === b.q.tileKey) continue;
    const island = b.island;
    const was = island.map((r) => r.tileKey);
    if (island.length <= 6) {
      island.forEach((r) => { r.tileKey = b.p.tileKey; });
      // the tile must still fit on the build plate
      const mine = pieces.filter((r) => r.tileKey === b.p.tileKey).flatMap((r) => cellOf.get(r));
      mine.push(...b.poly);
      const xs2 = mine.map((v) => v[0]), ys2 = mine.map((v) => v[1]);
      if (Math.max(...xs2) - Math.min(...xs2) <= maxTile && Math.max(...ys2) - Math.min(...ys2) <= maxTile) continue;
      island.forEach((r, i) => { r.tileKey = was[i]; });
    }
    b.key = true; // a bow-tie across the bridge's end
  }
  // each tile is one connected piece too: a tile's square of the grid that
  // catches two separate groups of pieces becomes two tiles
  const link = new Map(pieces.map((p) => [p, []]));
  for (const [p, q] of pairs) if (p.tileKey === q.tileKey) { link.get(p).push(q); link.get(q).push(p); }
  for (const b of bridges) if (b.p.tileKey === b.q.tileKey) { link.get(b.p).push(b.q); link.get(b.q).push(b.p); }
  const groups = new Map();
  const seen = new Set();
  for (const p of [...pieces].sort((a, b) => a.tileKey - b.tileKey || a.n - b.n)) {
    if (seen.has(p)) continue;
    let part = 0;
    while (groups.has(p.tileKey * 1000 + part)) part++;
    const key = p.tileKey * 1000 + part, list = [];
    const stack = [p]; seen.add(p);
    while (stack.length) {
      const r = stack.pop(); list.push(r);
      for (const q of link.get(r)) if (!seen.has(q)) { seen.add(q); stack.push(q); }
    }
    groups.set(key, list);
  }
  for (const [key, list] of groups) for (const p of list) p.tileKey = key;
  // A part of a tile that no bow-tie can join to the rest (its seams too short,
  // e.g. one small piece) becomes part of a neighbouring tile, as long as that
  // still fits on the build plate. Splinters of one or two pieces always do.
  const drop = new Set(mergeLooseTiles(s, pieces, pairs, bridges, groups, cellOf, maxTile));
  if (drop.size) {
    for (const [key, list] of [...groups]) { const keep = list.filter((p) => !drop.has(p)); if (keep.length) groups.set(key, keep); else groups.delete(key); }
    for (let i = pieces.length - 1; i >= 0; i--) if (drop.has(pieces[i])) pieces.splice(i, 1); // layout.pieces itself
    for (let i = pairs.length - 1; i >= 0; i--) if (drop.has(pairs[i][0]) || drop.has(pairs[i][1])) pairs.splice(i, 1);
    for (let i = bridges.length - 1; i >= 0; i--) if (drop.has(bridges[i].p) || drop.has(bridges[i].q)) bridges.splice(i, 1);
    pieces.forEach((p, k) => { p.n = k + 1; });
  }
  const keys = [...groups.keys()].sort((a, b) => a - b);
  const tiles = keys.map((key, idx) => {
    const ps = groups.get(key);
    const cx = ps.reduce((a, p) => a + p.x, 0) / ps.length;
    const cy = ps.reduce((a, p) => a + p.y, 0) / ps.length;
    return { key, n: idx + 1, pieces: ps, cx, cy, screws: [], pockets: [], bridges: [] };
  });
  const tileOf = new Map(tiles.map((t) => [t.key, t]));
  for (const t of tiles) for (const p of t.pieces) p.tile = t.n;
  for (const b of bridges) {
    const ta = tileOf.get(b.p.tileKey), tb = tileOf.get(b.q.tileKey);
    ta.bridges.push(b.poly);
    b.tile = ta.n;
    if (ta !== tb) b.joint = { x: b.end[0], y: b.end[1], ang: b.ang, a: ta.key, b: tb.key, scale: b.q.size >= 0.8 * s.cell ? 1 : 0.7 };
  }

  // screws sit under a piece (hidden by its blade), one per piece at most. A piece
  // too small for a hidden screw beside its click pin gets one between pieces
  // instead (on a cell edge or corner): every click pin stays.
  const d = mountDims(s);
  const headR = s.screwDiameter + 0.3;
  // with an edge cut, screws and connectors must stay clear of the cut line
  const cut = layout.cut || null;
  const screwZone = cut ? insetConvex(cut, headR + 1.5) : null;
  const inZone = (zone, x, y) => !zone || pointInPolygon(x, y, zone);
  for (const t of tiles) {
    const host = t.pieces.length > 1 ? tileHost(t) : null; // keep the tile-number piece free
    const pins = [];
    for (const p of t.pieces) pins.push(...mountObstacles(s, p));
    const tileCells = t.pieces.map((p) => cellOf.get(p));
    const onTile = (x, y) => {
      for (let k = 0; k < 12; k++) {
        const a = (k * Math.PI) / 6, r = headR + 2;
        if (!tileCells.some((c) => pointInPolygon(x + r * Math.cos(a), y + r * Math.sin(a), c))) return false;
      }
      return true;
    };
    const clearOfPins = (x, y) => pins.every(([ox, oy, r]) => Math.hypot(x - ox, y - oy) >= r + headR + 1);
    const between = (p) => {
      const cell = cellOf.get(p), n = cell.length, spots = [];
      for (let i = 0; i < n; i++) { const [ax, ay] = cell[i], [bx, by] = cell[(i + 1) % n]; spots.push([(ax + bx) / 2, (ay + by) / 2]); }
      spots.push(...cell, ...cell.map(([x, y]) => [(x + p.x) / 2, (y + p.y) / 2]));
      const ok = spots.find(([x, y]) => onTile(x, y) && clearOfPins(x, y) && inZone(screwZone, x, y));
      return ok ? { x: ok[0], y: ok[1], piece: p, hidden: false } : null;
    };
    let cand = t.pieces.filter((p) => p !== host).map((p) => {
      const spot = screwSpot(s, p, d, headR);
      return spot ? { x: p.x + spot.x, y: p.y + spot.y, piece: p, hidden: true } : between(p);
    }).filter((c) => c && inZone(screwZone, c.x, c.y));
    cand.sort((a, b) => b.hidden - a.hidden); // hidden ones win a shared spot
    // no two screws on the same spot (neighbours share edges and corners)
    cand = cand.filter((c, i) => !cand.slice(0, i).some((o) => Math.hypot(o.x - c.x, o.y - c.y) < 2 * headR + 2));
    // prefer hidden spots under a blade
    if (cand.filter((c) => c.hidden).length >= s.screws) cand = cand.filter((c) => c.hidden);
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
    t.screws = pick.map(({ x, y, piece, hidden }) => ({ x, y, piece: piece.n, hidden }));
  }

  // connectors: bow-ties across tile seams, `s.connectors` per pair of tiles.
  // Two pockets must never overlap (near a corner where three tiles meet, the
  // keys of two seams can land on top of each other and neither would click in).
  const connectors = [];
  const taken = []; // pocket outlines (with a wall between) of the keys placed so far
  const outlineOf = (c) => place(bowtie(s, POCKET_GROW + KEY_WALL / 2, c.scale), c.x, c.y, c.ang);
  const clash = (c) => { const o = outlineOf(c); return taken.some((t) => polygonsOverlap(o, t)); };
  const take = (c) => { taken.push(outlineOf(c)); };
  // the bow-ties across bridges cannot move: they go first
  for (const b of bridges) if (b.joint) take(b.joint);
  if (s.connectors > 0) {
    const seams = new Map();
    for (const [p, q, edge] of pairs) {
      if (p.tileKey === q.tileKey) continue;
      const k = Math.min(p.tileKey, q.tileKey) + '-' + Math.max(p.tileKey, q.tileKey);
      if (!seams.has(k)) seams.set(k, []);
      seams.get(k).push([p, q, edge]);
    }
    const connZone = cut ? insetConvex(cut, 1) : null;
    // seams with the fewest spots choose first
    const order = new Map([...seams.keys()].map((k, i) => [k, i]));
    for (const [k, list] of [...seams].sort((m, n) => m[1].length - n[1].length)) {
      const [ka, kb] = k.split('-').map(Number);
      // every corner must sit over one of the two tiles, clear of screws and of
      // the other keys; the biggest key that fits somewhere on the seam
      // A pocket under a click pin's moat would make that moat shallower and the
      // pin shorter (it would click differently): keys stay clear of every moat,
      // a smaller key if need be; only a seam with no such spot at all keeps one
      // under a moat (the tiles must hold together)
      const moats = s.clickMount ? [tileOf.get(ka), tileOf.get(kb)].flatMap((t) => t.pieces.flatMap((p) => mountPoint(s, p).pins.map(([px, py]) => [p.x + px, p.y + py]))) : [];
      const mr = mountDims(s).MOAT_R;
      const clearOfMoats = (c) => {
        if (!moats.length) return true;
        const poly = place(bowtie(s, POCKET_GROW, c.scale), c.x, c.y, c.ang);
        return moats.every(([x, y]) => !pointInPolygon(x, y, poly) && edgeDistance(x, y, poly) >= mr + 1);
      };
      // Biggest keys first; if a size has fewer free spots than wanted, the
      // rest is filled with smaller keys. Only when no size has a spot clear of
      // the moats does the seam take one under a moat.
      const picked = [];
      let fallback = false;
      for (const [sc, strict] of [...KEY_SCALES.map((x) => [x, true]), ...KEY_SCALES.map((x) => [x, false])]) {
        if (picked.length >= s.connectors) break;
        if (!strict && (picked.length || !moats.length)) break;
        const shape = bowtie(s, 0.5, sc);
        const fits = list.filter(([p, q, edge]) => keyFits(s, shape, p, q, edge, ka, kb, pieces, cellOf, connZone))
          .map(([, , { x, y, ang }]) => ({ x, y, ang, a: ka, b: kb, scale: sc }))
          .filter((c) => !clash(c) && (!strict || clearOfMoats(c)));
        if (!fits.length) continue;
        const reach = shape[2][0] + headR + 1;
        const free = (c) => (t) => t.screws.every((x) => Math.hypot(x.x - c.x, x.y - c.y) > reach);
        let ok = fits.filter((c) => [tileOf.get(ka), tileOf.get(kb)].every(free(c)));
        if (!ok.length) {
          if (picked.length) continue;
          // only screws in the way: the seam keeps its key, the screw goes (the tiles must hold together)
          const c = fits[Math.floor(fits.length / 2)];
          for (const t of [tileOf.get(ka), tileOf.get(kb)]) t.screws = t.screws.filter((x) => Math.hypot(x.x - c.x, x.y - c.y) > reach);
          ok = [c];
        }
        if (!strict) fallback = true;
        const u = [Math.cos(ok[0].ang), Math.sin(ok[0].ang)];
        ok.sort((m, n) => (m.x * -u[1] + m.y * u[0]) - (n.x * -u[1] + n.y * u[0]));
        const want = Math.min(s.connectors - picked.length, ok.length);
        const used = new Set();
        for (let c = 0; c < want; c++) {
          // evenly spread along the seam; a spot next to a key already placed
          // (on this seam or another) gives way to the nearest free one
          const idx0 = Math.round(((c + 0.5) / want) * ok.length - 0.5);
          const idx = ok.map((_, i) => i).sort((m, n) => Math.abs(m - idx0) - Math.abs(n - idx0))
            .find((i) => !used.has(i) && !clash(ok[i]));
          if (idx === undefined) break;
          used.add(idx);
          take(ok[idx]);
          picked.push(ok[idx]);
        }
      }
      if (fallback) console.warn(`seam ${k}: a connector sits under a click pin (no other spot)`);
      // numbered along the seam
      if (picked.length) {
        const u = [Math.cos(picked[0].ang), Math.sin(picked[0].ang)];
        picked.sort((m, n) => (m.x * -u[1] + m.y * u[0]) - (n.x * -u[1] + n.y * u[0]));
        picked.forEach((c, idx) => connectors.push({ ...c, seam: order.get(k), idx }));
      }
    }
    // numbered seam by seam, along each seam, as before
    connectors.sort((m, n) => m.seam - n.seam || m.idx - n.idx);
    for (const c of connectors) {
      delete c.seam; delete c.idx;
      tileOf.get(c.a).pockets.push(c);
      tileOf.get(c.b).pockets.push(c);
    }
  }
  // a bow-tie across every bridge that ends on another tile (even with
  // connectors switched off: without it that part would hang on its own)
  for (const b of bridges) if (b.joint) {
    connectors.push(b.joint);
    tileOf.get(b.joint.a).pockets.push(b.joint);
    tileOf.get(b.joint.b).pockets.push(b.joint);
  }
  connectors.forEach((c, i) => { c.n = i + 1; c.ta = tileOf.get(c.a).n; c.tb = tileOf.get(c.b).n; }); // ta, tb: the two tiles' numbers
  // check: no two pockets overlap (they would not click in)
  for (const [m, n] of overlappingConnectors(s, connectors)) console.warn(`connectors ${m.n} and ${n.n} overlap`);
  for (const p of pieces) delete p.tileKey;
  const keyhole = s.keyhole ? placeKeyhole(s, tiles, connectors, cut) : null;
  // the grid of tile squares (the frame is shared out along it); each tile's square
  const grid = { x0, y1, tw, th, nx, ny };
  for (const t of tiles) t.square = Math.floor(t.key / 1000);
  return { tiles, connectors, keyY: d.keyY, cut, keyhole, bridges, grid };
}

// Does a bow-tie (shape) fit across the shared edge of p and q, every corner
// over a cell of tile ka or kb (and inside the cut line, if any)?
// The piece whose cell holds a point does not change while tiles are merged,
// so it is looked up once per edge and corner (this was most of the planning time).
const hostCache = new WeakMap(); // edge -> Map("x,y" -> piece | null)
function keyFits(s, shape, p, q, edge, ka, kb, pieces, cellOf, zone) {
  let hosts = hostCache.get(edge);
  if (!hosts) hostCache.set(edge, (hosts = new Map()));
  return place(shape, edge.x, edge.y, edge.ang).every(([cx, cy]) => {
    const at = cx.toFixed(4) + ',' + cy.toFixed(4);
    let host = hosts.get(at);
    if (host === undefined) {
      host = [p, q].find((r) => pointInPolygon(cx, cy, cellOf.get(r)))
        || pieces.find((r) => Math.abs(r.x - cx) < r.R + s.gap && Math.abs(r.y - cy) < r.R + s.gap && pointInPolygon(cx, cy, cellOf.get(r)))
        || null;
      hosts.set(at, host);
    }
    return host && (host.tileKey === ka || host.tileKey === kb) && (!zone || pointInPolygon(cx, cy, zone));
  });
}

// Merges tile parts (groups: key -> pieces, p.tileKey) until every tile can be
// keyed to the others: seams with room for a bow-tie and bridges join tiles.
// Without connectors any shared edge counts (the tiles are screwed on one by one).
function mergeLooseTiles(s, pieces, pairs, bridges, groups, cellOf, maxTile) {
  const shapes = KEY_SCALES.map((k) => bowtie(s, 0.5, k));
  const zone = null;
  const fitsPlate = (list) => {
    const pts = list.flatMap((r) => cellOf.get(r));
    for (const b of bridges) if (list.includes(b.p) && list.includes(b.q)) pts.push(...b.poly);
    const xs = pts.map((v) => v[0]), ys = pts.map((v) => v[1]);
    return Math.max(...xs) - Math.min(...xs) <= maxTile && Math.max(...ys) - Math.min(...ys) <= maxTile;
  };
  const merge = (from, to) => {
    const a = groups.get(from), b = groups.get(to);
    if (!fitsPlate([...a, ...b])) return false;
    for (const p of a) p.tileKey = to;
    b.push(...a);
    groups.delete(from);
    return true;
  };
  // one piece over to the neighbouring tile, if that still fits on the plate
  // and what stays behind is still one piece
  const moved = new Set();
  const move = (r, to) => {
    const from = r.tileKey, rest = groups.get(from).filter((x) => x !== r);
    if (!rest.length || !fitsPlate([...groups.get(to), r])) return false;
    const inRest = new Set(rest), seen = new Set([rest[0]]), stack = [rest[0]];
    const step = (a, b) => { if (inRest.has(b) && !seen.has(b)) { seen.add(b); stack.push(b); } };
    while (stack.length) {
      const x = stack.pop();
      for (const [a, b] of pairs) { if (a === x) step(a, b); else if (b === x) step(b, a); }
      for (const bb of bridges) { if (bb.p === x) step(x, bb.q); else if (bb.q === x) step(x, bb.p); }
    }
    if (seen.size !== rest.length) return false;
    groups.set(from, rest);
    groups.get(to).push(r);
    r.tileKey = to;
    moved.add(r);
    return true;
  };
  // neighbouring tiles: [key, key, keyable]
  const links = () => {
    const out = [];
    for (const [p, q, edge] of pairs) {
      if (p.tileKey === q.tileKey) continue;
      out.push([p.tileKey, q.tileKey, s.connectors === 0 || shapes.some((sh) => keyFits(s, sh, p, q, edge, p.tileKey, q.tileKey, pieces, cellOf, zone))]);
    }
    for (const b of bridges) if (b.p.tileKey !== b.q.tileKey) out.push([b.p.tileKey, b.q.tileKey, true]);
    return out;
  };
  // splinters first
  for (const [key, list] of [...groups]) {
    if (list.length > 2 || !groups.has(key)) continue;
    const count = new Map();
    for (const [a, b] of links()) {
      if (a === key && b !== key) count.set(b, (count.get(b) || 0) + 1);
      if (b === key && a !== key) count.set(a, (count.get(a) || 0) + 1);
    }
    for (const [to] of [...count].sort((m, n) => n[1] - m[1])) if (merge(key, to)) break;
  }
  for (let round = 0; round < 200; round++) {
    const L = links();
    const par = new Map([...groups.keys()].map((k) => [k, k]));
    const find = (k) => (par.get(k) === k ? k : find(par.get(k)));
    for (const [a, b, keyable] of L) if (keyable) par.set(find(a), find(b));
    const size = new Map();
    for (const [k, list] of groups) size.set(find(k), (size.get(find(k)) || 0) + list.length);
    if (size.size < 2) return [];
    // the smallest loose part joins a neighbouring tile of another part
    const order = [...size].sort((m, n) => m[1] - n[1]).map(([k]) => k);
    let done = false;
    for (const root of order) {
      for (const [a, b] of L) {
        const [from, to] = find(a) === root && find(b) !== root ? [a, b] : find(b) === root && find(a) !== root ? [b, a] : [null];
        if (from !== null && merge(from, to)) { done = true; break; }
      }
      if (done) break;
    }
    // too big to merge: the seam moves instead, one piece at a time, until a key fits
    if (!done) {
      for (const root of order) {
        for (const [p, q] of pairs) {
          const [r, to] = find(p.tileKey) === root && find(q.tileKey) !== root ? [p, q.tileKey]
            : find(q.tileKey) === root && find(p.tileKey) !== root ? [q, p.tileKey] : [null];
          if (r && !moved.has(r) && move(r, to)) { done = true; break; }
          // or the other way: a piece of the neighbour joins the loose tile
          const [r2, to2] = r === p ? [q, p.tileKey] : r === q ? [p, q.tileKey] : [null];
          if (r2 && !moved.has(r2) && move(r2, to2)) { done = true; break; }
        }
        if (done) break;
      }
    }
    if (!done) {
      // nothing fits on the plate: a loose splinter of one or two pieces (a lone
      // small piece at a tip of the outline) leaves the design; bigger parts stay
      const main = [...size].sort((m, n) => n[1] - m[1])[0][0];
      return [...groups].filter(([k]) => find(k) !== main && size.get(find(k)) <= 2).flatMap(([, list]) => list);
    }
  }
  return [];
}

// Nearest points of two polygons: { d, P (on A), Q (on B) }
function closestPoints(A, B) {
  const onSeg = (px, py, [ax, ay], [bx, by]) => {
    const dx = bx - ax, dy = by - ay;
    const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy || 1)));
    return [ax + t * dx, ay + t * dy];
  };
  let best = { d: Infinity };
  for (const [X, Y, flip] of [[A, B, false], [B, A, true]]) {
    for (const v of X) for (let k = 0; k < Y.length; k++) {
      const q = onSeg(v[0], v[1], Y[k], Y[(k + 1) % Y.length]);
      const dd = Math.hypot(q[0] - v[0], q[1] - v[1]);
      if (dd < best.d) best = flip ? { d: dd, P: q, Q: v } : { d: dd, P: v, Q: q };
    }
  }
  return best;
}

// Bridges that join every group of pieces to the rest (Prim: the biggest group
// first, then each time the group nearest to what is joined already).
// Each: { p (joined side), q (island side), island (q's group), poly, end, ang }.
function bridgeIslands(s, pieces, pairs, cellOf) {
  const nb = new Map(pieces.map((p) => [p, []]));
  for (const [p, q] of pairs) { nb.get(p).push(q); nb.get(q).push(p); }
  const groupOf = new Map(), groups = [];
  for (const p of pieces) {
    if (groupOf.has(p)) continue;
    const g = [], stack = [p];
    groupOf.set(p, groups.length);
    while (stack.length) {
      const r = stack.pop(); g.push(r);
      for (const q of nb.get(r)) if (!groupOf.has(q)) { groupOf.set(q, groups.length); stack.push(q); }
    }
    groups.push(g);
  }
  if (groups.length < 2) return [];
  const pitch = s.cell + s.gap;
  const w = Math.max(12, Math.min(22, 0.45 * pitch)); // bridge width, mm
  const bt = bowtie(s, POCKET_GROW)[2][0];            // half length of a bow-tie pocket
  const joined = new Set([groups.reduce((a, g, i) => (g.length > groups[a].length ? i : a), 0)]);
  const out = [];
  while (joined.size < groups.length) {
    let best = null;
    for (let gi = 0; gi < groups.length; gi++) {
      if (joined.has(gi)) continue;
      for (const q of groups[gi]) {
        for (const p of pieces) {
          if (!joined.has(groupOf.get(p))) continue;
          if (best && Math.hypot(p.x - q.x, p.y - q.y) - p.R - q.R - s.gap > best.d) continue;
          const c = closestPoints(cellOf.get(p), cellOf.get(q));
          if (!best || c.d < best.d) best = { ...c, p, q, gi };
        }
      }
    }
    joined.add(best.gi);
    const { p, q, P, Q } = best;
    let ux = Q[0] - P[0], uy = Q[1] - P[1], L = Math.hypot(ux, uy);
    if (L < 0.5) { ux = q.x - p.x; uy = q.y - p.y; L = Math.hypot(ux, uy); ux /= L; uy /= L; L = 0; }
    else { ux /= L; uy /= L; }
    // from well inside p's cell (room for a bow-tie pocket) to a little inside q's
    const back = Math.max(3, bt + 4 - L);
    const A = [P[0] - ux * back, P[1] - uy * back], B = [Q[0] + ux * 3, Q[1] + uy * 3];
    const h = w / 2, nx = -uy * h, ny = ux * h;
    out.push({
      p, q, island: groups[best.gi],
      poly: ccw([[A[0] + nx, A[1] + ny], [B[0] + nx, B[1] + ny], [B[0] - nx, B[1] - ny], [A[0] - nx, A[1] - ny]]),
      end: Q, ang: Math.atan2(uy, ux),
    });
  }
  return out;
}

// Flat tile outlines (CrossSection), one per tile, with the click-in tabs as plain
// boxes (tileSolid makes the exact shape). Caller frees them. Also finds the tabs:
// plan.tabs, and leaves plan.connectors (bow-ties) only where they are needed.
export function tileSections(W, s, plan) {
  const sections = plainSections(W, s, plan);
  planTabs(W, s, plan, sections, s.plateSize - 2 * MARGIN);
  if (!plan.outlines) return sections;
  keepBowties(s, plan);
  return previewTabs(W, plan, sections);
}

// Bow-ties stay on a seam without a tab, if it is long or holds parts of the panel
// together that nothing else joins.
function keepBowties(s, plan) {
  const planned = plan.connectors, seamOf = (c) => plan.seams.find((q) => (q.a === c.ta && q.b === c.tb) || (q.a === c.tb && q.b === c.ta));
  const free = planned.filter((c) => {
    const pocket = place(bowtie(s, POCKET_GROW + KEY_WALL, c.scale), c.x, c.y, c.ang);
    return !plan.tabs.some((t) => Math.hypot(t.x - c.x, t.y - c.y) < 60 && tabsClash(t, pocket));
  });
  plan.connectors = free.filter((c) => { const q = seamOf(c); return q && !q.tabs && q.length > 35; });
  for (const c of free) {
    if (plan.connectors.includes(c)) continue;
    const group = tileGroups(plan).find((g) => g.includes(c.ta));
    if (!group.includes(c.tb)) plan.connectors.push(...free.filter((d) => !plan.connectors.includes(d) && ((d.ta === c.ta && d.tb === c.tb) || (d.ta === c.tb && d.tb === c.ta))));
  }
  plan.connectors = planned.filter((c) => plan.connectors.includes(c));
  plan.connectors.forEach((c, i) => { c.n = i + 1; });
  for (const t of plan.tiles) t.pockets = t.pockets.filter((c) => plan.connectors.includes(c));
}

function plainSections(W, s, plan) {
  const frame = Math.max(0, s.frameSize || 0);
  const limit = s.plateSize - 2 * MARGIN; // a tile must fit on the build plate
  const bases = plan.tiles.map((t) => {
    const k = scope();
    try {
      const cells = t.pieces.map((p) => cellPolygon(s, p, 0.02));
      let cs = k(new W.CrossSection([...cells, ...(t.bridges || [])], 'Positive'));
      if (t.bridges?.length) {
        // a bridge stops at the cells of other tiles (their seam comes from the offset below)
        const box = t.bridges.flat();
        const bx0 = Math.min(...box.map((v) => v[0])) - 2 * s.cell, bx1 = Math.max(...box.map((v) => v[0])) + 2 * s.cell;
        const by0 = Math.min(...box.map((v) => v[1])) - 2 * s.cell, by1 = Math.max(...box.map((v) => v[1])) + 2 * s.cell;
        const others = plan.tiles.filter((o) => o !== t).flatMap((o) => o.pieces)
          .filter((p) => p.x > bx0 && p.x < bx1 && p.y > by0 && p.y < by1).map((p) => cellPolygon(s, p, 0.02));
        if (others.length) cs = k(cs.subtract(k(new W.CrossSection(others, 'Positive'))));
      }
      if (plan.cut) cs = k(cs.intersect(k(new W.CrossSection([plan.cut], 'Positive'))));
      // close hairline gaps between cells that count as neighbours (cells of
      // mixed sizes do not always meet exactly): the tile stays one piece
      const close = 0.012 * (s.cell + s.gap) + 0.3;
      return k(cs.offset(close, 'Miter', 2)).offset(-close, 'Miter', 2);
    } finally { k.free(); }
  });
  if (frame > 0 && bases.length) {
    // Frame: the backing grows `frame` mm past the outer pieces all round, and
    // the tiles along the outline share it out (a seam runs across it where
    // two tiles meet).
    const k = scope();
    try {
      const whole = k(W.CrossSection.union(bases));
      // the outer edge smoothed over the notches between the outer pieces
      const r = 0.5 * (s.cell + s.gap);
      const outer = k(k(whole.offset(frame + r, 'Round', 2, 64)).offset(-r, 'Round', 2, 64));
      const ring = k(outer.subtract(whole));
      // The ring is cut along the grid of tile squares, so a tile gets the frame
      // in its own square and still fits on the build plate. Each bit of ring
      // goes to the tile of its square if it touches that tile, else to a tile
      // it touches (cells or frame already given out); bits that touch none yet
      // wait for the next round.
      const g = plan.grid;
      const bits = [];
      for (let tj = 0; tj < g.ny; tj++) for (let ti = 0; ti < g.nx; ti++) {
        // the outer squares reach on outwards (the ring may stick out of the grid)
        const gx0 = ti <= 0 ? -1e5 : g.x0 + ti * g.tw, gx1 = ti >= g.nx - 1 ? 1e5 : g.x0 + (ti + 1) * g.tw;
        const gy1 = tj <= 0 ? 1e5 : g.y1 - tj * g.th, gy0 = tj >= g.ny - 1 ? -1e5 : g.y1 - (tj + 1) * g.th;
        const sq = k(k(W.CrossSection.square([gx1 - gx0, gy1 - gy0])).translate([gx0, gy0]));
        for (const part of k(ring.intersect(sq)).decompose()) {
          k(part);
          if (part.area() > 0.5) bits.push({ part, square: tj * g.nx + ti });
        }
      }
      const fits = (cs, part) => {
        const b = k(cs.add(part)).bounds();
        return b.max[0] - b.min[0] <= limit + 0.5 && b.max[1] - b.min[1] <= limit + 0.5;
      };
      // shares an edge (at least ~5 mm), not just a corner: the tile stays one piece
      const contact = (cs, part) => k(k(cs.offset(0.6, 'Miter', 2)).intersect(part)).area();
      const touches = (cs, part) => contact(cs, part) > 3;
      // a bit too big for every tile it touches is halved across its longer side
      const halve = (bit) => {
        const bb = bit.part.bounds(), w = bb.max[0] - bb.min[0], h = bb.max[1] - bb.min[1];
        const cut = w >= h
          ? [[bb.min[0] - 1, bb.min[1] - 1, bb.min[0] + w / 2, bb.max[1] + 1], [bb.min[0] + w / 2, bb.min[1] - 1, bb.max[0] + 1, bb.max[1] + 1]]
          : [[bb.min[0] - 1, bb.min[1] - 1, bb.max[0] + 1, bb.min[1] + h / 2], [bb.min[0] - 1, bb.min[1] + h / 2, bb.max[0] + 1, bb.max[1] + 1]];
        return cut.flatMap(([ax, ay, bx, by]) => k(bit.part.intersect(k(k(W.CrossSection.square([bx - ax, by - ay])).translate([ax, ay])))).decompose()
          .map((p) => ({ part: k(p), square: bit.square })).filter((p) => p.part.area() > 0.5));
      };
      let left = bits;
      for (let round = 0; round < 24 && left.length; round++) {
        const next = [];
        for (const bit of left) {
          const cands = bases.map((cs, i) => i).filter((i) => touches(bases[i], bit.part));
          // own square first, then the tile it shares the longest edge with
          cands.sort((a, b) => (plan.tiles[b].square === bit.square) - (plan.tiles[a].square === bit.square)
            || contact(bases[b], bit.part) - contact(bases[a], bit.part));
          let i = cands.find((c) => fits(bases[c], bit.part));
          if (i === undefined && round >= 22 && cands.length) {
            // last resort: cut the bit back to what still fits on the build
            // plate with a tile it touches (the frame gets narrower there)
            let best = null;
            for (const c of cands) {
              const b = bases[c].bounds();
              const bx0 = b.max[0] - limit, by0 = b.max[1] - limit;
              const box = k(k(W.CrossSection.square([b.min[0] + limit - bx0, b.min[1] + limit - by0])).translate([bx0, by0]));
              const part = k(bit.part.intersect(box));
              if (!best || part.area() > best.part.area()) best = { c, part };
            }
            if (best.part.area() > 0.5) bit.part = best.part, i = best.c;
            else continue; // nothing fits: this bit stays off
          }
          if (i === undefined) {
            const bb = bit.part.bounds();
            // touching tiles but none has room: in halves (not too small)
            if (round >= 1 && Math.max(bb.max[0] - bb.min[0], bb.max[1] - bb.min[1]) > 8) next.push(...halve(bit));
            else next.push(bit);
            continue;
          }
          const grown = bases[i].add(bit.part);
          bases[i].delete();
          bases[i] = grown;
        }
        left = next;
      }
    } finally { k.free(); }
  }
  const out = bases.map((cs) => cs.offset(-SEAM, 'Miter', 2));
  if (frame > 0) {
    // a frame bit that ended up hanging on its tile by a thread (lost at the
    // seam offset) goes to a neighbour it shares an edge with
    const k = scope();
    try {
      for (let pass = 0; pass < 3; pass++) {
        let moved = false;
        out.forEach((cs, i) => {
          const parts = cs.decompose().map((p) => k(p)).filter((p) => p.area() > 0.5);
          if (parts.length < 2) return;
          parts.sort((a, b) => b.area() - a.area());
          for (const bit of parts.slice(1)) {
            const grown = k(bit.offset(SEAM + 0.6, 'Miter', 2));
            // the bit as it was before the seam offset moves over (outlines kept
            // in step), to a neighbour that still fits on the build plate; with
            // none, the loose bit is left off
            const nb = k(bases[i].intersect(k(bit.offset(SEAM + 0.03, 'Miter', 2))));
            // (and where it really joins on: that tile stays one piece)
            const j = out.findIndex((o, n) => n !== i && k(o.intersect(grown)).area() > 3 && (() => {
              const both = k(bases[n].add(nb)), b = both.bounds();
              if (b.max[0] - b.min[0] > limit + 0.5 || b.max[1] - b.min[1] > limit + 0.5) return false;
              const whole = (c) => k(c.offset(-SEAM, 'Miter', 2)).decompose().map((p) => k(p)).filter((p) => p.area() > 0.5).length;
              return whole(both) <= whole(bases[n]);
            })());
            if (j >= 0) {
              const bj = bases[j].add(nb);
              bases[j].delete(); bases[j] = bj;
              out[j].delete(); out[j] = bj.offset(-SEAM, 'Miter', 2);
            }
            const bi = bases[i].subtract(nb);
            bases[i].delete(); bases[i] = bi;
            const rest = cs.subtract(bit);
            out[i].delete(); out[i] = cs = rest;
            moved = true;
          }
        });
        if (!moved) break;
      }
    } finally { k.free(); }
  }
  bases.forEach((cs) => cs.delete());
  return out;
}

// The piece that carries the tile number on the tile's back (kept solid)
function tileHost(tile) {
  const whole = tile.pieces.filter((p) => !p.cut);
  return (whole.length ? whole : tile.pieces).reduce((a, p) => (Math.hypot(p.x - tile.cx, p.y - tile.cy) < Math.hypot(a.x - tile.cx, a.y - tile.cy) ? p : a));
}

// Where piece p's number goes on the tile's front face (under the piece, so you
// can see which piece clicks onto which pin): { h, x, y, w } in panel mm (text
// centre), or null when it does not fit. Next to the pin (below it first, the
// key pin is above), clear of moats, key pins, screws, the keyhole and the
// tile's edge. polys: the tile outline's polygons.
function tileLabel(s, plan, tile, p, polys) {
  const d = mountDims(s);
  const mp = mountPoint(s, p);
  const cx0 = p.x + mp.x, cy0 = p.y + mp.y;
  const low = mp.pins.length ? mp.pins[mp.pins.length - 1] : [mp.x, mp.y];
  const lx = p.x + low[0], ly = p.y + low[1];
  const cell = cellPolygon(s, p);
  const n = String(p.n).length;
  const kh = plan.keyhole && plan.keyhole.tile === tile.n ? plan.keyhole : null;
  const avoid = []; // [x, y, clearance]
  for (const q of tile.pieces) for (const [x, y, r] of mountObstacles(s, q)) avoid.push([x, y, r + 0.6]);
  for (const sc of tile.screws) avoid.push([sc.x, sc.y, s.screwDiameter + 0.3 + 0.8]);
  const inside = (x, y) => polys.some((poly) => pointInPolygon(x, y, poly)) && polys.every((poly) => edgeDistance(x, y, poly) >= 0.8);
  const fits = (x, y, w, h) => {
    const corners = [[x - w / 2, y - h / 2], [x + w / 2, y - h / 2], [x + w / 2, y + h / 2], [x - w / 2, y + h / 2]];
    if (!corners.every(([a, b]) => pointInPolygon(a, b, cell) && edgeDistance(a, b, cell) >= 0.8 && inside(a, b))) return false;
    const rectDist = (px, py) => Math.hypot(Math.max(0, Math.abs(px - x) - w / 2), Math.max(0, Math.abs(py - y) - h / 2));
    if (avoid.some(([ax, ay, r]) => rectDist(ax, ay) < r)) return false;
    if (kh) { // the keyhole: a stadium around x = kh.x, y = kh.y .. kh.y + LEN
      const dy = Math.max(0, kh.y - (y + h / 2), (y - h / 2) - (kh.y + KEYHOLE.LEN));
      if (Math.hypot(Math.max(0, Math.abs(kh.x - x) - w / 2), dy) < KEYHOLE.HEAD_R + 0.8) return false;
    }
    return true;
  };
  const off = mp.socket ? d.MOAT_R + 0.8 : 0;
  for (let h = Math.min(6, s.cell * 0.2); h >= 2.5; h -= 0.25) {
    const w = textWidth(n, h);
    const spots = !mp.socket ? [[cx0, cy0]]
      : mp.pins.length > 1 // two pins: between them (away from the key pin), else around the lower one
        ? [[cx0 - w / 2 - 1, cy0], [cx0, cy0], [lx, ly - off - h / 2], [lx - off - w / 2, ly], [lx + off + w / 2, ly]]
        : [[cx0, cy0 - off - h / 2], [cx0 - off - w / 2, cy0], [cx0 + off + w / 2, cy0], [cx0, cy0 + off + h / 2 + (mp.key ? d.keyY : 0)]];
    for (const [x, y] of spots) if (fits(x, y, w, h)) return { h, x, y, w };
  }
  return null;
}

// Piece numbers on the tile's front face, one per piece (tileLabel), or [].
export function tileLabels(s, plan, tile, section) {
  if (!s.backNumbers) return [];
  const polys = section.toPolygons().map((loop) => loop.map((q) => (Array.isArray(q) ? q : [q.x, q.y])));
  return tile.pieces.map((p) => ({ p, at: tileLabel(s, plan, tile, p, polys) })).filter((l) => l.at);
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
      // no windows around the keyhole: the tile there stays solid, so the
      // nail's lip is carried by the whole piece area, not by spokes
      if (aroundKeyhole(s, p, plan.keyhole, tile)) continue;
      const base = pieceBase(s, p) || p.cell; // piece-sized cell
      const outline = k(new W.CrossSection([base.map(([x, y]) => [x + p.x, y + p.y])], 'Positive'));
      let win = k(outline.offset(-rim, 'Miter', 2));
      if (win.area() < 1) continue;
      // a hub around each pin with spokes out to the rim (the upper spoke of the
      // lower pin joins the two)
      let keep = null;
      const add = (cs) => { keep = keep ? k(keep.add(cs)) : cs; };
      for (const [px, py] of mp.pins) {
        const cx = p.x + px, cy = p.y + py;
        add(k(W.CrossSection.circle(d.MOAT_R + spoke, 32).translate([cx, cy])));
        for (const deg of [90, 210, 330]) {
          add(k(W.CrossSection.square([spoke, s.cell * 1.2], false).translate([-spoke / 2, 0]).rotate(deg - 90).translate([cx, cy])));
        }
      }
      if (mp.keyAt) {
        const kx = p.x + mp.keyAt[0], ky = p.y + mp.keyAt[1];
        add(k(W.CrossSection.circle(d.KEY_R + spoke, 20).translate([kx, ky])));
        { // a spoke from the middle out to the key pin (it can sit at any angle)
          const mx = p.x + mp.x, my = p.y + mp.y;
          const len = Math.hypot(kx - mx, ky - my);
          add(k(k(W.CrossSection.square([len, spoke], false).translate([0, -spoke / 2])).rotate(Math.atan2(ky - my, kx - mx) * 180 / Math.PI).translate([mx, my])));
        }
      }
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
    for (const sc of tile.screws) {
      keepOut.push(k(W.CrossSection.circle(s.screwDiameter + 0.3 + rim, 32).translate([sc.x, sc.y])));
      // plus a spoke from the countersink ring straight out to the piece's
      // outline (the window rim), so the ring always holds on to the outside
      const p = tile.pieces.find((q) => q.n === sc.piece);
      if (!p) continue;
      const outline = (pieceBase(s, p) || p.cell).map(([x, y]) => [x + p.x, y + p.y]);
      let best = null;
      for (let i = 0; i < outline.length; i++) {
        const [ax, ay] = outline[i], [bx, by] = outline[(i + 1) % outline.length];
        const dx = bx - ax, dy = by - ay;
        const t = Math.max(0, Math.min(1, ((sc.x - ax) * dx + (sc.y - ay) * dy) / (dx * dx + dy * dy || 1)));
        const qx = ax + t * dx, qy = ay + t * dy, dd = Math.hypot(qx - sc.x, qy - sc.y);
        if (!best || dd < best.d) best = { x: qx, y: qy, d: dd };
      }
      if (!best || best.d < 1e-6) continue;
      const ux = (best.x - sc.x) / best.d, uy = (best.y - sc.y) / best.d;
      const len = best.d + rim, hw = spoke / 2; // reaches into the solid rim
      keepOut.push(k(new W.CrossSection([[
        [sc.x - uy * hw, sc.y + ux * hw], [sc.x + uy * hw, sc.y - ux * hw],
        [sc.x + ux * len + uy * hw, sc.y + uy * len - ux * hw], [sc.x + ux * len - uy * hw, sc.y + uy * len + ux * hw],
      ]], 'Positive')));
    }
    for (const c of tile.pockets) keepOut.push(k(new W.CrossSection([place(bowtie(s, POCKET_GROW + rim, c.scale), c.x, c.y, c.ang)], 'Positive')));
    // the piece numbers on the front stay on solid material
    for (const { at } of tileLabels(s, plan, tile, section)) {
      const m = 1.2;
      keepOut.push(k(W.CrossSection.square([at.w + 2 * m, at.h + 2 * m], true).translate([at.x, at.y])));
    }
    const tabs = tabKeepOut(plan, plan.tiles.indexOf(tile));
    if (tabs.length) keepOut.push(k(new W.CrossSection(tabs, 'NonZero')));
    const kh = plan.keyhole;
    if (kh && kh.tile === tile.n) keepOut.push(k(new W.CrossSection([stadium(kh.x, kh.y, kh.y + KEYHOLE.LEN, KEYHOLE.HEAD_R + rim)], 'Positive')));
    for (const ko of keepOut) holes = k(holes.subtract(ko));
    // never break through the tile's own edge
    holes = k(holes.intersect(k(section.offset(-rim, 'Miter', 2))));
    return holes.area() > 1 ? holes.offset(0, 'Miter', 2) : null; // copy that survives free()
  } finally { k.free(); }
}

// Full tile solid in panel coordinates, z = 0 at the wall.
// holes: the tile's lightweight windows (from tileHoles) or null.
// preview: pins and key pins as plain cubes where they stand (the real click pin
// with its moat, bore and slots is heavy: only the export builds it)
export function tileSolid(W, s, plan, tile, section, holes = undefined, preview = false) {
  const k = scope();
  try {
    const d = mountDims(s);
    const T = s.tileThickness;
    // the real tab joint only in the full tile; the preview has plain boxes
    const i = plan.tiles.indexOf(tile), joint = !preview && plan.outlines;
    let man = k((joint ? k(jointOutline(W, plan, i)) : section).extrude(T));
    const win = holes === undefined ? tileHoles(W, s, plan, tile, section) : holes;
    if (win) {
      man = k(man.subtract(k(k(win.extrude(T + 2)).translate([0, 0, -1]))));
      if (holes === undefined) win.delete();
    }
    // before the pins go on: they never touch a seam, and the bare plate is quick to cut
    if (joint) man = joinTile(W, k, s, plan, i, man);
    const adds = [];
    if (s.clickMount && preview) {
      const pin = k(W.Manifold.cube([2 * d.PIN_R, 2 * d.PIN_R, d.PIN_H], true).translate([0, 0, T + d.PIN_H / 2]));
      const key = d.hasKey ? k(W.Manifold.cube([2 * d.KEY_R, 2 * d.KEY_R, d.KEY_H], true).translate([0, 0, T + d.KEY_H / 2])) : null;
      for (const p of tile.pieces) {
        const mp = mountPoint(s, p);
        for (const [px, py] of mp.pins) adds.push(k(pin.translate([p.x + px, p.y + py, 0])));
        if (key && mp.keyAt) adds.push(k(key.translate([p.x + mp.keyAt[0], p.y + mp.keyAt[1], 0])));
      }
    } else if (s.clickMount) {
      // The click pin: a hollow sleeve with a barb, split into four springy fingers.
      // It stands in a moat in the tile, so the fingers start deep down and are
      // long enough to bend without breaking. Round fillets where the sleeve meets
      // the moat floor, outside and inside: a sharp corner there is where it broke.
      const { PIN_R: r, BARB: b, barbZ: zb, PIN_H: h, PIN_IN: ri, MOAT_R: mr, FILLET: rf0, FILLET_IN: rfi, ROOT } = d;
      const pocketDepth = Math.min(2, T / 2);
      const pocketShapes = tile.pockets.map((c) => place(bowtie(s, POCKET_GROW, c.scale), c.x, c.y, c.ang));
      const pins = new Map(); // moat depth -> pin solid
      // quarter circle from (x0, y0) to (x1, y1) around (cx, cy)
      const arc = (cx, cy, rad, a0, a1, n = 8) => Array.from({ length: n + 1 }, (_, i) => {
        const a = a0 + ((a1 - a0) * i) / n;
        return [cx + rad * Math.cos(a), cy + rad * Math.sin(a)];
      });
      const pinFor = (md) => {
        if (pins.has(md)) return pins.get(md);
        const z0 = -md; // the moat floor, below the tile's top face
        const rf = Math.min(rf0, md); // a shallow moat: a smaller fillet (it stays below the tile's face)
        // outside: from the moat floor at r + rf up to the sleeve at z0 + rf (concave)
        const profile = k(new W.CrossSection([[[0, z0 - 0.3], [r + rf, z0 - 0.3], [r + rf, z0], ...arc(r + rf, z0 + rf, rf, -Math.PI / 2, -Math.PI).slice(1, -1), [r, z0 + rf], [r, zb - b], [r + b, zb], [r - 0.3, h], [0, h]]]));
        let pin = k(profile.revolve(64));
        const fz = z0 + ROOT; // the fingers start here (solid ring below)
        // the bore, with its bottom edge rounded: a fillet in the inside corner
        const bore = k(new W.CrossSection([[[0, fz], ...arc(ri - rfi, fz + rfi, rfi, -Math.PI / 2, 0), [ri, h + 1], [0, h + 1]]]));
        pin = k(pin.subtract(k(bore.revolve(48))));
        // two crossing slots with round ends: a square corner is where a pin cracks
        const sr = d.SLOT / 2, L = 2 * (r + 2);
        const slot = k(k(W.Manifold.cube([d.SLOT, L, h - fz + 1], true).translate([0, 0, fz + sr + (h - fz + 1) / 2]))
          .add(k(W.Manifold.cylinder(L, sr, sr, 24, true).rotate([90, 0, 0]).translate([0, 0, fz + sr]))));
        pin = k(k(pin.subtract(slot)).subtract(k(slot.rotate([0, 0, 90]))));
        pins.set(md, pin);
        return pin;
      };
      const moats = [];
      const key = d.hasKey ? k(W.Manifold.cylinder(d.KEY_H + 0.3, d.KEY_R, d.KEY_R - 0.2, 20).translate([0, 0, -0.3])) : null;
      for (const p of tile.pieces) {
        const mp = mountPoint(s, p); // no pins: glued (too little left of a cut piece)
        for (const [px, py] of mp.pins) {
          const x = p.x + px, y = p.y + py;
          // 1 mm floor under the moat; over a connector pocket it stays above the pocket
          const nearPocket = moatOverPocket(x, y, pocketShapes, mr);
          const md = Math.round(10 * Math.max(0.6, Math.min(4, nearPocket ? T - pocketDepth - 0.8 : T - 1))) / 10;
          moats.push(k(W.Manifold.cylinder(md + 1, mr, mr, 48).translate([x, y, T - md])));
          adds.push(k(pinFor(md).translate([x, y, T])));
        }
        if (key && mp.keyAt) adds.push(k(key.translate([p.x + mp.keyAt[0], p.y + mp.keyAt[1], T])));
      }
      if (moats.length) man = k(man.subtract(k(W.Manifold.union(moats))));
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
    const kh = plan.keyhole;
    if (kh && kh.tile === tile.n) {
      const { HEAD_R, SHANK_W, LEN } = KEYHOLE;
      const lip = keyholeLip(s);
      // the round opening, all the way through
      cuts.push(k(W.Manifold.cylinder(T + 2, HEAD_R, HEAD_R, 40).translate([kh.x, kh.y, -1])));
      // the slot through the lip on the wall side
      cuts.push(k(k(new W.CrossSection([stadium(kh.x, kh.y, kh.y + LEN, SHANK_W / 2)], 'Positive')).extrude(lip + 1.02).translate([0, 0, -1])));
      // the pocket the nail head slides into, open to the front
      cuts.push(k(k(new W.CrossSection([stadium(kh.x, kh.y, kh.y + LEN, HEAD_R)], 'Positive')).extrude(T - lip + 1).translate([0, 0, lip])));
    }
    const pocketDepth = Math.min(2, T / 2);
    for (const c of tile.pockets) {
      const cs = k(new W.CrossSection([place(bowtie(s, POCKET_GROW, c.scale), c.x, c.y, c.ang)], 'Positive'));
      cuts.push(k(cs.extrude(pocketDepth + 0.05).translate([0, 0, -0.05])));
    }
    // tile number on the back (wall side), readable from behind
    const host = tileHost(tile);
    const th = Math.min(10, s.cell * 0.28);
    cuts.push(k(k(textSection(W, String(tile.n), th, true)).extrude(0.65).translate([host.x, host.y, -0.05])));
    // piece numbers on the front, next to each pin, readable from the front
    const nd = Math.min(s.numberDepth, T / 4);
    for (const { p, at } of tileLabels(s, plan, tile, section)) {
      cuts.push(k(k(textSection(W, String(p.n), at.h, false)).extrude(nd + 0.05).translate([at.x, at.y, T - nd])));
    }
    if (cuts.length) man = k(man.subtract(k(W.Manifold.union(cuts))));
    return { mesh: fromManifold(man), volume: man.getProperties().volume };
  } finally { k.free(); }
}

// One bow-tie key (prints flat), KEY_FIT smaller than its pockets on each side.
export function connectorSolid(W, s, scale = 1) {
  const k = scope();
  try {
    const h = Math.min(2, s.tileThickness / 2) - 0.2; // sits flush (slightly below) in the back pockets
    const cs = k(new W.CrossSection([bowtie(s, POCKET_GROW - KEY_FIT, scale)], 'Positive'));
    return fromManifold(k(cs.extrude(h)));
  } finally { k.free(); }
}

// Is the moat of a click pin at (x, y) over (or too close to) one of these
// pocket outlines? Then it has to be shallower and that pin is shorter.
function moatOverPocket(x, y, pocketShapes, mr) {
  return pocketShapes.some((poly) => pointInPolygon(x, y, poly) || edgeDistance(x, y, poly) < mr + 0.8);
}

// The click pins that would end up shorter than the others (moat over a
// connector pocket): [{ tile, piece, x, y }]. Should be none (tests check it).
export function clipsOverPockets(s, plan) {
  if (!s.clickMount) return [];
  const mr = mountDims(s).MOAT_R, out = [];
  for (const t of plan.tiles) {
    const shapes = t.pockets.map((c) => place(bowtie(s, POCKET_GROW, c.scale), c.x, c.y, c.ang));
    for (const p of t.pieces) {
      for (const [px, py] of mountPoint(s, p).pins) {
        const x = p.x + px, y = p.y + py;
        if (moatOverPocket(x, y, shapes, mr)) out.push({ tile: t.n, piece: p.n, x, y });
      }
    }
  }
  return out;
}

export function bowtieOutline(s, scale = 1) { return bowtie(s, 0, scale); }

// Keyhole on a map (X, Y: panel mm -> drawing): its outline and where the nail goes
export function keyholeSVG(kh, X, Y) {
  const r = (n) => (Math.round(n * 100) / 100).toString();
  const pts = stadium(kh.x, kh.y, kh.y + KEYHOLE.LEN, KEYHOLE.HEAD_R).map(([x, y]) => r(X(x)) + ',' + r(Y(y))).join(' ');
  const nx = X(kh.nailX), ny = Y(kh.nailY);
  return `<polygon points="${pts}" fill="#2e7d32" fill-opacity="0.12" stroke="#2e7d32" stroke-width="0.5" stroke-dasharray="2 1"/>` +
    `<path d="M${r(nx - 7)},${r(ny)}h14M${r(nx)},${r(ny - 7)}v14" stroke="#2e7d32" stroke-width="0.35"/><circle cx="${r(nx)}" cy="${r(ny)}" r="1" fill="#2e7d32"/>` +
    `<text x="${r(nx + 8)}" y="${r(ny - 2)}" font-size="5" fill="#2e7d32" font-family="Arial, sans-serif">nail</text>`;
}
export const TILE_MARGIN = MARGIN;
export { pinLengths, tabBoxes, tileGroups };
// One locking pin, lying flat as it prints
export function lockingPin(W, s, length) {
  const m = pinManifold(W, s, length);
  try { return fromManifold(m); } finally { m.delete(); }
}
