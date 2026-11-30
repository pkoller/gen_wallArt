// Modular wall tiles: the backing is split into tiles that fit the build plate.
// Each tile follows the outline of the grid cells it carries, has countersunk
// screw holes, a click pin under every piece, and bow-tie pockets on the back
// that join it to its neighbours with printed bow-tie keys.
import { mountDims, mountPoint, mountObstacles, socketTooShallow, textSection, textWidth, scope, fromManifold } from './csg.js';
import { pointInPolygon, insetConvex, edgeDistance, polygonArea } from './shapes.js';
import { pieceBase } from './layout.js';

const MARGIN = 6;     // mm from the plate edge
const SEAM = 0.15;    // gap on each side of a tile seam
// Bow-tie fit: pockets are 0.15 mm larger than the bow-tie outline, keys are
// KEY_FIT smaller than the pockets on each side. 0.05 mm snaps in firmly
// (tested on 25 mm pieces; 0.1 mm and more wobble and fall out).
const POCKET_GROW = 0.15, KEY_FIT = 0.05;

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
  const bt = bowtie(s, POCKET_GROW)[2][0];
  for (const c of connectors) obstacles.push([c.x, c.y, bt + 0.5, null]);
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
      moves.set(p, Math.max(moves.get(p) || 0, dx) * dir);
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
  const size = Math.min(s.tileSize, s.plateSize - 2 * MARGIN);
  const spanX = Math.max(pitch * 0.99, size - 2 * halfW);
  const spanY = Math.max(pitch * 0.85, size - 2 * halfH);
  const xs = pieces.map((p) => p.x), ys = pieces.map((p) => p.y);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  let nx = Math.max(1, Math.ceil((x1 - x0) / spanX - 1e-6));
  // with a keyhole: an odd number of tile columns, so one tile sits on the centre line
  if (s.keyhole && nx % 2 === 0) nx += 1;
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
  const keyhole = s.keyhole ? placeKeyhole(s, tiles, connectors, cut) : null;
  return { tiles, connectors, keyY: d.keyY, cut, keyhole };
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
    for (const c of tile.pockets) keepOut.push(k(new W.CrossSection([place(bowtie(s, POCKET_GROW + rim), c.x, c.y, c.ang)], 'Positive')));
    // the piece numbers on the front stay on solid material
    for (const { at } of tileLabels(s, plan, tile, section)) {
      const m = 1.2;
      keepOut.push(k(W.CrossSection.square([at.w + 2 * m, at.h + 2 * m], true).translate([at.x, at.y])));
    }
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
    let man = k(section.extrude(T));
    const win = holes === undefined ? tileHoles(W, s, plan, tile, section) : holes;
    if (win) {
      man = k(man.subtract(k(k(win.extrude(T + 2)).translate([0, 0, -1]))));
      if (holes === undefined) win.delete();
    }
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
      const { PIN_R: r, BARB: b, barbZ: zb, PIN_H: h, PIN_IN: ri, MOAT_R: mr, FILLET: rf0, FILLET_IN: rfi } = d;
      const pocketDepth = Math.min(2, T / 2);
      const pocketShapes = tile.pockets.map((c) => place(bowtie(s, POCKET_GROW), c.x, c.y, c.ang));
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
        const fz = z0 + 0.8; // the fingers start here (solid ring below)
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
          const nearPocket = pocketShapes.some((poly) => pointInPolygon(x, y, poly) || edgeDistance(x, y, poly) < mr + 0.8);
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
      const cs = k(new W.CrossSection([place(bowtie(s, POCKET_GROW), c.x, c.y, c.ang)], 'Positive'));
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
export function connectorSolid(W, s) {
  const k = scope();
  try {
    const h = Math.min(2, s.tileThickness / 2) - 0.2; // sits flush (slightly below) in the back pockets
    const cs = k(new W.CrossSection([bowtie(s, POCKET_GROW - KEY_FIT)], 'Positive'));
    return fromManifold(k(cs.extrude(h)));
  } finally { k.free(); }
}

export function bowtieOutline(s) { return bowtie(s, 0); }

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
