// The light frame: a shallow box behind the panel for LED strips. The wall
// is the panel's exact outline carried on backwards, so the light reaches the
// outermost blades. A strip cannot bend round every corner of it: it sticks to a low
// rail inside, which runs past the notches in wide arcs, shining inwards, and the
// light passes over the rail into the tips. A lip along its foot goes against the
// wall of the room (screw holes, a keyhole, a way out for the cable) and carries
// posts. Each post ends in the click pin the blades sit on: it goes right through
// a hole in the tile and snaps in just below the tile's front, under the blades.
// The frame is printed in segments, foot down, hooked together by dovetails.
// Coordinates: panel mm, z = 0 at the wall of the room, the tiles lie on z = depth.
import { mountDims, mountObstacles, clickPin, scope, fromManifold } from './csg.js';
import { pointInPolygon, edgeDistance } from './shapes.js';

export const frameColour = (s) => s.frameColor || '#ffffff'; // white throws the most light back into the box
const INSET = 3;        // the rail stays about this far inside the panel's outline
const STRIP_ROOM = 12;  // more for a strip on the rail's outer side, facing the wall
const BOW = 40;         // the rail runs in wide arcs past the notches of the edge: a strip has to follow it
const RAIL_H = 12;      // the rail's height above the foot, for strips up to 12 mm wide
const WALL = 2.4, FLOOR = 2.4, LIP = 26;
const MOAT = 4;         // the pin's moat in the post: fingers as long as in a 3 mm tile
const BOSS_WALL = 1.4, POST_R = 5, POST_IN = 12.5; // post: far enough from the wall for the strip
const CUT = 0.1, FIT = 0.12; // gap between two segments, and round a dovetail
const HOLE_WALL = 1.6;  // solid tile left round a pin's hole
const PIN_STEP = 90;    // about one pin per this much of the outline (two per tile at least)
export const MIN_DEPTH = 22;

export const lightOn = (s) => !!(s.lightFrame && s.mount !== false);
// How far the wall tiles reach past the outer pieces: their own frame, and an
// outward light frame offset (the tiles grow with it, so they cover the box)
export const tileFrame = (s) => Math.max(0, s.frameSize || 0) + (lightOn(s) ? Math.max(0, s.lightOffset || 0) : 0);
export const facesOut = (s) => s.ledFacing === 'out';
export const lightDepth = (s) => (lightOn(s) ? Math.max(MIN_DEPTH, s.lightDepth || 30) : 0);

const toXY = (loop) => Array.from(loop, (q) => (Array.isArray(q) ? q : [q.x ?? q[0], q.y ?? q[1]]));
const area2 = (P) => P.reduce((a, [x, y], i) => { const [u, v] = P[(i + 1) % P.length]; return a + x * v - u * y; }, 0);

// Pin height above the post and the hole's radius, from the tile's thickness
function pinDims(s) {
  const d = mountDims(s), h = s.tileThickness - 0.1;
  return { d, h, zb: h - (d.PIN_H - d.barbZ) };
}

// A closed outline walked by its length
function walk(P) {
  const at = [0];
  for (let i = 0; i < P.length; i++) { const [a, b] = P[i], [c, e] = P[(i + 1) % P.length]; at.push(at[i] + Math.hypot(c - a, e - b)); }
  const len = at[P.length];
  return {
    len,
    // the point at length t with the direction inwards (P runs counter-clockwise)
    point: (t) => {
      t = ((t % len) + len) % len;
      let lo = 0, hi = P.length - 1;
      while (lo < hi) { const m = (lo + hi + 1) >> 1; if (at[m] <= t) lo = m; else hi = m - 1; }
      const [a, b] = P[lo], [c, e] = P[(lo + 1) % P.length], l = at[lo + 1] - at[lo] || 1, f = (t - at[lo]) / l;
      const ux = (c - a) / l, uy = (e - b) / l;
      return { t, x: a + (c - a) * f, y: b + (e - b) * f, ux, uy, nx: -uy, ny: ux };
    },
  };
}
// Distance to the nearest edge of some outlines, FAR if it is further than that.
// The edges are sorted into squares: thousands of spots are measured
const FAR = 30;
function edgeFinder(loops) {
  const cells = new Map(), key = (i, j) => i * 100003 + j, c = (v) => Math.floor(v / FAR);
  for (const P of loops) for (let i = 0; i < P.length; i++) {
    const a = P[i], b = P[(i + 1) % P.length], seg = [a, b];
    for (let u = c(Math.min(a[0], b[0])) - 1; u <= c(Math.max(a[0], b[0])) + 1; u++) for (let v = c(Math.min(a[1], b[1])) - 1; v <= c(Math.max(a[1], b[1])) + 1; v++) {
      const q = key(u, v);
      if (!cells.has(q)) cells.set(q, []);
      cells.get(q).push(seg);
    }
  }
  return (x, y) => {
    let best = FAR;
    for (const [[ax, ay], [bx, by]] of cells.get(key(c(x), c(y))) || []) {
      const dx = bx - ax, dy = by - ay, t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)));
      best = Math.min(best, Math.hypot(ax + t * dx - x, ay + t * dy - y));
    }
    return best;
  };
}
// How far a spot is from a cut across the foot, its dovetail included
export function cutDistance(c, x, y) {
  const u = (x - c.x) * c.ux + (y - c.y) * c.uy, v = (x - c.x) * c.nx + (y - c.y) * c.ny;
  return Math.hypot(Math.max(0, -u, u - 7.2), Math.max(0, -v, v - LIP));
}
export const postRadius = (s) => mountDims(s).MOAT_R + BOSS_WALL;
const round = (t, len) => { const d = Math.abs(t) % len; return Math.min(d, len - d); };

// Plans the frame: plan.light = { depth, rings: [{ outline, cuts, segments }],
// pins: [{ x, y, tile, pieces }], screws, keyhole, cable, length }, or null.
export function planLight(W, s, plan, sections) {
  plan.light = null;
  if (!lightOn(s) || !sections.length) return;
  const k = scope(), { d } = pinDims(s);
  const need = d.GROOVE_R + HOLE_WALL;
  const light = { depth: lightDepth(s), rings: [], pins: [], screws: [], keyhole: null, cable: null, length: 0, loose: [] };
  try {
    const whole = k(k(W.CrossSection.union(sections.map((c) => k(c.offset(0.6, 'Miter', 2))))).offset(-0.6, 'Miter', 2));
    const tilesShape = k(new W.CrossSection(whole.toPolygons().map(toXY).filter((p) => area2(p) > 0), 'Positive'));
    // the wall: the tiles' outline (grown already for an outward offset), moved in
    // for an inward one, then rounded; it always stays under the tiles
    let filled = tilesShape;
    const inward = Math.max(0, -(s.lightOffset || 0)), sm = Math.max(0, s.lightSmooth || 0);
    if (inward) filled = k(filled.offset(-inward, 'Round', 2, 96));
    if (sm) filled = k(k(k(k(filled.offset(sm, 'Round', 2, 96)).offset(-2 * sm, 'Round', 2, 96)).offset(sm, 'Round', 2, 96)).intersect(tilesShape));
    if (inward || sm) filled = k(new W.CrossSection(k(filled.simplify(0.02)).toPolygons().map(toXY).filter((p) => area2(p) > 2 * 3000), 'Positive'));
    // the widest arcs that still follow the panel (narrower ones for narrow shapes)
    const inner = k(filled.offset(-(INSET + (facesOut(s) ? STRIP_ROOM : 0)), 'Miter', 2));
    let soft = null;
    for (const r of [BOW, 30, 20]) {
      soft = k(k(k(inner.offset(-r, 'Round', 2, 128)).offset(r + 25, 'Round', 2, 128)).offset(-25, 'Round', 2, 96));
      if (soft.area() > 0.88 * inner.area()) break;
    }
    const outer = k(k(soft.intersect(filled)).simplify(0.02));
    // one rail per island of the panel (the largest, if the panel has a narrow waist)
    const loops = filled.toPolygons().map(toXY).map((edge) => {
      const mine = k(outer.intersect(k(new W.CrossSection([edge], 'Positive')))).toPolygons().map(toXY).filter((p) => area2(p) > 2 * 3000);
      return { edge, outline: mine.sort((a, b) => area2(b) - area2(a))[0] };
    }).filter((l) => l.outline);
    const tiles = plan.tiles.map((t, i) => ({
      n: t.n, i, polys: sections[i].toPolygons().map(toXY), edge: edgeFinder(sections[i].toPolygons().map(toXY)), box: sections[i].bounds(),
      obst: s.clickMount ? t.pieces.flatMap((p) => mountObstacles(s, p)) : [], pieces: t.pieces,
    }));
    const inTile = (t, x, y) => {
      const { min, max } = t.box;
      if (x < min[0] + need || x > max[0] - need || y < min[1] + need || y > max[1] - need) return -1;
      const dist = t.edge(x, y);
      if (dist < need) return -1;
      return t.polys.reduce((odd, P) => (pointInPolygon(x, y, P) ? !odd : odd), false) ? dist : -1;
    };
    for (const { edge, outline } of loops) {
      const w = walk(outline), toWall = edgeFinder([outline]), ring = { edge, outline, cuts: [], length: w.len, glowFrom: facesOut(s) ? edge : outline };
      // how far it is from a spot on the rail out to the wall's outside
      const toEdge = edgeFinder([edge]);
      const reach = (q, u = 0) => {
        const x = q.x + q.ux * u, y = q.y + q.uy * u;
        let e = 0;
        while (e < 80 && pointInPolygon(x - q.nx * e, y - q.ny * e, edge)) e += Math.max(0.3, toEdge(x - q.nx * e, y - q.ny * e));
        return e;
      };
      // every spot for a pin along the lip
      const spots = new Map();
      for (let t = 0; t < w.len; t += 1.5) {
        const q = w.point(t);
        for (let into = POST_IN; into <= LIP - POST_R - 0.6; into += 1.3) {
          const x = q.x + q.nx * into, y = q.y + q.ny * into;
          if (toWall(x, y) < POST_IN - 0.05 || !pointInPolygon(x, y, outline)) continue;
          for (const tile of tiles) {
            const e = inTile(tile, x, y);
            if (e < need) continue;
            const room = Math.min(e - need, ...tile.obst.map(([ox, oy, r]) => Math.hypot(ox - x, oy - y) - r - d.GROOVE_R - 0.8));
            // on or near an edge of a blade's cell: solid tile, also with windows
            const near = Math.min(...tile.pieces.filter((p) => Math.hypot(p.x - x, p.y - y) < 2 * (p.R || s.cell))
              .map((p) => edgeDistance(x - p.x, y - p.y, p.cell)));
            if (room < 0 || !(near < 3 || !s.lightweight)) continue;
            if (!spots.has(tile)) spots.set(tile, []);
            spots.get(tile).push({ t, x, y, room });
          }
        }
      }
      const pins = [];
      for (const [tile, list] of spots) {
        // the tile's stretch of outline, starting after its longest break
        const ts = [...new Set(list.map((c) => c.t))].sort((a, b) => a - b);
        let start = ts[0], gap = ts[0] + w.len - ts.at(-1);
        ts.forEach((t, i) => { if (i && t - ts[i - 1] > gap) { gap = t - ts[i - 1]; start = t; } });
        const span = w.len - gap, want = Math.max(2, Math.round(span / PIN_STEP));
        for (let i = 0; i < want; i++) {
          const goal = start + (span * (i + 0.5)) / want;
          let best = null;
          for (const c of list) {
            if (pins.some((p) => Math.hypot(p.x - c.x, p.y - c.y) < 25)) continue;
            const v = round(c.t - goal, w.len) / 6 - 2 * Math.min(2, c.room);
            if (!best || v < best.v) best = { ...c, v };
          }
          if (!best) continue;
          pins.push({ x: best.x, y: best.y, t: best.t, tile: tile.n, room: best.room,
            // the blades over it: they go on last
            pieces: tile.pieces.filter((p) => pointInPolygon(best.x - p.x, best.y - p.y, p.cell) || edgeDistance(best.x - p.x, best.y - p.y, p.cell) < d.GROOVE_R).map((p) => p.n) });
        }
      }
      ring.pins = pins;
      const busy = pins.map((p) => [p.t, 15]);
      // the way out for the cable: at the bottom, near the middle
      const sample = []; for (let t = 0; t < w.len; t += 1) { const q = w.point(t); sample.push({ ...q, out: reach(q) }); }
      const clear = (t, r) => busy.every(([b, br]) => round(t - b, w.len) >= r + br);
      const y0 = Math.min(...sample.map((q) => q.y)), y1 = Math.max(...sample.map((q) => q.y));
      const xm = (Math.min(...sample.map((q) => q.x)) + Math.max(...sample.map((q) => q.x))) / 2;
      const low = sample.filter((q) => q.ny > 0.8 && clear(q.t, 0)).map((q) => ({ q, v: q.y - y0 + Math.abs(q.x - xm) * 0.5 + q.out })).sort((a, b) => a.v - b.v)[0]?.q;
      if (low) { ring.cable = low; busy.push([low.t, 10]); }
      // a keyhole at the top centre: the nail's head lies inside the box
      const lip = k(k(new W.CrossSection([outline], 'Positive')).offset(-LIP, 'Round', 2, 64)).toPolygons().map(toXY);
      const toLip = edgeFinder(lip);
      const fits = (x, y, r) => toWall(x, y) >= WALL + r && toLip(x, y) >= r
        && pointInPolygon(x, y, outline) && !lip.some((P) => pointInPolygon(x, y, P));
      for (const q of sample.filter((c) => c.ny < -0.9 && Math.abs(c.x - xm) < 30).sort((a, b) => Math.abs(a.x - xm) - Math.abs(b.x - xm))) {
        const nail = q.y - WALL - 4.5, y = nail - 12;
        if (!fits(q.x, nail, 4) || !fits(q.x, y, 6.5) || pins.some((p) => Math.hypot(p.x - q.x, Math.max(0, y - p.y, p.y - nail)) < POST_R + 7)) continue;
        ring.keyhole = { x: q.x, y, nailX: q.x, nailY: nail };
        busy.push([q.t, 9]);
        break;
      }
      // where to cut: pieces of about the same length that fit the build plate, the
      // cuts on a straight bit and away from the posts and from the tiles' seams
      const limit = s.plateSize - 12 - 8; // (a dovetail sticks out 7 mm)
      const good = sample.map((q) => {
        if (!clear(q.t, 0) || pins.some((p) => cutDistance(q, p.x, p.y) < postRadius(s) + 1)) return Infinity;
        // (only where the foot has its normal width)
        if (toWall(q.x + q.nx * (LIP + 3), q.y + q.ny * (LIP + 3)) < LIP + 1) return Infinity;
        // straight out through the wall, not along it
        if (q.out > 60 || Math.abs(reach(q, 3) - reach(q, -3)) > 7) return Infinity;
        const a = w.point(q.t - 14), b = w.point(q.t + 14), turn = Math.acos(Math.max(-1, Math.min(1, a.ux * b.ux + a.uy * b.uy)));
        const mx = q.x + q.nx * 6, my = q.y + q.ny * 6;
        const seam = Math.max(...tiles.map((t) => inTile(t, mx, my)));
        return turn * 40 + q.out / 2 + (seam < 0 ? 15 : Math.max(0, 15 - seam));
      });
      // the wall's corners, each with the spot of the rail nearest to it
      const corners = edge.map(([x, y]) => ({ x, y, t: sample.reduce((m, q) => { const d = (q.x - x) ** 2 + (q.y - y) ** 2; return d < m.d ? { d, t: q.t } : m; }, { d: Infinity }).t }));
      const boxOf = (a, b) => {
        let bx = [Infinity, Infinity, -Infinity, -Infinity];
        for (let t = a; t <= b; t += 3) { const q = w.point(t); for (const e of [0, LIP]) { const x = q.x + q.nx * e, y = q.y + q.ny * e; bx = [Math.min(bx[0], x), Math.min(bx[1], y), Math.max(bx[2], x), Math.max(bx[3], y)]; } }
        // (and the ones just past a cut: it can run slantwise through a tip)
        for (const { x, y, t } of corners) if ([t - w.len, t, t + w.len].some((v) => v >= a - 15 && v <= b + 15)) bx = [Math.min(bx[0], x), Math.min(bx[1], y), Math.max(bx[2], x), Math.max(bx[3], y)];
        return Math.max(bx[2] - bx[0], bx[3] - bx[1]);
      };
      const N = sample.length;
      if (boxOf(0, w.len) > s.plateSize - 12) {
        for (let n = Math.max(2, Math.floor(w.len / (3 * limit))); n < 80 && !ring.cuts.length; n++) {
          let best = null;
          const step = N / n, wob = Math.min(30, step / 4);
          for (let s0 = 0; s0 < step; s0 += 4) {
            const cuts = []; let v = 0;
            for (let i = 0; i < n; i++) {
              let c = null;
              for (let o = -wob; o <= wob; o += 2) { const j = ((Math.round(s0 + i * step + o) % N) + N) % N, g = good[j] + Math.abs(o) / 4; if (!c || g < c.g) c = { g, t: sample[j].t }; }
              v += c.g; cuts.push(c.t);
            }
            if (!(v < Infinity) || (best && v >= best.v)) continue;
            if (cuts.every((c, i) => boxOf(c, i + 1 < n ? cuts[i + 1] + (cuts[i + 1] < c ? w.len : 0) : cuts[0] + (cuts[0] <= c ? w.len : 0)) <= limit)) best = { v, cuts };
          }
          if (best) ring.cuts = best.cuts.map((t) => { const q = w.point(t); return { ...q, out: reach(q) }; });
        }
      }
      // wall screws: two per segment, on the lip
      if (s.screws > 0) {
        const n = Math.max(1, ring.cuts.length), at = ring.cuts.length ? ring.cuts.map((c) => c.t).sort((a, b) => a - b) : [0];
        const hr = s.screwDiameter + 0.3;
        for (let i = 0; i < n; i++) {
          const a = at[i], b = i + 1 < n ? at[i + 1] : at[0] + w.len;
          for (const f of [0.25, 0.75]) {
            let best = null;
            for (let t = a + 18; t < b - 18; t += 2) {
              const q = w.point(t), x = q.x + q.nx * 15, y = q.y + q.ny * 15;
              if (!fits(x, y, hr + 1.5) || pins.some((p) => Math.hypot(p.x - x, p.y - y) < d.MOAT_R + BOSS_WALL + hr + 2)) continue;
              if (ring.cuts.some((c) => cutDistance(c, x, y) < hr + 1.5)) continue;
              if (ring.keyhole && Math.hypot(x - ring.keyhole.x, y - ring.keyhole.y - 6) < 12 + hr + 2) continue;
              const v = Math.abs(t - a - f * (b - a));
              if (!best || v < best.v) best = { v, x, y };
            }
            if (best && !light.screws.some((q) => Math.hypot(q.x - best.x, q.y - best.y) < 30)) light.screws.push({ x: best.x, y: best.y });
          }
        }
      }
      light.rings.push(ring);
      light.pins.push(...pins);
      light.length += w.len;
    }
    // the segments: the lip cut across at every cut, with the dovetails
    for (const ring of light.rings) {
      const o = k(new W.CrossSection([ring.outline], 'Positive'));
      let lip = k(k(new W.CrossSection([ring.edge], 'Positive')).subtract(k(o.offset(-LIP, 'Round', 2, 64))));
      const local = (c, pts) => pts.map(([u, v]) => [c.x + c.ux * u + c.nx * v, c.y + c.uy * u + c.ny * v]);
      if (ring.cuts.length) lip = k(lip.subtract(k(new W.CrossSection(ring.cuts.map((c) => local(c, [[-CUT / 2, -c.out - 2], [CUT / 2, -c.out - 2], [CUT / 2, LIP + 4], [-CUT / 2, LIP + 4]])), 'NonZero'))));
      const parts = lip.decompose().map((p) => k(p)).filter((p) => p.area() > 20);
      const tail = (c) => k(new W.CrossSection([local(c, [[-2, 10.5], [0, 10.5], [7, 8.5], [7, 18.5], [0, 16.5], [-2, 16.5]])], 'NonZero'));
      ring.segments = parts.map((p) => {
        const poly = p.toPolygons().map(toXY), has = (x, y) => poly.reduce((odd, P) => (pointInPolygon(x, y, P) ? !odd : odd), false);
        let foot = p;
        for (const c of ring.cuts) {
          const [[ax, ay], [bx, by]] = local(c, [[-1, 13.5], [1, 13.5]]);
          if (has(ax, ay)) foot = k(foot.add(tail(c)));
          if (has(bx, by)) foot = k(foot.subtract(k(tail(c).offset(FIT, 'Miter', 2))));
        }
        return { area: poly, foot: foot.toPolygons().map(toXY), has };
      });
    }
    const held = new Set(light.pins.map((p) => p.tile));
    light.loose = plan.tiles.filter((t) => !held.has(t.n)).map((t) => t.n);
    let n = 0;
    light.segments = light.rings.flatMap((ring) => ring.segments.map((g) => ({ ...g, ring })))
      .sort((a, b) => Math.max(...b.area.flat().map((q) => q[1])) - Math.max(...a.area.flat().map((q) => q[1])) || a.area[0][0][0] - b.area[0][0][0])
      .map((g) => ({ ...g, n: ++n }));
    light.keyhole = light.rings.find((r) => r.keyhole)?.keyhole || null;
    light.pins.forEach((p, i) => { p.n = i + 1; });
    if (light.segments.length) plan.light = light;
  } finally { k.free(); }
}

// What must stay solid in a tile, and clear of numbers: [[x, y, r], ...]
export function lightHoles(s, plan, tile) {
  if (!plan.light) return [];
  const { d } = pinDims(s);
  return plan.light.pins.filter((p) => p.tile === tile.n).map((p) => [p.x, p.y, d.GROOVE_R]);
}

// The holes for the frame's pins, to cut from a tile (z = 0 at the tile's back):
// a lead-in, the bore, the cone that pulls the tile onto the frame, then open to
// the front.
export function lightHoleCuts(W, k, s, plan, tile) {
  const spots = lightHoles(s, plan, tile);
  if (!spots.length) return [];
  const { d, zb } = pinDims(s), T = s.tileThickness, dz = zb - d.barbZ;
  const r = d.SOCK_R, g = d.GROOVE_R;
  const cut = k(k(new W.CrossSection([[[0, -1], [r + d.MOUTH, -1], [r + d.MOUTH, 0], [r, d.MOUTH], [r, d.CONE_Z0 + dz], [g, d.G0 + dz], [g, T + 1], [0, T + 1]]], 'Positive')).revolve(48));
  return spots.map(([x, y]) => k(cut.translate([x, y, 0])));
}

// One segment of the frame. preview: plain posts, no pins' slots.
export function lightSegment(W, s, plan, seg, preview = false) {
  const k = scope(), C = W.CrossSection, M = W.Manifold;
  try {
    const { depth: D } = plan.light, { ring } = seg, { d, h } = pinDims(s);
    const band = (loop) => { const o = k(new C([loop], 'Positive')); return k(k(o.subtract(k(o.offset(-WALL, 'Miter', 2)))).intersect(k(new C(seg.area, 'EvenOdd')))); };
    const add = [k(k(new C(seg.foot, 'EvenOdd')).extrude(FLOOR)), k(band(ring.edge).extrude(D)), k(band(ring.outline).extrude(FLOOR + RAIL_H))], cut = [];
    const R = d.MOAT_R + BOSS_WALL, z1 = D - MOAT - 1.5, z0 = z1 - (R - POST_R);
    const mine = ring.pins.filter((p) => seg.has(p.x, p.y));
    if (mine.length) {
      const post = k(k(new C([[[0, 1], [POST_R + 1.5, 1], [POST_R + 1.5, FLOOR], [POST_R, FLOOR + 1.5], [POST_R, z0], [R, z1], [R, D], [0, D]]], 'Positive')).revolve(40));
      for (const p of mine) add.push(k(post.translate([p.x, p.y, 0])));
    }
    let man = k(M.union(add));
    if (mine.length) {
      const moat = k(M.cylinder(MOAT + 1, d.MOAT_R, d.MOAT_R, 48));
      const pin = preview ? k(M.cylinder(h + MOAT, d.PIN_R, d.PIN_R, 24).translate([0, 0, -MOAT])) : clickPin(W, k, d, MOAT, h);
      man = k(man.subtract(k(M.union(mine.map((p) => k(moat.translate([p.x, p.y, D - MOAT])))))));
      man = k(man.add(k(M.union(mine.map((p) => k(pin.translate([p.x, p.y, D])))))));
    }
    const hole = s.screwDiameter / 2 + 0.3, head = s.screwDiameter + 0.3, sink = Math.min(FLOOR - 0.4, head - hole);
    for (const q of plan.light.screws) if (seg.has(q.x, q.y)) {
      cut.push(k(M.cylinder(FLOOR + 2, hole, hole, 32).translate([q.x, q.y, -1])));
      cut.push(k(M.cylinder(sink + 0.01, head - sink, head, 32).translate([q.x, q.y, FLOOR - sink])));
    }
    const kh = ring.keyhole;
    if (kh && seg.has(kh.x, kh.y)) {
      cut.push(k(M.cylinder(FLOOR + 2, 5, 5, 40).translate([kh.x, kh.y, -1])));
      cut.push(k(M.cube([4.5, 12, FLOOR + 2]).translate([kh.x - 2.25, kh.y, -1])));
      cut.push(k(M.cylinder(FLOOR + 2, 2.25, 2.25, 32).translate([kh.nailX, kh.nailY, -1])));
    }
    const c = ring.cable;
    if (c && seg.has(c.x + c.nx, c.y + c.ny)) {
      cut.push(k(k(k(M.cube([10, c.out + 2 * WALL + 2, 6], true)).rotate([0, 0, (Math.atan2(c.uy, c.ux) * 180) / Math.PI])).translate([c.x + c.nx * (WALL - c.out / 2), c.y + c.ny * (WALL - c.out / 2), FLOOR + 3])));
    }
    if (cut.length) man = k(man.subtract(k(M.union(cut))));
    return { mesh: fromManifold(man), volume: man.getProperties().volume };
  } finally { k.free(); }
}

// The length of LED strip that fits round the inside, mm
export const stripLength = (plan) => plan.light.rings.reduce((a, r) => a + r.length - 2 * Math.PI * (WALL + 1), 0);
// Rough size of the frame for the filament estimate: { volume, area } of its walls
export const frameVolume = (plan) => plan.light.rings.reduce((a, r) => a + walk(r.edge).len * WALL * (plan.light.depth - FLOOR) + r.length * WALL * RAIL_H
  + (Math.abs(area2(r.edge)) - Math.abs(area2(r.outline))) / 2 * FLOOR + r.length * LIP * FLOOR, 0) + plan.light.pins.length * Math.PI * POST_R ** 2 * plan.light.depth;

// The frame on the map and the board template (X, Y: panel mm to picture mm)
export function lightSVG(s, plan, X, Y) {
  const L = plan.light;
  if (!L) return '';
  const f = (v) => v.toFixed(2), out = [];
  for (const r of L.rings) out.push(`<polygon points="${r.outline.map(([x, y]) => `${f(X(x))},${f(Y(y))}`).join(' ')}" fill="none" stroke="#e07b00" stroke-width="0.4" stroke-dasharray="2 2"/>`);
  for (const g of L.segments) {
    for (const loop of g.foot) out.push(`<polygon points="${loop.map(([x, y]) => `${f(X(x))},${f(Y(y))}`).join(' ')}" fill="none" stroke="#e07b00" stroke-width="0.6"/>`);
    const pts = g.area.flat(), cx = pts.reduce((a, p) => a + p[0], 0) / pts.length, cy = pts.reduce((a, p) => a + p[1], 0) / pts.length;
    out.push(`<text x="${f(X(cx))}" y="${f(Y(cy) + 4)}" font-size="11" text-anchor="middle" fill="#e07b00" font-family="Arial, sans-serif" font-weight="bold">F${g.n}</text>`);
  }
  for (const p of L.pins) out.push(`<circle cx="${f(X(p.x))}" cy="${f(Y(p.y))}" r="4" fill="none" stroke="#e07b00" stroke-width="0.6"/>`);
  for (const q of L.screws) out.push(`<circle cx="${f(X(q.x))}" cy="${f(Y(q.y))}" r="${f(s.screwDiameter)}" fill="none" stroke="#c62828" stroke-width="0.6"/><circle cx="${f(X(q.x))}" cy="${f(Y(q.y))}" r="0.8" fill="#c62828"/>`);
  if (L.keyhole) { const x = X(L.keyhole.nailX), y = Y(L.keyhole.nailY); out.push(`<path d="M${f(x - 5)},${f(y)}h10M${f(x)},${f(y - 5)}v10" stroke="#1b8a3a" stroke-width="0.8"/>`); }
  return out.join('\n');
}
