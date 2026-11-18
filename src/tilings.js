// Grids: which tiling the pieces follow. Every grid is a list of cells, each a
// polygon in panel mm (pitch size: neighbouring cells touch; the pieces are
// these cells shrunk by half the gap). Hexagons and squares keep their lattice
// indices (i, j) so existing designs number and randomise exactly as before.
//
// New grids have the same area per piece as the hexagon of the same "piece
// size", so piece counts and prices stay comparable.
import { ccw, polygonArea, polygonCentroid } from './shapes.js';

export const GRIDS = {
  hex: 'Hexagons',
  square: 'Squares',
  triangle: 'Triangles',
  hat: 'Aperiodic monotile (hat)',
  house: 'Pentagons: houses (type 1)',
  cairo: 'Pentagons: Cairo (type 4)',
  trihex: 'Pentagons: trihex (type 3)',
  floret: 'Pentagons: floret (type 5)',
};

// Plural name of the pieces, for file names
export const GRID_PIECES = {
  hex: 'hexagons', square: 'squares', triangle: 'triangles', hat: 'hats',
  house: 'pentagons', cairo: 'pentagons', trihex: 'pentagons', floret: 'pentagons',
};

const S3 = Math.sqrt(3);
const hexArea = (pitch) => (S3 / 2) * pitch * pitch; // area of a hexagon `pitch` across flats

// Cells covering the rectangle |x| <= hw, |y| <= hh (panel mm):
// [{ i, j, x, y, poly }] with poly CCW, absolute, pitch size; (x, y) its centroid.
export function gridCells(s, hw, hh) {
  const pitch = s.cell + s.gap;
  switch (s.grid) {
    case 'square': return lattice(s, hw, hh, false);
    case 'triangle': return triangles(hexArea(pitch), hw, hh);
    case 'house': return houses(hexArea(pitch), hw, hh);
    case 'cairo': return cairo(hexArea(pitch), hw, hh);
    case 'trihex': return trihex(hexArea(pitch), hw, hh);
    case 'floret': return floret(hexArea(pitch), hw, hh);
    case 'hat': return hats(hexArea(pitch), hw, hh);
    default: return lattice(s, hw, hh, true);
  }
}

// ---------- hexagons and squares (the original lattice, same indices) ----------
function lattice(s, hw, hh, hex) {
  const pitch = s.cell + s.gap;
  const r = hex ? pitch / S3 : pitch / Math.SQRT2;
  const n = hex ? 6 : 4, off = hex ? Math.PI / 6 : Math.PI / 4;
  const px = pitch, py = hex ? pitch * S3 / 2 : pitch;
  const nx = Math.ceil((2 * hw) / px) + 2, ny = Math.ceil((2 * hh) / py) + 2;
  const out = [];
  for (let j = -ny; j <= ny; j++) for (let i = -nx; i <= nx; i++) {
    const x = i * px + (hex && (j & 1) ? px / 2 : 0), y = j * py;
    if (Math.abs(x) > hw + pitch || Math.abs(y) > hh + pitch) continue;
    const poly = [];
    for (let k = 0; k < n; k++) { const a = off + (k * 2 * Math.PI) / n; poly.push([x + r * Math.cos(a), y + r * Math.sin(a)]); }
    out.push({ i, j, x, y, poly });
  }
  return out;
}

// ---------- shared helpers for the other grids ----------
// keep cells near the rectangle, add centroid and reading-order indices
function finish(polys, hw, hh, area) {
  const size = Math.sqrt(area);
  const rowH = size * 0.75;
  const out = [];
  for (const raw of polys) {
    const poly = ccw(raw);
    const [x, y] = polygonCentroid(poly);
    if (Math.abs(x) > hw + 2 * size || Math.abs(y) > hh + 2 * size) continue;
    out.push({ i: Math.round(x * 16), j: Math.round(y / rowH), x, y, poly });
  }
  return out;
}

// repeat unit-cell polygons over lattice vectors a, b (already scaled)
function periodic(unit, a, b, hw, hh, area) {
  const extra = Math.hypot(...a) + Math.hypot(...b) + 2 * Math.sqrt(area);
  const reach = Math.hypot(hw, hh) + extra;
  // lattice steps needed to reach every point within `reach` of the centre
  const det = Math.abs(a[0] * b[1] - a[1] * b[0]);
  const span = Math.ceil((reach * Math.max(Math.hypot(...a), Math.hypot(...b))) / det) + 1;
  const polys = [];
  for (let m = -span; m <= span; m++) for (let n = -span; n <= span; n++) {
    const ox = m * a[0] + n * b[0], oy = m * a[1] + n * b[1];
    if (Math.abs(ox) > hw + extra || Math.abs(oy) > hh + extra) continue;
    for (const p of unit) polys.push(p.map(([x, y]) => [x + ox, y + oy]));
  }
  return finish(polys, hw, hh, area);
}

const scaled = (polys, k) => polys.map((p) => p.map(([x, y]) => [x * k, y * k]));

// ---------- triangles: equilateral, alternating up and down ----------
function triangles(area, hw, hh) {
  const a = Math.sqrt((4 * area) / S3), h = (a * S3) / 2;
  const polys = [];
  const nj = Math.ceil(hh / h) + 2, nk = Math.ceil((2 * hw) / a) + 3;
  for (let j = -nj; j <= nj; j++) {
    const yb = j * h - h / 2, yt = yb + h;
    for (let k = -nk; k <= nk; k++) {
      const x = (k * a) / 2;
      polys.push((k + j) & 1
        ? [[x - a / 2, yt], [x, yb], [x + a / 2, yt]]     // pointing down
        : [[x - a / 2, yb], [x + a / 2, yb], [x, yt]]);   // pointing up
    }
  }
  return finish(polys, hw, hh, area);
}

// ---------- type 1: "houses", rows pointing up and down, roofs interlocking ----------
function houses(area, hw, hh) {
  const w = Math.sqrt(area / 1.25); // square w x w plus a roof w/2 high
  const up = (x, y) => [[x, y], [x + w, y], [x + w, y + w], [x + w / 2, y + 1.5 * w], [x, y + w]];
  const down = (x, y) => [[x - w / 2, y + 2.5 * w], [x - w / 2, y + 1.5 * w], [x, y + w], [x + w / 2, y + 1.5 * w], [x + w / 2, y + 2.5 * w]];
  return periodic([up(0, 0), down(0, 0)], [w, 0], [0, 2.5 * w], hw, hh, area);
}

// ---------- type 4: Cairo. A square grid with a short bar in every square,
// horizontal and vertical in a checkerboard; equal sides when t solves
// 3t^2 + 2t - 2 = 0. Two pentagons per unit square. ----------
function cairo(area, hw, hh) {
  const t = (-2 + Math.sqrt(28)) / 6;
  const unit = [];
  for (let v = 0; v < 2; v++) for (let u = 0; u < 2; u++) {
    const cx = u + 0.5, cy = v + 0.5;
    if ((u + v) % 2 === 0) { // horizontal bar: top and bottom pentagons
      unit.push([[cx - t / 2, cy], [cx + t / 2, cy], [u + 1, v + 1], [cx, v + 1.5 - t / 2], [u, v + 1]]);
      unit.push([[cx + t / 2, cy], [cx - t / 2, cy], [u, v], [cx, v - 0.5 + t / 2], [u + 1, v]]);
    } else { // vertical bar: left and right pentagons
      unit.push([[cx, cy - t / 2], [cx, cy + t / 2], [u, v + 1], [u - 0.5 + t / 2, cy], [u, v]]);
      unit.push([[cx, cy + t / 2], [cx, cy - t / 2], [u + 1, v], [u + 1.5 - t / 2, cy], [u + 1, v + 1]]);
    }
  }
  const k = Math.sqrt(area / 0.5);
  return periodic(scaled(unit, k), [2 * k, 0], [0, 2 * k], hw, hh, area);
}

// ---------- type 3: every hexagon cut into three pentagons ----------
function trihex(area, hw, hh) {
  const R = Math.sqrt((2 * 3 * area) / (3 * S3)); // circumradius of a hexagon of area 3 * area
  const V = [], M = [];
  for (let k = 0; k < 6; k++) { const a = (k * Math.PI) / 3; V.push([R * Math.cos(a), R * Math.sin(a)]); }
  for (let k = 0; k < 6; k++) { const [x1, y1] = V[k], [x2, y2] = V[(k + 1) % 6]; M.push([(x1 + x2) / 2, (y1 + y2) / 2]); }
  const unit = [0, 2, 4].map((k) => [[0, 0], M[k], V[(k + 1) % 6], V[(k + 2) % 6], M[(k + 2) % 6]]);
  return periodic(unit, [1.5 * R, (R * S3) / 2], [0, R * S3], hw, hh, area);
}

// ---------- type 5: floret, six pentagons around a 60 degree corner ----------
export const FLORET_PENTAGON = [[0, 0], [1, 0], [1.25, S3 / 4], [1, S3 / 2], [0.5, S3 / 2]];
// flower centres sit on a triangular lattice, sqrt(21)/2 apart, turned by FLORET_TURN
export const FLORET_TURN = Math.atan(S3 / 9); // about 10.9 degrees (checked by a coverage test)
function floret(area, hw, hh) {
  const k = Math.sqrt(area / polygonArea(FLORET_PENTAGON));
  const unit = [];
  for (let r = 0; r < 6; r++) {
    const a = (r * Math.PI) / 3, c = Math.cos(a), sn = Math.sin(a);
    unit.push(FLORET_PENTAGON.map(([x, y]) => [k * (x * c - y * sn), k * (x * sn + y * c)]));
  }
  const L = (k * Math.sqrt(21)) / 2;
  const a1 = [L * Math.cos(FLORET_TURN), L * Math.sin(FLORET_TURN)];
  const a2 = [L * Math.cos(FLORET_TURN + Math.PI / 3), L * Math.sin(FLORET_TURN + Math.PI / 3)];
  return periodic(unit, a1, a2, hw, hh, area);
}

// ---------- the hat: aperiodic monotile ----------
// Substitution with H, T, P and F metatiles, after Smith, Myers, Kaplan and
// Goodman-Strauss, "An aperiodic monotile" (2023) and Kaplan's hatviz.
const hr3 = S3 / 2;
const pt = (x, y) => ({ x, y });
const hexPt = (x, y) => pt(x + 0.5 * y, hr3 * y);
const HAT = [hexPt(0, 0), hexPt(-1, -1), hexPt(0, -2), hexPt(2, -2), hexPt(2, -1), hexPt(4, -2), hexPt(5, -1),
  hexPt(4, 0), hexPt(3, 0), hexPt(2, 2), hexPt(0, 3), hexPt(0, 2), hexPt(-1, 2)];
const ident = [1, 0, 0, 0, 1, 0];
const mul = (A, B) => [A[0] * B[0] + A[1] * B[3], A[0] * B[1] + A[1] * B[4], A[0] * B[2] + A[1] * B[5] + A[2],
  A[3] * B[0] + A[4] * B[3], A[3] * B[1] + A[4] * B[4], A[3] * B[2] + A[4] * B[5] + A[5]];
const inv = (T) => {
  const det = T[0] * T[4] - T[1] * T[3];
  return [T[4] / det, -T[1] / det, (T[1] * T[5] - T[2] * T[4]) / det, -T[3] / det, T[0] / det, (T[2] * T[3] - T[0] * T[5]) / det];
};
const ttrans = (x, y) => [1, 0, x, 0, 1, y];
const trot = (a) => [Math.cos(a), -Math.sin(a), 0, Math.sin(a), Math.cos(a), 0];
const rotAbout = (p, a) => mul(ttrans(p.x, p.y), mul(trot(a), ttrans(-p.x, -p.y)));
const transPt = (M, P) => pt(M[0] * P.x + M[1] * P.y + M[2], M[3] * P.x + M[4] * P.y + M[5]);
const padd = (p, q) => pt(p.x + q.x, p.y + q.y);
const psub = (p, q) => pt(p.x - q.x, p.y - q.y);
const matchSeg = (p, q) => [q.x - p.x, p.y - q.y, p.x, q.y - p.y, q.x - p.x, p.y];
const matchTwo = (p1, q1, p2, q2) => mul(matchSeg(p2, q2), inv(matchSeg(p1, q1)));
function intersect(p1, q1, p2, q2) {
  const d = (q2.y - p2.y) * (q1.x - p1.x) - (q2.x - p2.x) * (q1.y - p1.y);
  const uA = ((q2.x - p2.x) * (p1.y - p2.y) - (q2.y - p2.y) * (p1.x - p2.x)) / d;
  return pt(p1.x + uA * (q1.x - p1.x), p1.y + uA * (q1.y - p1.y));
}
const HAT_TILE = { hat: true };
class Meta {
  constructor(shape) { this.shape = shape; this.children = []; }
  add(T, geom) { this.children.push({ T, geom }); }
  recentre() {
    let cx = 0, cy = 0;
    for (const p of this.shape) { cx += p.x; cy += p.y; }
    cx /= this.shape.length; cy /= this.shape.length;
    this.shape = this.shape.map((p) => pt(p.x - cx, p.y - cy));
    const M = ttrans(-cx, -cy);
    for (const ch of this.children) ch.T = mul(M, ch.T);
  }
}
const evalChild = (n, i, j) => transPt(n.children[i].T, n.children[i].geom.shape[j]);

function initMetas() {
  const H = new Meta([pt(0, 0), pt(4, 0), pt(4.5, hr3), pt(2.5, 5 * hr3), pt(1.5, 5 * hr3), pt(-0.5, hr3)]);
  H.add(matchTwo(HAT[5], HAT[7], H.shape[5], H.shape[0]), HAT_TILE);
  H.add(matchTwo(HAT[9], HAT[11], H.shape[1], H.shape[2]), HAT_TILE);
  H.add(matchTwo(HAT[5], HAT[7], H.shape[3], H.shape[4]), HAT_TILE);
  H.add(mul(ttrans(2.5, hr3), mul([-0.5, -hr3, 0, hr3, -0.5, 0], [0.5, 0, 0, 0, -0.5, 0])), HAT_TILE); // the mirrored one
  const T = new Meta([pt(0, 0), pt(3, 0), pt(1.5, 3 * hr3)]);
  T.add([0.5, 0, 0.5, 0, 0.5, hr3], HAT_TILE);
  const P = new Meta([pt(0, 0), pt(4, 0), pt(3, 2 * hr3), pt(-1, 2 * hr3)]);
  P.add([0.5, 0, 1.5, 0, 0.5, hr3], HAT_TILE);
  P.add(mul(ttrans(0, 2 * hr3), mul([0.5, hr3, 0, -hr3, 0.5, 0], [0.5, 0, 0, 0, 0.5, 0])), HAT_TILE);
  const F = new Meta([pt(0, 0), pt(3, 0), pt(3.5, hr3), pt(3, 2 * hr3), pt(-1, 2 * hr3)]);
  F.add([0.5, 0, 1.5, 0, 0.5, hr3], HAT_TILE);
  F.add(mul(ttrans(0, 2 * hr3), mul([0.5, hr3, 0, -hr3, 0.5, 0], [0.5, 0, 0, 0, 0.5, 0])), HAT_TILE);
  return [H, T, P, F];
}

const RULES = [['H'], [0, 0, 'P', 2], [1, 0, 'H', 2], [2, 0, 'P', 2], [3, 0, 'H', 2], [4, 4, 'P', 2], [0, 4, 'F', 3],
  [2, 4, 'F', 3], [4, 1, 3, 2, 'F', 0], [8, 3, 'H', 0], [9, 2, 'P', 0], [10, 2, 'H', 0], [11, 4, 'P', 2], [12, 0, 'H', 2],
  [13, 0, 'F', 3], [14, 2, 'F', 1], [15, 3, 'H', 4], [8, 2, 'F', 1], [17, 3, 'H', 0], [18, 2, 'P', 0], [19, 2, 'H', 2],
  [20, 4, 'F', 3], [20, 0, 'P', 2], [22, 0, 'H', 2], [23, 4, 'F', 3], [23, 0, 'F', 3], [16, 0, 'P', 2], [9, 4, 0, 2, 'T', 2],
  [4, 0, 'F', 3]];

function constructPatch(H, T, P, F) {
  const shapes = { H, T, P, F };
  const ret = new Meta([]);
  for (const r of RULES) {
    if (r.length === 1) ret.add(ident, shapes[r[0]]);
    else if (r.length === 4) {
      const poly = ret.children[r[0]].geom.shape, M = ret.children[r[0]].T;
      const Pp = transPt(M, poly[(r[1] + 1) % poly.length]), Q = transPt(M, poly[r[1]]);
      const nshp = shapes[r[2]], np = nshp.shape;
      ret.add(matchTwo(np[r[3]], np[(r[3] + 1) % np.length], Pp, Q), nshp);
    } else {
      const chP = ret.children[r[0]], chQ = ret.children[r[2]];
      const Pp = transPt(chQ.T, chQ.geom.shape[r[3]]), Q = transPt(chP.T, chP.geom.shape[r[1]]);
      const nshp = shapes[r[4]], np = nshp.shape;
      ret.add(matchTwo(np[r[5]], np[(r[5] + 1) % np.length], Pp, Q), nshp);
    }
  }
  return ret;
}

function constructMetatiles(patch) {
  const bps1 = evalChild(patch, 8, 2), bps2 = evalChild(patch, 21, 2);
  const rbps = transPt(rotAbout(bps1, (-2 * Math.PI) / 3), bps2);
  const p72 = evalChild(patch, 7, 2), p252 = evalChild(patch, 25, 2);
  const llc = intersect(bps1, rbps, evalChild(patch, 6, 2), p72);
  let w = psub(evalChild(patch, 6, 2), llc);
  const hOut = [llc, bps1];
  w = transPt(trot(-Math.PI / 3), w);
  hOut.push(padd(hOut[1], w));
  hOut.push(evalChild(patch, 14, 2));
  w = transPt(trot(-Math.PI / 3), w);
  hOut.push(psub(hOut[3], w));
  hOut.push(evalChild(patch, 6, 2));
  const nH = new Meta(hOut);
  for (const c of [0, 9, 16, 27, 26, 6, 1, 8, 10, 15]) nH.add(patch.children[c].T, patch.children[c].geom);
  const nP = new Meta([p72, padd(p72, psub(bps1, llc)), bps1, llc]);
  for (const c of [7, 2, 3, 4, 28]) nP.add(patch.children[c].T, patch.children[c].geom);
  const nF = new Meta([bps2, evalChild(patch, 24, 2), evalChild(patch, 25, 0), p252, padd(p252, psub(llc, bps1))]);
  for (const c of [21, 20, 22, 23, 24, 25]) nF.add(patch.children[c].T, patch.children[c].geom);
  const AAA = hOut[2], BBB = padd(hOut[1], psub(hOut[4], hOut[5]));
  const CCC = transPt(rotAbout(BBB, -Math.PI / 3), AAA);
  const nT = new Meta([BBB, CCC, AAA]);
  nT.add(patch.children[11].T, patch.children[11].geom);
  for (const m of [nH, nP, nF, nT]) m.recentre();
  return [nH, nT, nP, nF];
}

// hats of the level-n H metatile, centred on the origin, in hat units; cached
const hatCache = [];
function hatLevel(n) {
  if (hatCache[n]) return hatCache[n];
  let tiles = initMetas();
  for (let k = 0; k < n; k++) tiles = constructMetatiles(constructPatch(...tiles));
  const top = tiles[0];
  const polys = [];
  const walk = (node, M) => {
    for (const ch of node.children) {
      const T = mul(M, ch.T);
      if (ch.geom === HAT_TILE) polys.push(HAT.map((p) => { const q = transPt(T, p); return [q.x, q.y]; }));
      else walk(ch.geom, T);
    }
  };
  walk(top, ident);
  // how far from the centre the patch is complete: distance to its outline
  let reach = Infinity;
  const sh = top.shape;
  for (let i = 0; i < sh.length; i++) {
    const a = sh[i], b = sh[(i + 1) % sh.length];
    const dx = b.x - a.x, dy = b.y - a.y, len2 = dx * dx + dy * dy;
    const t = Math.max(0, Math.min(1, -(a.x * dx + a.y * dy) / len2));
    reach = Math.min(reach, Math.hypot(a.x + t * dx, a.y + t * dy));
  }
  hatCache[n] = { polys, reach };
  return hatCache[n];
}

function hats(area, hw, hh) {
  // every hat in the patch has the same size (the substitution halves the outline)
  const k = Math.sqrt(area / polygonArea(hatLevel(1).polys[0]));
  const need = (Math.hypot(hw, hh) + 3 * Math.sqrt(area)) / k;
  let lvl = hatLevel(1);
  for (let n = 2; lvl.reach < need && n <= 7; n++) lvl = hatLevel(n);
  return finish(scaled(lvl.polys, k), hw, hh, area);
}
