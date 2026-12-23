// How the wall tiles hold on to each other: click-in tabs. Each tab of one tile
// drops into an opening of the next. The end of the tab is a springy strip with a
// nose that clicks into a groove halfway up; a flat locking pin pushed into the
// slot behind the strip keeps it from springing back. Along the rest of the seam a
// fine ridge on one tile clicks into a groove in the other. Works pressed from
// the front or the back. All sizes come from test prints (tests 1 to 6 and the
// "italian ice" panel, December 2026).
import { mountObstacles, scope } from './csg.js';

export const SEAM = 0.17;     // tileSections leaves this much on each side of a seam
export const GAP = 0.04;      // between two joined tiles (0.04 sat tight and still went in by hand)
const BITE = 0.10;            // how far the fine ridge reaches into the next tile
const STRIP = 0.8;            // the springy strip: two lines of a 0.4 mm nozzle
const SLOT = 1;               // the slot behind it, and the locking pin's thickness
const TIP = 0.2;              // half the flat part of the nose
const WALL = 2.4;             // solid tile left around an opening
const CLEAR = 0.8;            // and to the moats, key pins, screws and the keyhole
const APART = 1.5;            // half the tile left between two tabs

// Tab sizes, biggest first (a seam takes the biggest that has room). HW x HL: the
// head, NECK: its neck, NL: the neck's length, SL: the slot, RW: the nose's width,
// PIN: the locking pin's length.
// The nose is as big as the strip can bend: the strain 3 t d / L^2 stays at what
// held in the 24 mm tab, and it needs room in the tile's thickness.
const SIZES = [
  { HW: 24, HL: 12, NECK: 10, SL: 15, RW: 4, NL: 4, PIN: 13.4 },
  { HW: 18, HL: 10, NECK: 8, SL: 12.5, RW: 3, NL: 4, PIN: 10.9 },
  { HW: 14, HL: 8, NECK: 7, SL: 10, RW: 2.5, NL: 3, PIN: 7 },
  { HW: 12, HL: 7, NECK: 6, SL: 8.6, RW: 2.2, NL: 3, PIN: 7 },
];
const MAX_STRAIN = 0.0762;
export function tabSizes(s) {
  return SIZES.map((z) => {
    const L = (z.SL - z.RW) / 2;
    const nose = Math.min(0.96, (MAX_STRAIN * L * L) / (3 * STRIP), s.tileThickness / 2 - 0.65);
    return { ...z, nose, X: z.NL + z.HL, R: Math.min(3, z.HL / 3) };
  });
}

const toXY = (loop) => Array.from(loop, (q) => (Array.isArray(q) ? q : [q.x ?? q[0], q.y ?? q[1]]));
export const polygonsOf = (cs) => cs.toPolygons().map(toXY);
const segPoint = (px, py, ax, ay, bx, by) => {
  const dx = bx - ax, dy = by - ay;
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(ax + t * dx - px, ay + t * dy - py);
};
// distance of a point to the box x0..x1, -h..h (0 inside)
const boxPoint = (x, y, x0, x1, h) => Math.hypot(Math.max(x0 - x, 0, x - x1), Math.max(0, Math.abs(y) - h));
// does the segment a-b come closer than r to that box?
function boxNearSegment(ax, ay, bx, by, x0, x1, h, r) {
  if (Math.max(ax, bx) < x0 - r || Math.min(ax, bx) > x1 + r || Math.max(ay, by) < -h - r || Math.min(ay, by) > h + r) return false;
  if (boxPoint(ax, ay, x0, x1, h) < r || boxPoint(bx, by, x0, x1, h) < r) return true;
  for (const [x, y] of [[x0, -h], [x1, -h], [x1, h], [x0, h]]) if (segPoint(x, y, ax, ay, bx, by) < r) return true;
  // straight through: clip the segment to the box
  let t0 = 0, t1 = 1;
  for (const [p, d, lo, hi] of [[ax, bx - ax, x0, x1], [ay, by - ay, -h, h]]) {
    if (Math.abs(d) < 1e-12) { if (p < lo || p > hi) return false; continue; }
    const u = (lo - p) / d, v = (hi - p) / d;
    t0 = Math.max(t0, Math.min(u, v)); t1 = Math.min(t1, Math.max(u, v));
  }
  return t0 <= t1;
}

// A tile outline with its edges in a coarse grid, for quick lookups
const CELL = 12;
function indexOutline(polys) {
  const edges = [], grid = new Map(), bands = new Map();
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const P of polys) for (let i = 0; i < P.length; i++) {
    const [ax, ay] = P[i], [bx, by] = P[(i + 1) % P.length];
    const e = [ax, ay, bx, by, ...P[(i + 2) % P.length]]; edges.push(e);
    x0 = Math.min(x0, ax); x1 = Math.max(x1, ax); y0 = Math.min(y0, ay); y1 = Math.max(y1, ay);
    for (let gy = Math.floor(Math.min(ay, by) / CELL); gy <= Math.floor(Math.max(ay, by) / CELL); gy++) {
      if (!bands.has(gy)) bands.set(gy, []);
      bands.get(gy).push(e);
    }
    for (let gx = Math.floor((Math.min(ax, bx) - 0.5) / CELL); gx <= Math.floor((Math.max(ax, bx) + 0.5) / CELL); gx++)
      for (let gy = Math.floor((Math.min(ay, by) - 0.5) / CELL); gy <= Math.floor((Math.max(ay, by) + 0.5) / CELL); gy++) {
        const k = gx + ',' + gy;
        if (!grid.has(k)) grid.set(k, []);
        grid.get(k).push(e);
      }
  }
  const at = (gx, gy) => grid.get(gx + ',' + gy) || [];
  return {
    polys, edges, box: [x0, y0, x1, y1],
    // inside (holes count: even-odd)
    has: (x, y) => {
      if (x < x0 || x > x1 || y < y0 || y > y1) return false;
      let odd = false;
      for (const [ax, ay, bx, by] of bands.get(Math.floor(y / CELL)) || []) {
        if ((ay > y) !== (by > y) && x < ax + ((bx - ax) * (y - ay)) / (by - ay)) odd = !odd;
      }
      return odd;
    },
    // on the outline, give or take 0.5 mm
    touches: (x, y, tol) => at(Math.floor(x / CELL), Math.floor(y / CELL)).some((e) => segPoint(x, y, e[0], e[1], e[2], e[3]) < tol),
    // any edge in the grid cells within r of (x, y) for which hit(edge) is true?
    near: (x, y, r, hit) => {
      for (let gx = Math.floor((x - r) / CELL); gx <= Math.floor((x + r) / CELL); gx++)
        for (let gy = Math.floor((y - r) / CELL); gy <= Math.floor((y + r) / CELL); gy++) if (at(gx, gy).some(hit)) return true;
      return false;
    },
  };
}

// What a tab must stay clear of, per tile: [x, y, r]
function tileObstacles(s, plan, t) {
  const fixed = [];
  if (s.clickMount) for (const p of t.pieces) fixed.push(...mountObstacles(s, p));
  const kh = plan.keyhole;
  if (kh && kh.tile === t.n) for (let i = 0; i <= 12; i += 2) fixed.push([kh.x, kh.y + i, 5]);
  return fixed;
}
const screwR = (s) => s.screwDiameter + 0.3;

// Every spot on the seam from tile A into tile B where a tab of size z fits.
// spots: points on A's outline that touch B: { x, y, ang (from A into B), corner }
const BACK = 4.5; // a tab starts this far inside its own tile
function tabSpots(s, z, spots, A, B, obstB, screwsB) {
  const out = [];
  const x0 = z.NL + z.R, x1 = z.X + z.nose + 0.14 - z.R, h = z.HW / 2 - z.R; // the head without its round corners
  const mid = (x0 + x1) / 2, reach = Math.hypot(x1 - mid + z.R, z.HW / 2) + WALL;
  for (const { x, y, ang, corner } of spots) {
    const c = Math.cos(ang), sn = Math.sin(ang);
    const L = (px, py) => [(px - x) * c + (py - y) * sn, -(px - x) * sn + (py - y) * c];
    const mx = x + mid * c, my = y + mid * sn;
    // room to the moats, key pins and screws
    const roomTo = (ox, oy, r) => { const [u, v] = L(ox, oy); return boxPoint(u, v, x0, x1, h) - z.R - GAP - r; };
    let room = 9;
    for (const [ox, oy, r] of obstB) {
      if (Math.abs(ox - mx) > reach + r + 9 || Math.abs(oy - my) > reach + r + 9) continue;
      room = Math.min(room, roomTo(ox, oy, r));
      if (room < CLEAR) break;
    }
    if (room < CLEAR || !B.has(mx, my)) continue;
    const P = (u, v) => [x + u * c - v * sn, y + u * sn + v * c];
    // the neck: rooted in A across its whole width, then over B
    const w = z.NECK / 2 - 0.05;
    if (![-w, 0, w].every((v) => A.has(...P(corner ? 0.5 - BACK : -3, v)) && B.has(...P(z.NL, v))
      && (corner ? A.has(...P(-2, v)) || B.has(...P(-2, v)) : A.has(...P(-0.5, v)) && B.has(...P(0.6, v))))) continue;
    if (B.near(mx, my, reach, (e) => boxNearSegment(...L(e[0], e[1]), ...L(e[2], e[3]), x0, x1, h, z.R + WALL))) continue;
    out.push({ x, y, ang, corner: !!corner, z, room, screws: screwsB.filter((sc) => roomTo(sc.x, sc.y, screwR(s)) < CLEAR) });
  }
  return out;
}

// The space a tab takes up (with half the wall to its neighbour): two boxes
function footprint(t) {
  const { z } = t, c = Math.cos(t.ang), sn = Math.sin(t.ang);
  const box = (x0, x1, h) => [[x0, -h], [x1, -h], [x1, h], [x0, h]].map(([u, v]) => [t.x + u * c - v * sn, t.y + u * sn + v * c]);
  return [box(z.NL - APART, z.X + z.nose + 0.2 + APART, z.HW / 2 + APART), box(-6, z.NL, z.NECK / 2 + 1 + APART)];
}
// two convex polygons apart along one of their edges' normals?
function convexOverlap(A, B) {
  for (const [P, Q] of [[A, B], [B, A]]) for (let i = 0; i < P.length; i++) {
    const [ax, ay] = P[i], [bx, by] = P[(i + 1) % P.length], nx = by - ay, ny = ax - bx;
    if (Q.every(([x, y]) => (x - ax) * nx + (y - ay) * ny >= -1e-9)) return false;
  }
  return true;
}
// (b: another tab, or any convex polygon. A bow-tie counts by its box.)
export const tabsClash = (a, b) => footprint(a).some((p) => (Array.isArray(b) ? [[b[0], b[2], b[3], b[5]]] : footprint(b)).some((q) => convexOverlap(p, q)));

// Finds the tabs: plan.tabs = [{ n, a, b (tile numbers, the tab grows from a
// into b), x, y, ang, z }]. sections: the outlines from tileSections.
// u: how far along its seam (0 to the seam's `along`).
// Also plan.seams (every pair of tiles that meet) and plan.outlines (the tiles'
// outlines without any gap), or nothing when connectors are switched off.
// limit: a tile with its tabs must not get bigger than this (the build plate).
export function planTabs(W, s, plan, sections, limit = Infinity) {
  plan.tabs = []; plan.seams = []; plan.outlines = null; plan.joint = null;
  if (!(s.connectors > 0) || plan.tiles.length < 2) return;
  const k = scope();
  try {
    const out = sections.map((cs) => indexOutline(polygonsOf(k(cs.offset(SEAM, 'Miter', 2)))));
    plan.outlines = out.map((o) => o.polys);
    const boxes = out.map((o) => [...o.box]);
    const grown = (t) => {
      const b = [...boxes[t.ia]], c = Math.cos(t.ang), sn = Math.sin(t.ang);
      for (const [u, v] of [[t.z.X + t.z.nose, -t.z.RW / 2], [t.z.X, -t.z.HW / 2], [t.z.X, t.z.HW / 2], [t.z.NL, -t.z.HW / 2], [t.z.NL, t.z.HW / 2]]) {
        const x = t.x + u * c - v * sn, y = t.y + u * sn + v * c;
        b[0] = Math.min(b[0], x); b[1] = Math.min(b[1], y); b[2] = Math.max(b[2], x); b[3] = Math.max(b[3], y);
      }
      return b;
    };
    const fitsPlate = (t) => {
      const b = grown(t), o = boxes[t.ia];
      return (b[2] - b[0] <= limit || b[2] - b[0] <= o[2] - o[0] + 0.01) && (b[3] - b[1] <= limit || b[3] - b[1] <= o[3] - o[1] + 0.01);
    };
    const obst = plan.tiles.map((t) => tileObstacles(s, plan, t));
    const sizes = tabSizes(s);
    const seams = [];
    for (let a = 0; a < out.length; a++) for (let b = a + 1; b < out.length; b++) {
      const A = out[a], B = out[b];
      if (A.box[0] > B.box[2] + 1 || B.box[0] > A.box[2] + 1 || A.box[1] > B.box[3] + 1 || B.box[1] > A.box[3] + 1) continue;
      const along = (P, Q) => {
        const list = [];
        for (const [ax, ay, bx, by, qx, qy] of P.edges) {
          if (Math.max(ax, bx) < Q.box[0] - 1 || Math.min(ax, bx) > Q.box[2] + 1 || Math.max(ay, by) < Q.box[1] - 1 || Math.min(ay, by) > Q.box[3] + 1) continue;
          const len = Math.hypot(bx - ax, by - ay), ang = Math.atan2(-(bx - ax), by - ay);
          // straight on from a corner that points into Q
          const turn = Math.atan2((bx - ax) * (qy - by) - (by - ay) * (qx - bx), (bx - ax) * (qx - bx) + (by - ay) * (qy - by));
          if (turn > 0.35 && turn < 1.8 && Q.touches(bx, by, 0.4)) list.push({ x: bx, y: by, ang: ang + turn / 2, len: 0, corner: true });
          const n = Math.max(1, Math.round(len / 1.5)) | 1; // odd: the edge's middle is one of the spots
          for (let i = 0; i < n; i++) {
            const t = (i + 0.5) / n, x = ax + (bx - ax) * t, y = ay + (by - ay) * t;
            if (Q.touches(x, y, 0.4)) list.push({ x, y, ang, len: len / n });
          }
        }
        return list;
      };
      const ab = along(A, B), ba = along(B, A);
      const len = ab.reduce((m, q) => m + q.len, 0);
      if (len > 4) seams.push({ a, b, len, ab, ba, line: seamLine(ab) });
    }
    const placed = [];
    // short seams choose first
    for (const q of [...seams].sort((m, n) => m.len - n.len)) {
      const want = q.len < 35 ? 1 : s.connectors + (q.len > 110 * s.connectors ? 1 : 0);
      let set = [];
      const all = [], near = placed.filter((t) => [t.ia, t.ib].some((i) => i === q.a || i === q.b));
      for (const [i, z] of sizes.entries()) {
        for (const [from, to, spots] of [[q.a, q.b, q.ab], [q.b, q.a, q.ba]]) {
          for (const c of tabSpots(s, z, spots, out[from], out[to], obst[to], plan.tiles[to].screws)) {
            if (near.some((t) => Math.hypot(t.x - c.x, t.y - c.y) < 60 && tabsClash(t, c))) continue;
            const t = { ...c, ia: from, ib: to, u: q.line.at(c.x, c.y), cost: SMALLER * i + (c.corner ? 3 : 0) + 2 * (1 - Math.min(1, c.room / 2)) };
            if (fitsPlate(t)) all.push(t);
          }
        }
        // nothing smaller can do better: it costs SMALLER more per size
        set = chooseTabs(all.filter((c) => !c.screws.length), want, q.line.length);
        if (set.length >= want && set.worst <= SMALLER * (i + 1)) break;
      }
      // only screws in the way: the seam keeps a tab and the screw goes
      if (!set.length) set = chooseTabs(all, 1, q.line.length);
      for (const t of set) {
        if (t.screws.length) plan.tiles[t.ib].screws = plan.tiles[t.ib].screws.filter((x) => !t.screws.includes(x));
        placed.push(t);
        boxes[t.ia] = grown(t);
      }
      plan.seams.push({ ia: q.a, ib: q.b, a: plan.tiles[q.a].n, b: plan.tiles[q.b].n, length: q.len, along: q.line.length, tabs: set.length });
    }
    placed.sort((m, n) => Math.min(m.ia, m.ib) - Math.min(n.ia, n.ib) || Math.max(m.ia, m.ib) - Math.max(n.ia, n.ib) || n.y - m.y || m.x - n.x);
    plan.tabs = placed.map((t, i) => ({ n: i + 1, a: plan.tiles[t.ia].n, b: plan.tiles[t.ib].n, ia: t.ia, ib: t.ib, x: t.x, y: t.y, ang: t.ang, corner: t.corner, z: t.z, room: t.room, u: t.u }));
  } finally { k.free(); }
}

// How far along the seam a point lies: { length, at(x, y) }. ab: the spots on one
// tile's outline, in outline order (which may start in the middle of the seam).
// Corner spots do not count: they come before the edge they end.
function seamLine(spots) {
  const ab = spots.filter((q) => !q.corner);
  const far = (p, q) => Math.hypot(p.x - q.x, p.y - q.y);
  let start = 0, gap = -1;
  ab.forEach((p, i) => { const d = far(p, ab[(i + ab.length - 1) % ab.length]); if (d > gap) { gap = d; start = i; } });
  const pts = [...ab.slice(start), ...ab.slice(0, start)];
  let u = 0;
  const line = pts.map((p, i) => ({ x: p.x, y: p.y, u: (u += i ? far(p, pts[i - 1]) : p.len / 2) }));
  return {
    length: u + pts[pts.length - 1].len / 2,
    at: (x, y) => line.reduce((m, p) => { const d = Math.hypot(p.x - x, p.y - y); return d < m.d ? { d, u: p.u } : m; }, { d: Infinity, u: 0 }).u,
  };
}

const SMALLER = 3;
// Up to `want` of the spots. One tab goes in the middle of the seam. Of several,
// the outer two go as far out as they can, so no end of a seam is left loose, and
// the others are spread evenly between them. cost (mm): a smaller tab, one on a
// corner or one with little room must gain that much to be taken instead. worst: what
// the least well placed one still costs.
function chooseTabs(spots, want, length) {
  if (!spots.length) return [];
  const best = (miss, list = spots) => list.reduce((m, c) => { const v = miss(c) + c.cost; return !m || v < m.v ? { v, c } : m; }, null)?.c;
  const middle = () => {
    const miss = (c) => Math.abs(c.u - length / 2), c = best(miss);
    return Object.assign([c], { worst: miss(c) + c.cost });
  };
  if (want === 1) return middle();
  // the seam left loose outside a tab at either end
  const before = (c) => Math.max(0, c.u - c.z.HW / 2), after = (c) => Math.max(0, length - c.u - c.z.HW / 2);
  const apart = (a, c) => Math.hypot(a.x - c.x, a.y - c.y) >= 20 && !tabsClash(a, c);
  const top = (miss) => spots.map((c) => ({ c, v: miss(c) + c.cost })).sort((a, b) => a.v - b.v);
  const firsts = top(before), lasts = top(after);
  let pair = null;
  for (const a of firsts) {
    if (pair && a.v + lasts[0].v >= pair.v) break;
    for (const b of lasts) {
      if (pair && a.v + b.v >= pair.v) break;
      if (a.c.u < b.c.u && apart(a.c, b.c)) { pair = { v: a.v + b.v, set: [a.c, b.c] }; break; }
    }
  }
  if (!pair) return middle();
  const [a, b] = pair.set, set = Object.assign([a, b], { worst: pair.v }), step = (b.u - a.u) / (want - 1);
  for (let n = 1; n < want - 1; n++) {
    const u = a.u + n * step;
    const c = best((q) => Math.abs(q.u - u), spots.filter((q) => Math.abs(q.u - u) < step / 2 && set.every((o) => apart(o, q))));
    if (c) { set.push(c); set.worst = Math.max(set.worst, Math.abs(c.u - u) + c.cost); }
  }
  return set;
}

// Parts of the panel that nothing (tab or bow-tie) joins to the rest: [[tile numbers], ...] (one
// group when everything holds together)
export function tileGroups(plan) {
  const par = new Map(plan.tiles.map((t) => [t.n, t.n]));
  const find = (a) => (par.get(a) === a ? a : find(par.get(a)));
  for (const c of plan.tabs || []) par.set(find(c.a), find(c.b));
  for (const c of plan.connectors) par.set(find(c.ta), find(c.tb));
  const g = new Map();
  for (const t of plan.tiles) { const r = find(t.n); if (!g.has(r)) g.set(r, []); g.get(r).push(t.n); }
  return [...g.values()].sort((a, b) => b.length - a.length);
}

// ---------- shapes ----------
// A tab's parts as polygons in panel mm. grow: wider all round, start: where it begins
const placeAt = (t, pts) => { const c = Math.cos(t.ang), sn = Math.sin(t.ang); return pts.map(([u, v]) => [t.x + u * c - v * sn, t.y + u * sn + v * c]); };
const boxAt = (t, x0, x1, h) => placeAt(t, [[x0, -h], [x1, -h], [x1, h], [x0, h]]);
export function tabBoxes(t, grow = 0) {
  return [boxAt(t, -(t.corner ? BACK : 1), t.z.NL + 1, t.z.NECK / 2 + grow), boxAt(t, t.z.NL - grow, t.z.X + grow, t.z.HW / 2 + grow)];
}

// The quick look for the preview: the tile outlines with every tab as two plain
// boxes (no rounding, ridge, slot or nose). Replaces the sections.
export function previewTabs(W, plan, sections) {
  return sections.map((cs, i) => {
    const own = plan.tabs.filter((t) => t.ia === i), into = plan.tabs.filter((t) => t.ib === i);
    if (!own.length && !into.length) return cs;
    const k = scope();
    try {
      let o = k(cs.offset(0, 'Miter', 2));
      if (own.length) o = k(o.add(k(new W.CrossSection(own.flatMap((t) => tabBoxes(t)), 'NonZero'))));
      if (into.length) o = k(o.subtract(k(new W.CrossSection(into.flatMap((t) => tabBoxes(t, 2 * SEAM)), 'NonZero'))));
      cs.delete();
      return o.offset(0, 'Miter', 2);
    } finally { k.free(); }
  });
}

// What has to stay solid in tile i's lightweight windows: round the openings and
// behind its own tabs. [polygon, ...]
export function tabKeepOut(plan, i) {
  return (plan.tabs || []).flatMap((t) => (t.ib === i ? tabBoxes(t, 3.5) : t.ia === i ? [boxAt(t, -6, 1, t.z.NECK / 2 + 3)] : []));
}

// The exact outlines (GAP apart) and the fine ridges of all tiles, worked out
// once per plan: { S, R1, R2 } polygons per tile (R2: the ridge's wider foot).
// The tile with the lower number has the ridge, but round a tab it is always the
// tab itself.
function jointShapes(W, plan) {
  if (plan.joint) return plan.joint;
  const k = scope(), C = W.CrossSection;
  try {
    const N = plan.outlines.length;
    const EMPTY = k(k(C.square([1, 1])).subtract(k(C.square([2, 2], true))));
    const U = (list) => (list.length ? k(C.union(list)) : EMPTY);
    const off = (c, d, n = 48) => (c.isEmpty() ? c : k(c.offset(d, 'Round', 2, n)));
    const miter = (c, d) => k(c.offset(d, 'Miter', 2));
    const near = Array.from({ length: N }, () => []);
    for (const { ia, ib } of plan.seams) { near[ia].push(ib); near[ib].push(ia); }
    const base = plan.outlines.map((p) => k(new C(p, 'EvenOdd')));
    const own = (i) => plan.tabs.filter((t) => t.ia === i);
    // the tiles with their tabs, the inner corners at the root rounded
    const tabbed = base.map((b, i) => {
      const list = own(i);
      if (!list.length) return EMPTY;
      const tb = U(list.map((t) => {
        const { z } = t, rr = z.R;
        const head = off(k(new C([[[z.NL + rr, -z.HW / 2 + rr], [z.X - rr, -z.HW / 2 + rr], [z.X - rr, z.HW / 2 - rr], [z.NL + rr, z.HW / 2 - rr]]], 'Positive')), rr);
        const neck = k(new C([[[t.corner ? -BACK : -3, -z.NECK / 2], [z.NL + 1, -z.NECK / 2], [z.NL + 1, z.NECK / 2], [t.corner ? -BACK : -3, z.NECK / 2]]], 'Positive'));
        return k(k(k(head.add(neck)).rotate((t.ang * 180) / Math.PI)).translate([t.x, t.y]));
      }));
      return k(tb.add(k(off(off(k(b.add(tb)), 1), -1).intersect(off(tb, 2)))));
    });
    const extra = tabbed.map((e, i) => (e === EMPTY ? e : k(e.subtract(base[i]))));
    // the whole panel shared out with no gap, then the gap
    const full = [];
    base.forEach((b, i) => {
      let f = own(i).length ? k(b.add(tabbed[i])) : b;
      const rest = [...near[i].filter((j) => tabbed[j] !== EMPTY).map((j) => tabbed[j]), ...near[i].filter((j) => j < i).map((j) => full[j])];
      if (rest.length) f = k(f.subtract(U(rest)));
      full.push(f);
    });
    const S = full.map((f) => {
      const parts = k(miter(miter(f, 0.01), -GAP / 2 - 0.01)).decompose().map((p) => k(p)).filter((p) => p.area() > 0.5);
      return parts.length === 1 ? parts[0] : U(parts);
    });
    const R1 = [], R2 = [];
    for (let i = 0; i < N; i++) {
      const zone = extra[i] === EMPTY ? EMPTY : off(extra[i], 0.6);
      const hi = U(near[i].filter((j) => j > i).map((j) => full[j])), others = U(near[i].map((j) => full[j]));
      const foreign = U(near[i].filter((j) => extra[j] !== EMPTY).map((j) => off(extra[j], 0.9, 24)));
      const lim = k(k(hi.subtract(foreign)).add(k(others.intersect(zone))));
      const reach = k(lim.add(off(S[i], 0.03)));
      const ridge = (d, list) => {
        const band = off(S[i], d);
        let q = k(k(band.subtract(S[i])).intersect(lim));
        if (q.isEmpty()) return q;
        q = k(k(off(q, 0.35).intersect(band)).intersect(reach));
        const before = near[i].filter((j) => j < i).map((j) => list[j]).filter((c) => !c.isEmpty());
        if (before.length) q = k(q.subtract(off(U(before), 0.1)));
        return U(q.decompose().map((p) => k(p)).filter((p) => p.area() > 0.3));
      };
      R1.push(ridge(GAP + BITE, R1)); R2.push(ridge((GAP + BITE) / 2, R2));
    }
    // without the many needless points the offsets leave (they make the cuts slow)
    const clean = (list, e) => list.map((c) => (c.isEmpty() ? [] : polygonsOf(k(c.simplify(e)))));
    plan.joint = { near, S: clean(S, 0.005), R1: clean(R1, 0.01), R2: clean(R2, 0.01) };
    return plan.joint;
  } finally { k.free(); }
}

// The exact outline of tile i (CrossSection, the caller frees it)
export function jointOutline(W, plan, i) { return new W.CrossSection(jointShapes(W, plan).S[i], 'EvenOdd'); }

// A finished tile (from its exact outline) with its ridges, grooves, bevels, the
// tabs' slots and noses, and the grooves for its neighbours' noses.
export function joinTile(W, k, s, plan, i, man) {
  const J = jointShapes(W, plan), T = s.tileThickness, C = W.CrossSection, M = W.Manifold;
  const cs = (polys, rule = 'EvenOdd') => (polys.length ? k(new C(polys, rule)) : k(k(C.square([1, 1])).subtract(k(C.square([3, 3], true)))));
  const flat = (c, z0, z1, e = 0.008) => k(k(k(c.simplify(e)).extrude(z1 - z0)).translate([0, 0, z0]));
  // (mitred: round joins would add thousands of points)
  const off = (c, d) => (c.isEmpty() ? c : k(c.offset(d, 'Miter', 2)));
  const own = plan.tabs.filter((t) => t.ia === i), into = plan.tabs.filter((t) => t.ib === i);
  // a profile (x, z) as a bar `len` wide, at a tab's end
  const bar = (t, pts, len) => k(k(k(k(k(k(new C([pts], 'Positive')).extrude(len)).translate([0, 0, -len / 2])).rotate([90, 0, 0])).rotate([0, 0, (t.ang * 180) / Math.PI])).translate([t.x, t.y, 0]));
  const add = [], cut = [];
  const put = (list, c, z0, z1, e) => { if (!c.isEmpty()) list.push(flat(c, z0, z1, e)); };
  put(add, cs(J.R1[i]), T / 2 - 0.2, T / 2 + 0.2);
  put(add, cs(J.R2[i]), T / 2 - 0.3, T / 2 + 0.3);
  if (add.length) man = k(man.add(k(M.union(add))));
  if (J.near[i].length) {
    // the neighbours' outlines and ridges, only where they meet this tile
    const here = k(cs(J.S[i]).offset(1, 'Miter', 2));
    const all = (key) => { const c = cs(J.near[i].flatMap((j) => J[key][j]), 'NonZero'); return c.isEmpty() ? c : k(c.intersect(here)); };
    const nb = all('S'), g1 = all('R1'), g2 = all('R2');
    // bevels: the first layer squashes outwards, and the tiles find their way in
    const me = k(cs(J.S[i]).offset(0.3, 'Miter', 2));
    const foot = (d) => k(off(nb, GAP + d).intersect(me));
    put(cut, foot(0.3), -1, 0.2, 0.03); put(cut, foot(0.15), 0.1, 0.4, 0.02);
    // the lead-in and the groove for the neighbour's ridge
    put(cut, off(g1, 0.05), T - 0.4, T - 0.19); put(cut, off(g1, 0.2), T - 0.2, T + 0.5, 0.02);
    put(cut, off(g1, 0.04), T / 2 - 0.3, T / 2 + 0.3); put(cut, off(g2, 0.06), T / 2 - 0.42, T / 2 + 0.42);
  }
  for (const t of own) {
    const { z } = t, r = SLOT / 2, x = z.X - STRIP - r, y = z.SL / 2 - r;
    const hull = [];
    for (let n = 0; n <= 12; n++) { const a = (n / 12) * Math.PI; hull.push([x + r * Math.cos(a), y + r * Math.sin(a)]); }
    for (let n = 0; n <= 12; n++) { const a = Math.PI + (n / 12) * Math.PI; hull.push([x + r * Math.cos(a), -y + r * Math.sin(a)]); }
    cut.push(flat(cs([placeAt(t, hull)]), -1, T + 1));
  }
  if (cut.length) man = k(man.subtract(k(M.union(cut))));
  if (own.length) {
    man = k(man.add(k(M.union(own.map((t) => {
      const { X, nose, RW } = t.z, e = GAP / 2 + nose;
      return bar(t, [[X - 0.3, T / 2 - TIP - e - 0.3], [X + e, T / 2 - TIP], [X + e, T / 2 + TIP], [X - 0.3, T / 2 + TIP + e + 0.3]], RW);
    })))));
  }
  if (into.length) {
    man = k(man.subtract(k(M.union(into.map((t) => {
      const { X, nose, RW } = t.z, e = GAP / 2 + nose, g = e + 0.1, w = X + GAP / 2, m = GAP + 0.07;
      return bar(t, [[w - 0.3, T / 2 - TIP - e - 0.3 - m], [X + g, T / 2 - TIP + 0.03], [X + g, T / 2 + TIP - 0.03], [w - 0.3, T / 2 + TIP + e + 0.3 + m]], RW + 1);
    })))));
  }
  // crumbs left by the cuts (far below one printed line)
  const parts = k(man).decompose().map((p) => k(p));
  if (parts.length > 1) {
    const big = parts.filter((p) => p.getProperties().volume > 1);
    man = big.length === 1 ? big[0] : k(M.union(big));
  }
  return man;
}

// The locking pins, one kind per length: [{ length, count, mesh solid }]. They lie
// flat on the plate; the thin edge goes into the slot first.
export const pinLengths = (plan) => {
  const n = new Map();
  for (const t of plan.tabs || []) n.set(t.z.PIN, (n.get(t.z.PIN) || 0) + 1);
  return [...n].map(([length, count]) => ({ length, count })).sort((a, b) => b.length - a.length);
};
export function pinManifold(W, s, length) {
  const k = scope();
  try {
    const h = s.tileThickness - 0.4;
    const box = k(k(W.Manifold.cube([length, h, SLOT])).translate([-length / 2, -h / 2, 0]));
    return box.subtract(k(k(W.Manifold.cube([length + 2, 1.001, SLOT])).translate([-length / 2 - 1, -h / 2 - 0.001, 0.6])));
  } finally { k.free(); }
}
