// Grid layout, shape masks, per-piece parameters and the no-touch check.
import { createFields } from './fields.js';
import { baseOutline, baseThickness, pointInPolygon, ccw,
  insetConvex, clipConvex, polygonArea, polygonCentroid, edgeDistance } from './shapes.js';
import { gridCells, MIN_VORONOI_PIECE } from './tilings.js';
import { getSilhouette, silInside, silDist, silOutline, silCoverage } from './silhouette.js';

export const DEFAULTS = {
  shape: 'rect',        // rect | oval | hexagon | arch | image (the silhouette of an uploaded picture)
  shapeFill: 0.5,       // image shape: share of a piece that must lie inside the silhouette to be kept
  edgeRefine: 0,        // 0..2: pieces cut by the outline are replaced by pieces 1/2 (and 1/4) the size
  width: 600,           // mm
  height: 450,          // mm
  grid: 'hex',          // hex | square | triangle | hat | house | cairo | trihex | floret | voronoi (tilings.js)
  voronoiSeed: 1,       // voronoi: which cell layout
  voronoiRegularity: 0.5, // voronoi: 0 = raw, organic cells, 1 = calm, even cells
  sizeVar: 0.5,         // voronoi: 0 = all about the piece size, 1 = from about 1/3 to 3x
  sizePattern: 'noise', // voronoi: where pieces get bigger (SIZE_PATTERNS in tilings.js)
  sizeFreq: 1.5,        // voronoi, patches: how many
  sizeAngle: 0,         // voronoi, gradient: towards which side pieces get bigger (degrees)
  sizeInvert: false,    // voronoi: swap big and small
  cell: 50,             // piece size across flats, mm
  gap: 1.5,             // gap between neighbouring pieces, mm
  edgeCut: 0,           // mm: trim the outer pieces along the outline moved this far inward (0 = off)
  edgeBladesFree: false, // with an edge cut: trimmed pieces keep their original tip (blade rises from the cut base to it)
  frameSize: 0,         // mm: the wall tiles reach this far past the outer pieces all round (a frame; 0 = off)
  // base plate
  base: 2,              // base plate thickness, mm
  baseSize: 1,          // 0.4..1 of the cell
  // surface
  minHeight: 6,
  maxHeight: 32,
  heightPattern: 'rings',
  imageX: 0,            // uploaded picture: its centre, -1..1 of half the panel width / height
  imageY: 0,
  imageScale: 1,        // 1 = covers the panel
  imageRotate: 0,       // degrees
  heightFreq: 1.5,
  heightPhase: 0,
  spiralArms: 3,         // number of arms of the spiral surface
  heightAngle: 30,
  heightInvert: false,
  centerX: 0,
  centerY: 0,
  dirCenterX: 0,         // lean centre (radial, converge, swirl, flow), normalised like the surface centre
  dirCenterY: 0,
  // blade
  bladeSize: 1,         // footprint size; 1 = touches the cell edge (or the base edge when snapped)
  tipCut: 0,
  tipCount: 1,          // points of the blade: 2..6 split its top into a crown
  notchDepth: 0.35,     // with several tips: depth of the V notches between them, fraction of the blade height
  tipSpread: 1,         // with several tips: how far out the points sit (1 = over the middle of their wedge, 0 = all in the centre)
  tipRound: 0,          // 0 = sharp cone tips, 1 = blunt, dome-like tips
  smoothTops: false,    // with a tip cut: tops tilt into one even surface (at tip cut 1 the corners also meet)
  concavity: 0,         // side profile: 0 straight, >0 hollow, <0 bulging
  twistAngle: 0,        // degrees the blade turns from bottom to top
  twistPattern: 'uniform',
  twistFreq: 1.5,            // 0 = sharp tip, 0.9 = flat top almost as big as the footprint
  dirPattern: 'swirl',
  dirAngle: 0,
  dirTwist: 0,
  dirFreq: 1.2,
  reach: 1.25,          // apex lean as multiple of blade radius (>1 overhangs the neighbour)
  bendy: false,         // lean as a bend (tip pulled, blade curves like rubber) instead of a straight slant
  // colour
  colorMode: 'height',
  colorCount: 3,
  colorFreq: 2,
  colorAngle: 0,
  palette: ['#1d3fbf', '#f2f0ea', '#e2462c', '#f2b31c', '#1f8a6e', '#232323'],
  brands: [],           // filament makers the colours come from ([] = any RGB colour)
  seed: 7,
  // back of the pieces
  backNumbers: true,
  numberDepth: 0.6,
  // modular wall tiles
  mount: true,
  tileThickness: 4,
  lightFrame: false,     // a box behind the panel for LED strips (src/lightframe.js)
  lightDepth: 30,        // its depth, mm
  lightOffset: 0,        // mm: the frame's wall moved out (the wall tiles grow with it) or in (-)
  lightSmooth: 0,        // mm: rounds the wall's outline (it stays under the tiles)
  ledFacing: 'in',       // the strip shines 'in' to the middle, or 'out' onto the frame's wall
  frameColor: '#ffffff', // its filament: a light one throws the light back into the box
  lightGlow: true,       // preview: the LEDs switched on
  ledColor: '#ffe2b8',   // the LED strip's light (warm white); preview only
  roomLight: 100,        // preview: the light in the room, % (the light switch)
  tileSize: 240,
  tileColor: '#f2f0ea',
  screws: 2,
  screwDiameter: 4,
  clickMount: true,
  connectors: 2,         // click-in tabs per tile seam (one more on long seams)
  keyhole: true,        // a keyhole slot in the top-centre tile to hang the panel on one nail
  lightweight: true,    // windows through the tiles under the pieces
  rimWidth: 3,          // mm of tile kept around each window
  spokeWidth: 2.5,      // mm, spokes from the rim to each click pin
  showPieces: true,     // preview only: hide the pieces to see the mounting
  fullDetail: false,    // preview only: wall tiles with their real click pins (slow)
  fitClearance: 0.05,
  // scale figure (preview only)
  human: true,
  humanHeight: 175,     // cm
  hangHeight: 150,      // cm, art centre above the floor
  // wooden board (preview only)
  board: false,
  boardShape: 'rect',   // rect | panel | circle | triangle | hexagon | octagon | polygon
  boardSides: 6,
  boardThickness: 18,
  boardMargin: 80,
  boardRotate: 0,
  wood: 'oak',
  craft: 'filament',    // what the pieces are made of: filament (3D print) | wood
  // filament estimate (match your slicer)
  material: 'pla',
  wallThickness: 0.9,   // e.g. 2 walls x 0.45 mm
  topBottom: 0.8,
  infill: 15,           // %
  plateSize: 256,
  plateSpacing: 3,
};

const CLEARANCE = 1.2; // mm between blades of different pieces
const CENTRED = ['radial', 'converge', 'swirl'];

// the silhouette when the panel takes its shape from a picture (else null)
const silOf = (s) => (s.shape === 'image' ? getSilhouette() : null);

function insideShape(s, x, y, m) {
  const sil = silOf(s);
  if (sil) return m > 0 ? silDist(sil, s, x, y) >= m : silInside(sil, s, x, y);
  const a = s.width / 2 - m, b = s.height / 2 - m;
  if (a <= 0 || b <= 0) return false;
  switch (s.shape) {
    case 'oval': return (x / a) ** 2 + (y / b) ** 2 <= 1;
    case 'hexagon': return Math.abs(y) <= b && Math.abs(x) <= a - Math.abs(y) * (a / 2) / b;
    case 'arch': {
      const r = a, yc = b - r;
      if (y < -b) return false;
      if (y <= yc) return Math.abs(x) <= a;
      return x * x + (y - yc) ** 2 <= r * r;
    }
    default: return Math.abs(x) <= a && Math.abs(y) <= b;
  }
}

export function shapeOutline(s, steps = 96) {
  const a = s.width / 2, b = s.height / 2;
  const pts = [];
  const sil = silOf(s);
  if (sil && sil.outline.length >= 3) return silOutline(sil, s);
  switch (s.shape) {
    case 'oval':
      for (let k = 0; k < steps; k++) { const t = (k / steps) * Math.PI * 2; pts.push([a * Math.cos(t), b * Math.sin(t)]); }
      break;
    case 'hexagon':
      pts.push([a, 0], [a / 2, b], [-a / 2, b], [-a, 0], [-a / 2, -b], [a / 2, -b]);
      break;
    case 'arch': {
      const r = a, yc = b - r;
      pts.push([a, -b]);
      for (let k = 0; k <= steps / 2; k++) { const t = (k / (steps / 2)) * Math.PI; pts.push([r * Math.cos(t), yc + r * Math.sin(t)]); }
      pts.push([-a, -b]);
      break;
    }
    default: pts.push([a, -b], [a, b], [-a, b], [-a, -b]);
  }
  return pts;
}

// Edge cut: the panel outline moved inward until it just touches the outermost
// pieces (startInset, mm), then s.edgeCut mm further. Outer pieces are trimmed
// along it. null when the cut is off (0).
export function cutOutline(s, startInset = 0) {
  if (!(s.edgeCut > 0) || silOf(s)) return null; // the cut needs a convex outline
  const limit = Math.min(s.width, s.height) / 2 - 5;
  return insetConvex(ccw(shapeOutline(s)), Math.min(startInset + s.edgeCut, limit));
}

// A piece's base plate outline (panel frame, relative to its centre), trimmed
// by the edge cut. null when the piece has no base plate.
export function pieceBase(s, p) {
  if (p.baseClip !== undefined) return p.baseClip;
  return baseOutline(s, p.theta, p.cell);
}


const toLean = (pts, theta) => {
  const c = Math.cos(-theta), sn = Math.sin(-theta);
  return pts.map(([x, y]) => [x * c - y * sn, x * sn + y * c]);
};

// Blade footprint in mm, lean frame (+x = lean), CCW.
export function bladeFootprint(s, p) {
  if (p.foot) return p.foot;
  // follow this piece's base outline (trimmed on cut edge pieces), turned into the lean frame
  const k = s.bladeSize;
  const src = p.snapClip || baseOutline(s, p.theta, p.cell);
  return ccw(toLean(src, p.theta).map(([x, y]) => [x * k, y * k]));
}

// Highest point of piece q's blade above panel point (X, Y), or -Infinity.
// The blade is a loft: at level t in [0,1] its outline is t*(L,0) + (1 - t*(1-c)) * footprint.
// Point (bx, by) of the footprint at loft level t, in the piece's lean frame.
// The outline moves t of the way to the tip, shrinks towards the tip cut and
// turns by t * twist around its own centre.
// Side profile: height fraction at loft level t. 0 = straight sides,
// positive = hollow (stays low, then rises steeply), negative = bulging.
export function profileExponent(s) {
  const c = s.concavity || 0;
  return c >= 0 ? 1 + c : 1 / (1 - c);
}
export function profile(s, t) {
  const e = profileExponent(s);
  return e === 1 ? t : Math.pow(t, e);
}

// How far the front edge may move outwards over the blade's height h (mm):
// at every level t its outward shift D*t must stay below the height there + slack.
const OVERHANG_SLACK = 1.5;
export const OVERHANG_WARN = 0.5;  // mm past 45 degrees (+ slack): may need supports
export const OVERHANG_ERROR = 3;   // mm: will not print cleanly without supports
// Lean along the height: how far (fraction of L) the blade's middle has moved
// at loft level t. Straight: t (a sheared blade). Bendy: the tip is pulled and
// the blade bends like rubber: upright at the base, curving ever more towards
// the tip (a cantilever pulled at its end, t^2 (3 - t) / 2).
export function leanAt(s, t) {
  return s.bendy ? (t * t * (3 - t)) / 2 : t;
}
// Longest lean L (mm) that keeps the front edge printable: at every level t the
// edge moves out by leanAt(t) * L, minus what the tip cut pulls it in
// (t * (1 - tipCut) * mFront, mFront = front-most footprint point), and that
// must stay below the height there + slack (45 degrees).
// A crowned blade (p.crown) pulls its front in less near the top: pass p to
// measure it on the real loft.
export function maxLean(s, h, mFront, p) {
  let best = Infinity;
  const pull = (1 - s.tipCut) * mFront;
  const flat = p && p.crown ? { ...p, L: 0, twist: 0 } : null;
  for (let k = 1; k <= 40; k++) {
    const t = k / 40;
    const back = flat ? mFront - Math.max(...p.foot.map(([fx, fy]) => loftPoint(s, flat, t, fx, fy)[0]))
      : s.tipRound > 0 ? (1 - tipShrink(s, t)) * mFront : t * pull;
    best = Math.min(best, (profile(s, t) * h + OVERHANG_SLACK + back) / leanAt(s, t));
  }
  return best;
}

// Tip roundness: the outline's scale over the part of the loft that runs to a
// tip (u 0..1). Round 0: straight (1 - u, a cone); more round: (1 - u)^q with q
// down to 0.4, so the sides turn steep near the top and the tip is blunt, like
// a dome. Down to the tip cut, never below.
const roundExp = (s) => 1 - 0.6 * Math.min(1, Math.max(0, s.tipRound || 0));
export function tipShrink(s, u) {
  const q = roundExp(s);
  const g = q === 1 ? 1 - u : Math.pow(Math.max(0, 1 - u), q);
  return s.tipCut + (1 - s.tipCut) * g;
}
// Loft level of ring v (0..1) when the rings are spaced evenly in tipShrink:
// a rounded tip gets its rings close together near the top.
export function tipLevel(s, v) {
  const q = roundExp(s);
  return q === 1 ? v : 1 - Math.pow(1 - v, 1 / q);
}

// Crown (s.tipCount > 1): up to loft level t0 the blade is lofted as usual.
// There its cross-section splits into tipCount wedges around the loft centre
// (sector borders at b0 + j * step), and above t0 each wedge lofts on to its
// own point over its centroid (or shrinks towards it by the tip cut), so V
// notches open between the points, down to t0. Sets the footprint with the
// points where the borders cross it added, and returns { N, t0, sc0, b0, step,
// c: wedge centroids (relative to the loft centre), wedges: footprint indices,
// -1 = the centre }, or null.
function crownOf(s, p) {
  const N = Math.round(s.tipCount || 1), d = Math.min(1, s.notchDepth || 0);
  if (N < 2 || d <= 0.001) return null;
  const e = profileExponent(s);
  const t0 = Math.pow(1 - d, 1 / e); // profile(t0) = 1 - notch depth
  const [cx, cy] = p.lc || [0, 0];
  const step = (2 * Math.PI) / N, b0 = Math.PI / 2 + step / 2; // one point straight up
  const foot = p.foot, n = foot.length, EPS = 1e-6;
  const cross = (ax, ay, bx, by) => ax * by - ay * bx;
  const hits = foot.map(() => []); // per edge: [s along the edge, border j]
  for (let j = 0; j < N; j++) {
    const a = b0 + j * step, ux = Math.cos(a), uy = Math.sin(a);
    let best = null;
    for (let k = 0; k < n; k++) {
      const A = foot[k], B = foot[(k + 1) % n];
      const ex = B[0] - A[0], ey = B[1] - A[1], wx = A[0] - cx, wy = A[1] - cy;
      const den = cross(ux, uy, ex, ey);
      if (Math.abs(den) < 1e-12) continue;
      const r = cross(wx, wy, ex, ey) / den, u = cross(wx, wy, ux, uy) / den;
      if (r > EPS && u >= -EPS && u <= 1 + EPS && (!best || r < best.r)) best = { r, k, u };
    }
    if (!best) return null;
    if (best.u > 1 - EPS) hits[(best.k + 1) % n].push([0, j]);
    else hits[best.k].push([Math.max(0, best.u), j]);
  }
  const out = [], at = new Array(N);
  for (let k = 0; k < n; k++) {
    const A = foot[k], B = foot[(k + 1) % n];
    out.push(A);
    for (const [u, j] of hits[k].sort((x, y) => x[0] - y[0])) {
      if (u < EPS) { at[j] = out.length - 1; continue; }
      out.push([A[0] + (B[0] - A[0]) * u, A[1] + (B[1] - A[1]) * u]);
      at[j] = out.length - 1;
    }
  }
  // the borders must cross the outline in turn (a footprint star-shaped about its centre)
  const m = out.length, rel = (i) => (at[i] - at[0] + m) % m;
  for (let j = 1; j < N; j++) if (!(rel(j) > rel(j - 1))) return null;
  const wedges = [], c = [];
  for (let j = 0; j < N; j++) {
    const idx = [-1];
    for (let i = at[j]; ; i = (i + 1) % m) { idx.push(i); if (i === at[(j + 1) % N]) break; }
    wedges.push(idx);
    const [gx, gy] = polygonCentroid(idx.map((i) => (i < 0 ? [0, 0] : [out[i][0] - cx, out[i][1] - cy])));
    const k = s.tipSpread ?? 1;
    c.push([gx * k, gy * k]); // where the point sits (tip spread 1: over the wedge's middle)
  }
  p.foot = out;
  return { N, t0, sc0: 1 - t0 * (1 - s.tipCut), b0, step, c, wedges };
}
// Which wedge of the crown a point (relative to the loft centre) is in.
export function crownSector(cr, dx, dy) {
  const a = (((Math.atan2(dy, dx) - cr.b0) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
  return Math.min(cr.N - 1, Math.floor(a / cr.step));
}

// The loft centre is the cell centre, or on a trimmed edge piece the middle of
// what is left (p.lc, lean frame), so its blade rises over the piece itself.
// j: the crown wedge the point belongs to (found from its direction if not given).
export function loftPoint(s, p, t, bx, by, j) {
  const cr = p.crown;
  const a = p.twist * t, c = Math.cos(a), sn = Math.sin(a);
  const [cx, cy] = p.lc || [0, 0];
  let dx = bx - cx, dy = by - cy, sc;
  if (cr && t > cr.t0) {
    if (j === undefined) j = crownSector(cr, dx, dy);
    const w = tipShrink(s, (t - cr.t0) / (1 - cr.t0));
    const [ox, oy] = cr.c[j];
    dx = ox + (dx - ox) * w; dy = oy + (dy - oy) * w;
    sc = cr.sc0;
  } else sc = cr ? 1 - t * (1 - s.tipCut) : tipShrink(s, t);
  return [cx + leanAt(s, t) * p.L + sc * (dx * c - dy * sn), cy + sc * (dx * sn + dy * c)];
}
// A point of crown wedge j at loft level t: [x, y, z], lean frame.
export function crownPoint(s, p, t, bx, by, j) {
  return [...loftPoint(s, p, t, bx, by, j), baseThickness(s) + profile(s, t) * p.h];
}
// Corner k of the footprint carried up to loft level t, with the tip snap
// (p.snap: per corner [dx, dy, dz] at the tip, lean frame) blended in along
// the height. [x, y, z], lean frame, z from the wall.
export function ringPoint(s, p, t, k) {
  const [bx, by] = p.foot[k];
  const [x, y] = loftPoint(s, p, t, bx, by);
  const z = baseThickness(s) + profile(s, t) * p.h;
  const d = p.snap && p.snap[k];
  return d ? [x + d[0] * t, y + d[1] * t, z + d[2] * t] : [x, y, z];
}
export function apexPoint(p) {
  const [cx, cy] = p.lc || [0, 0];
  return [cx + p.L, cy];
}

export function bladeTopZ(s, q, X, Y) {
  const t = bladeTopLevel(s, q, X, Y);
  return t < 0 ? -Infinity : baseThickness(s) + profile(s, t) * q.h;
}
// The loft level t (0..1) of the blade's top over a panel point, -1 when off the blade.
export function bladeTopLevel(s, q, X, Y) {
  const foot = q.foot;
  const dx = X - q.x, dy = Y - q.y;
  if (Math.hypot(dx, dy) > q.extR + 0.01) return -1;
  const c = Math.cos(-q.theta), sn = Math.sin(-q.theta);
  const lx = dx * c - dy * sn, ly = dx * sn + dy * c;
  const STEPS = 10;
  for (let k = STEPS; k >= 0; k--) {
    const t = k / STEPS;
    const sc = q.crown ? 1 - t * (1 - s.tipCut) : tipShrink(s, t);
    const [qcx, qcy] = q.lc || [0, 0];
    const lean = leanAt(s, t) * q.L;
    const cr = q.crown;
    if (cr && t > cr.t0) {
      // undo lean, twist and the shrink up to t0, then each wedge's own shrink
      if (cr.sc0 < 1e-3) continue;
      const px = (lx - qcx - lean) / cr.sc0, py = (ly - qcy) / cr.sc0;
      const a = -q.twist * t, c2 = Math.cos(a), s2 = Math.sin(a);
      const rx = px * c2 - py * s2, ry = px * s2 + py * c2;
      const w = tipShrink(s, (t - cr.t0) / (1 - cr.t0));
      for (let j = 0; j < cr.N; j++) {
        const [ox, oy] = cr.c[j];
        if (w < 1e-3) { if (Math.hypot(rx - ox, ry - oy) * cr.sc0 < 0.5) return t; continue; }
        const fx = ox + (rx - ox) / w, fy = oy + (ry - oy) / w;
        if (crownSector(cr, fx, fy) === j && pointInPolygon(qcx + fx, qcy + fy, foot)) return t;
      }
      continue;
    }
    if (sc < 1e-3) { if (Math.hypot(lx - qcx - lean, ly - qcy) < 0.5) return t; continue; }
    const px = (lx - qcx - lean) / sc, py = (ly - qcy) / sc;
    const a = -q.twist * t, c2 = Math.cos(a), s2 = Math.sin(a);
    if (pointInPolygon(qcx + px * c2 - py * s2, qcy + px * s2 + py * c2, foot)) return t;
  }
  return -1;
}

// Edge cut: check the (twisted, curved) loft level by level against the cut line
// and shorten the lean or twist less until the whole blade stays inside.
function fitInsideCut(s, p) {
  const rel = p.rel;
  const ct = Math.cos(p.theta), st = Math.sin(p.theta);
  const inPanel = ([lx, ly]) => pointInPolygon(lx * ct - ly * st, lx * st + ly * ct, rel);
  const LEVELS = 28;
  const inside = () => {
    for (let k = 1; k <= LEVELS; k++) {
      for (const [fx, fy] of p.foot) if (!inPanel(loftPoint(s, p, k / LEVELS, fx, fy))) return false;
    }
    return inPanel(apexPoint(p));
  };
  let guard = 0, changed = false;
  while (!inside() && guard++ < 40) {
    changed = true;
    const tw = p.twist; p.twist = 0; const leanOk = inside(); p.twist = tw;
    if (tw && (leanOk || p.L <= 0.3)) {
      p.twist *= 0.8;
      if (Math.abs(p.twist) < 0.01) p.twist = 0;
    } else {
      p.L *= 0.85;
      if (p.L < 0.3) p.L = 0;
    }
  }
  if (!inside()) { p.L = 0; p.twist = 0; changed = true; }
  if (changed) p.cutLimited = true;
  return changed;
}

// Printability check for every finished piece: at 12 heights, how far the
// blade's outline reaches out past its footprint in each of 12 directions,
// against what a 45 degree wall (plus the slack a printer bridges) allows.
// Catches lean, twist, bulging sides and free edge blades alike.
// Returns the worst excess in mm (<= 0: prints without supports).
export function overhangCheck(s, p) {
  const LEVELS = 12, DIRS = 12;
  const dirs = [];
  for (let k = 0; k < DIRS; k++) { const a = (k / DIRS) * Math.PI * 2; dirs.push([Math.cos(a), Math.sin(a)]); }
  const e0 = dirs.map(([ux, uy]) => Math.max(...p.foot.map(([fx, fy]) => fx * ux + fy * uy)));
  let worst = -Infinity;
  for (let i = 1; i <= LEVELS; i++) {
    const t = i / LEVELS;
    const pts = p.foot.map((_, k) => ringPoint(s, p, t, k));
    // a snapped corner may sit lower: allow for the lowest one
    const dzMin = p.snap ? Math.min(0, ...p.snap.map((d) => (d ? d[2] : 0))) : 0;
    const allowed = profile(s, t) * p.h + dzMin * t + OVERHANG_SLACK;
    dirs.forEach(([ux, uy], k) => {
      let e = -Infinity;
      for (const [lx, ly] of pts) e = Math.max(e, lx * ux + ly * uy);
      worst = Math.max(worst, e - e0[k] - allowed);
    });
  }
  return worst;
}


// Smooth tops (s.smoothTops, with a tip cut): every corner of a cut tip moves
// to the height of a smooth surface through the tips around it (a Gaussian
// average of the neighbouring tip heights, about one piece wide), so the flat
// tops tilt into one even surface even where corners stay apart. At tip cut 1
// (tops as big as the footprints) the corners also meet their neighbours'
// (within a third of a piece): corners are grouped closest first, one group never takes two corners of
// the same piece, and every corner of a group goes to the group's middle, then
// back towards its own tip by half the gap, so the pieces still do not touch.
// Sets p.snap (per footprint corner [dx, dy, dz], lean frame).
function smoothTops(s, pieces, pitch) {
  const r = s.tipCut >= 0.999 ? 0.35 * pitch : 0, zb = baseThickness(s);
  const pts = [];
  for (const p of pieces) {
    const c = Math.cos(p.theta), sn = Math.sin(p.theta);
    p.topPts = p.foot.map(([bx, by], k) => {
      const [lx, ly] = loftPoint(s, p, 1, bx, by);
      const q = { id: pts.length, p, k, x: p.x + lx * c - ly * sn, y: p.y + lx * sn + ly * c, z: zb + p.h };
      pts.push(q);
      return q;
    });
    p.topC = [p.topPts.reduce((a, q) => a + q.x, 0) / p.foot.length, p.topPts.reduce((a, q) => a + q.y, 0) / p.foot.length];
  }
  // the smooth surface: tip heights of the pieces around, weighted by distance
  const sigma = 0.55 * pitch, reach = 1.8 * pitch;
  const ph = new Map(), key = (x, y) => x + ',' + y;
  for (const p of pieces) { const k = key(Math.floor(p.x / reach), Math.floor(p.y / reach)); if (!ph.has(k)) ph.set(k, []); ph.get(k).push(p); }
  for (const q of pts) {
    let wz = 0, w = 0;
    const bx = Math.floor(q.x / reach), by = Math.floor(q.y / reach);
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) for (const o of ph.get(key(bx + dx, by + dy)) || []) {
      const d = Math.hypot(o.x - q.x, o.y - q.y);
      if (d > reach) continue;
      const wt = Math.exp(-(d * d) / (2 * sigma * sigma));
      wz += wt * (zb + o.h); w += wt;
    }
    q.zs = w > 0 ? wz / w : q.z;
  }
  const setMove = (q, tx, ty, tz) => {
    const p = q.p, c = Math.cos(-p.theta), sn = Math.sin(-p.theta);
    const dx = tx - q.x, dy = ty - q.y;
    if (!p.snap) p.snap = p.foot.map(() => null);
    p.snap[q.k] = [dx * c - dy * sn, dx * sn + dy * c, tz - q.z];
  };
  for (const q of pts) setMove(q, q.x, q.y, q.zs);
  // tip snap: pairs of corners of different pieces closer than r (spatial hash)
  if (r > 0) {
    const hash = new Map();
    pts.forEach((q) => { const k = key(Math.floor(q.x / r), Math.floor(q.y / r)); if (!hash.has(k)) hash.set(k, []); hash.get(k).push(q); });
    const pairs = [];
    for (const q of pts) {
      const bx = Math.floor(q.x / r), by = Math.floor(q.y / r);
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) for (const o of hash.get(key(bx + dx, by + dy)) || []) {
        if (o.p === q.p || o.id <= q.id) continue;
        const d = Math.hypot(o.x - q.x, o.y - q.y);
        if (d < r) pairs.push([d, q, o]);
      }
    }
    pairs.sort((a, b) => a[0] - b[0]);
    // union-find; a group keeps the set of pieces it holds
    const parent = pts.map((q) => q.id), members = new Map(pts.map((q) => [q.id, [q]]));
    const find = (i) => { while (parent[i] !== i) i = parent[i]; return i; };
    for (const [, a, b] of pairs) {
      const ra = find(a.id), rb = find(b.id);
      if (ra === rb) continue;
      const ma = members.get(ra), mb = members.get(rb);
      if (ma.some((x) => mb.some((y) => x.p === y.p))) continue; // would fold a piece onto itself
      parent[rb] = ra; members.set(ra, ma.concat(mb)); members.delete(rb);
    }
    const half = s.gap / 2;
    for (const group of members.values()) {
      if (group.length < 2) continue;
      const mx = group.reduce((a, q) => a + q.x, 0) / group.length;
      const my = group.reduce((a, q) => a + q.y, 0) / group.length;
      const mz = group.reduce((a, q) => a + q.zs, 0) / group.length;
      for (const q of group) {
        const [cx, cy] = q.p.topC;
        const l = Math.hypot(cx - mx, cy - my) || 1;
        setMove(q, mx + ((cx - mx) / l) * half, my + ((cy - my) / l) * half, mz);
        q.p.snapped = true;
      }
    }
  }
  // a top that would turn inside out keeps only the even height
  for (const p of pieces) {
    const flat = p.foot.map((_, k) => ringPoint(s, p, 1, k)).map(([x, y]) => [x, y]);
    const before = p.foot.map(([bx, by]) => loftPoint(s, p, 1, bx, by));
    if (polygonArea(flat) <= 0.2 * polygonArea(before) || selfCrossing(flat)) {
      p.snap = p.snap.map((d) => (d ? [0, 0, d[2]] : null));
      p.snapped = false;
    }
    delete p.topPts; delete p.topC;
  }
}
function selfCrossing(poly) {
  const n = poly.length;
  const cross = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  for (let i = 0; i < n; i++) for (let j = i + 2; j < n; j++) {
    if (i === 0 && j === n - 1) continue;
    const a = poly[i], b = poly[(i + 1) % n], c = poly[j], d = poly[(j + 1) % n];
    if (cross(a, b, c) * cross(a, b, d) < 0 && cross(c, d, a) * cross(c, d, b) < 0) return true;
  }
  return false;
}

// Signed distance to the panel outline, mm (> 0 inside)
function shapeDistance(s) {
  const sil = silOf(s);
  if (sil) return (x, y) => silDist(sil, s, x, y);
  const outline = ccw(shapeOutline(s));
  return (x, y) => edgeDistance(x, y, outline) * (insideShape(s, x, y, 0) ? 1 : -1);
}
// share of a cell (absolute polygon) inside the panel shape, 0..1
function shapeCoverage(s, poly) {
  const sil = silOf(s);
  if (sil) return silCoverage(sil, s, poly);
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [x, y] of poly) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
  let n = 0, k = 0;
  for (let a = 0; a < 6; a++) for (let b = 0; b < 6; b++) {
    const x = x0 + ((a + 0.5) / 6) * (x1 - x0), y = y0 + ((b + 0.5) / 6) * (y1 - y0);
    if (!pointInPolygon(x, y, poly)) continue;
    k++; if (insideShape(s, x, y, 0)) n++;
  }
  return k ? n / k : 0;
}
// do two cells (absolute polygons) overlap? (touching edges do not count)
function cellsOverlap(a, b) {
  const sa = insetConvex(ccw(a), 0.4), sb = insetConvex(ccw(b), 0.4);
  return sa.some(([x, y]) => pointInPolygon(x, y, sb)) || sb.some(([x, y]) => pointInPolygon(x, y, sa))
    || pointInPolygon(...polygonCentroid(sa), sb) || pointInPolygon(...polygonCentroid(sb), sa);
}

// The grid's cells on the panel, each shrunk by half the gap to piece size
// (cell: around the piece centre, CCW; R: circumradius; inR: inscribed radius).
// A whole cell inside the shape is kept. With a picture as the shape, a cell on
// the outline is kept when s.shapeFill of it lies inside. With edgeRefine, cells
// on the outline give way to the same grid at 1/2 (then 1/4) the size, as long
// as those pieces stay at least MIN_VORONOI_PIECE big (Voronoi grows small
// pieces along the outline through its size pattern instead).
function panelCells(s, fields) {
  const hw = s.width / 2, hh = s.height / 2;
  const height = (u, v) => fields.height(u, v);
  const sil = silOf(s);
  // null: a sliver the gap swallows whole
  const prep = (c) => {
    const grid = c.poly.map(([x, y]) => [x - c.x, y - c.y]);
    const cell = insetConvex(grid, s.gap / 2);
    if (cell.length < 3) return null;
    const R = Math.max(...cell.map(([x, y]) => Math.hypot(x, y)));
    // grid: the cell before the gap (the wall tile covers it, gap included)
    return { ...c, cell, grid, R, inR: edgeDistance(0, 0, cell) };
  };
  const edge = { dist: shapeDistance(s), key: JSON.stringify([s.shape, s.width, s.height, sil ? sil.id : 0]) };
  const all = gridCells(s, hw, hh, height, edge);
  const pitch = s.cell + s.gap;
  let levels = s.grid === 'voronoi' ? 0 : Math.max(0, Math.min(2, Math.round(s.edgeRefine || 0)));
  while (levels > 0 && pitch / 2 ** levels - s.gap < MIN_VORONOI_PIECE) levels--;
  if (!sil && !levels) {
    const out = [];
    for (const c of all) { const p = prep(c); if (p && insideShape(s, c.x, c.y, p.R)) out.push(p); }
    return out;
  }
  const fill = s.shapeFill ?? 0.5;
  // whole cell inside; else how much of it is (0 = outside)
  const judge = (p) => {
    if (sil ? silDist(sil, s, p.x, p.y) >= p.R : insideShape(s, p.x, p.y, p.R)) return 1;
    return shapeCoverage(s, p.poly);
  };
  const keepLast = (p, cov) => (sil ? cov >= fill : false); // a cell on the outline that cannot get smaller
  const kept = [];
  let open = [];
  for (const c of all) {
    const p = prep(c);
    if (!p) continue;
    const cov = judge(p);
    if (cov >= 1) kept.push(p);
    else if (cov > 0.02) { if (levels > 0) open.push(p); else if (keepLast(p, cov)) kept.push(p); }
  }
  // a vertex of the coarse grid near the centre: finer grids are moved onto it
  let anchor = null;
  for (const c of all) for (const v of c.poly) if (!anchor || Math.hypot(...v) < Math.hypot(...anchor)) anchor = v;
  for (let L = 1; L <= levels && open.length; L++) {
    const cellL = pitch / 2 ** L - s.gap;
    let fine = gridCells({ ...s, cell: cellL }, hw, hh, height);
    let w = null;
    for (const c of fine) for (const v of c.poly) if (!w || Math.hypot(v[0] - anchor[0], v[1] - anchor[1]) < Math.hypot(w[0] - anchor[0], w[1] - anchor[1])) w = v;
    const dx = anchor[0] - w[0], dy = anchor[1] - w[1];
    fine = fine.map((c) => ({ ...c, x: c.x + dx, y: c.y + dy, poly: c.poly.map(([x, y]) => [x + dx, y + dy]), size: cellL }));
    // look-ups by place
    const B = pitch;
    const grid = (list) => {
      const m = new Map();
      for (const p of list) {
        const k = Math.floor(p.x / B) + ',' + Math.floor(p.y / B);
        if (!m.has(k)) m.set(k, []); m.get(k).push(p);
      }
      return (x, y) => {
        const out = [], bx = Math.floor(x / B), by = Math.floor(y / B);
        for (let j = by - 1; j <= by + 1; j++) for (let i = bx - 1; i <= bx + 1; i++) out.push(...(m.get(i + ',' + j) || []));
        return out;
      };
    };
    const openNear = grid(open), keptNear = grid(kept);
    const next = [];
    for (const c of fine) {
      if (!openNear(c.x, c.y).some((o) => pointInPolygon(c.x, c.y, o.poly))) continue;
      if (keptNear(c.x, c.y).some((q) => cellsOverlap(c.poly, q.poly))) continue;
      const p = prep(c);
      if (!p) continue;
      const cov = judge(p);
      if (cov >= 1) kept.push(p);
      else if (cov > 0.02) { if (L < levels) next.push(p); else if (keepLast(p, cov)) kept.push(p); }
    }
    open = next;
  }
  // mixed sizes: number them in rows of the smallest piece
  const rowH = (pitch / 2 ** levels) * 0.75;
  if (levels) for (const p of kept) { p.i = Math.round(p.x * 16); p.j = Math.round(p.y / rowH); }
  return kept;
}

// opts.keepLean / opts.keepTwist: the no-touch safety is switched off for the
// lean / the twist (the user accepted touching blades for this design); blades
// that touch keep it and get p.leanKept / p.twistKept.
export function buildLayout(s, image, opts = {}) {
  const fields = createFields(s, image);
  const d = s.cell;
  const pitch = d + s.gap;
  const half = Math.max(s.width, s.height) / 2;
  const cTop = s.tipCut;
  // the grid's cells inside the panel, each shrunk by half the gap to piece size
  // (cell: around the piece centre, CCW; R: circumradius; inR: inscribed radius)
  const cells = panelCells(s, fields);
  // how far the outline can move in before it touches a piece
  let startInset = 0;
  if (s.edgeCut > 0 && !silOf(s)) {
    const outline = ccw(shapeOutline(s));
    startInset = Infinity;
    for (const c of cells) for (const [cx, cy] of c.cell) startInset = Math.min(startInset, edgeDistance(c.x + cx, c.y + cy, outline));
    if (!Number.isFinite(startInset)) startInset = 0;
  }
  const cut = cutOutline(s, startInset);

  const pieces = [];
  let trimmed = 0, dropped = 0;
  {
    for (const { i, j, x, y, cell, grid, R, inR, size } of cells) {
      const d = size || s.cell; // this piece's size (Voronoi pieces each have their own)
      const cellArea = polygonArea(cell);
      const u = x / half, v = y / half;
      const f = fields.height(u, v);
      const theta = fields.direction(u, v, i, j);
      const twist = (s.twistAngle * Math.PI / 180) * fields.twist(u, v, f, i, j);
      // a picture as the panel shape gives its colours too
      const color = opts.shapeColour ? opts.shapeColour(cell.map(([cx, cy]) => [cx + x, cy + y])) : fields.colour(u, v, f, theta, i, j);
      const h = s.minHeight + (s.maxHeight - s.minHeight) * f;
      const rho = (d / 2) * s.bladeSize;
      const p = { i, j, x, y, f, h, theta, twist, color, rho, R, inR, cell, grid, size: d };
      const rel = cut ? cut.map(([cx, cy]) => [cx - x, cy - y]) : null; // cut line, piece-relative
      if (cut) {
        // trim pieces that reach past the cut line; drop slivers
        if (!cell.every(([qx, qy]) => pointInPolygon(qx, qy, rel))) {
          const cellClip = clipConvex(cell, rel);
          if (cellClip.length < 3 || polygonArea(cellClip) < 0.25 * cellArea) { dropped++; continue; }
          p.cut = rel;
          p.anchor = polygonCentroid(cellClip); // where the socket and number go
          const fullBase = baseOutline(s, theta, cell);
          p.baseClip = fullBase ? clipConvex(fullBase, rel) : null;
          if (p.baseClip && p.baseClip.length < 3) { dropped++; continue; }
          p.snapClip = clipConvex(baseOutline(s, theta, cell), rel);
          // "blades may grow past the cut": the blade rises from the trimmed base
          // to the tip the whole piece would have had
          if (s.edgeBladesFree) p.freeBlade = true;
          trimmed++;
        }
      }
      p.foot = bladeFootprint(s, p);
      if (p.foot.length < 3 || polygonArea(p.foot) < 1) { dropped++; continue; }
      if (p.anchor && !p.freeBlade) p.lc = toLean([p.anchor], theta)[0];
      p.crown = crownOf(s, p); // several tips: adds the wedge borders to p.foot
      p.rmax = Math.max(...p.foot.map(([fx, fy]) => Math.hypot(fx, fy)));
      const mFront = Math.max(...p.foot.map(([fx]) => fx)); // front-most footprint point, mm
      // printability: the front of the blade may overhang by at most 45 degrees
      p.Lwant = s.reach * (d / 2) * s.bladeSize;
      // radial / inward / swirl have no direction at their centre: a piece sitting
      // right on the pattern centre stands upright
      if (CENTRED.includes(s.dirPattern) && Math.hypot(x - (s.dirCenterX || 0) * half, y - (s.dirCenterY || 0) * half) < pitch * 0.3) {
        p.Lwant = 0;
        p.centre = true;
      }
      // The front edge may overhang at up to 45 degrees, with 1.5 mm of slack
      // (a printer bridges that), so hollow sides that rise slowly at first
      // still allow a fair lean. maxLean checks every level of the edge.
      // a free edge blade keeps the lean of the whole piece: use the untrimmed footprint
      const mFrontTip = p.freeBlade
        ? Math.max(...bladeFootprint(s, { ...p, cut: undefined, snapClip: undefined, foot: undefined }).map(([fx]) => fx))
        : mFront;
      p.L = Math.max(0, Math.min(p.Lwant, maxLean(s, h, mFrontTip, p.freeBlade ? undefined : p)));
      // ...which may overhang its trimmed base more than 45 degrees: those need supports
      if (p.freeBlade) p.overhangsBase = p.L > maxLean(s, h, mFront, p) + 0.01;
      // with an edge cut, no part of a blade may reach over the cut line
      if (rel && !s.edgeBladesFree) { p.rel = rel; fitInsideCut(s, p); }
      pieces.push(p);
    }
  }
  const R = Math.max(0, ...pieces.map((p) => p.R));
  const setExt = (p) => {
    const lc = p.lc ? Math.hypot(p.lc[0], p.lc[1]) : 0;
    p.extR = Math.max(p.rmax, lc + p.L + cTop * p.rmax);
  };
  pieces.forEach(setExt);

  // Neighbours: pieces whose circumcircles come within 0.15 pitch of each
  // other (on a hexagon grid: the six around it), found via a spatial hash
  const bucket = 2 * R + 0.15 * pitch;
  const hash = new Map();
  const keyOf = (bx, by) => bx + ',' + by;
  for (const p of pieces) {
    const k = keyOf(Math.floor(p.x / bucket), Math.floor(p.y / bucket));
    if (!hash.has(k)) hash.set(k, []);
    hash.get(k).push(p);
  }
  const nbOf = new Map();
  for (const p of pieces) {
    const nb = [];
    nbOf.set(p, nb);
    const bx = Math.floor(p.x / bucket), by = Math.floor(p.y / bucket);
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      for (const q of hash.get(keyOf(bx + dx, by + dy)) || []) {
        if (q !== p && Math.hypot(q.x - p.x, q.y - p.y) < p.R + q.R + 0.15 * pitch) nb.push(q);
      }
    }
  }

  // No-touch: every blade is first laid out with all its lean and twist. Then
  // all blades are checked against their neighbours as they are at that moment;
  // only the ones that touch lean (or, when upright, twist) a little less, and
  // the check runs again on those and their neighbours. Last, every corrected
  // blade grows back as far as it can without touching, so none ends up
  // shorter than it has to be.
  const zb = baseThickness(s);
  const baseOf = new Map(pieces.map((q) => [q, q.baseClip || baseOutline(s, q.theta, q.cell)]));
  // First neighbour that p's blade touches, or null. Samples p's side surface
  // (footprint points carried up the loft with its lean, twist, tip cut and
  // concavity) where it leaves its own cell and tests each point against the
  // neighbours' real blades and base plates (only: just that one). dense: every
  // footprint point and edge middle at 12 levels; otherwise up to 12 points at 6.
  function touching(p, dense = true, only = null) {
    if (p.L <= 1e-6 && !p.twist) return null; // stays over its own footprint
    const foot = p.foot;
    const pts = dense
      ? foot.flatMap((a, k) => { const b = foot[(k + 1) % foot.length]; return [a, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]]; })
      : foot.filter((_, k) => k % Math.max(1, Math.floor(foot.length / 12)) === 0);
    const LEVELS = dense ? 12 : 6;
    const cs = Math.cos(p.theta), sn = Math.sin(p.theta);
    for (const [bx, by] of pts) {
      for (let ti = 1; ti <= LEVELS; ti++) {
        const t = ti / LEVELS;
        const [lx, ly] = loftPoint(s, p, t, bx, by);
        const dx = lx * cs - ly * sn, dy = lx * sn + ly * cs;
        if (pointInPolygon(dx, dy, p.cell)) continue; // still over its own piece
        const X = p.x + dx, Y = p.y + dy;
        const Z = zb + profile(s, t) * p.h;
        for (const q of only ? [only] : nbOf.get(p)) {
          const r = Math.hypot(X - q.x, Y - q.y);
          if (r > q.extR && r > q.R) continue; // out of reach of q's blade and base
          let top = bladeTopZ(s, q, X, Y);
          if (zb > 0 && r <= q.R && pointInPolygon(X - q.x, Y - q.y, baseOf.get(q))) top = Math.max(top, zb);
          if (top > -Infinity && Z < top + CLEARANCE) return q;
        }
      }
    }
    return null;
  }
  for (const p of pieces) { p.Lfull = p.L; p.twistFull = p.twist; }
  // settle with the quick check, then let the dense one catch what is left
  for (const dense of [false, true]) {
  let check = pieces;
  for (let round = 0; round < 60 && check.length; round++) {
    const hit = check.filter((p) => touching(p, dense));
    const moved = [];
    for (const p of hit) {
      if (p.L > 0 && !opts.keepLean) { p.L *= 0.8; if (p.L < 0.3) p.L = 0; }
      else if (p.twist && !opts.keepTwist) { p.twist *= 0.8; if (Math.abs(p.twist) < 0.01) p.twist = 0; }
      else { if (p.L > 0) p.leanKept = true; else if (p.twist) p.twistKept = true; continue; } // allowed to touch
      setExt(p);
      moved.push(p);
    }
    const next = new Set(moved);
    for (const p of moved) for (const q of nbOf.get(p)) next.add(q);
    check = moved.length ? [...next] : [];
  }
  }
  // grow back: lean first, then twist, each as far as it goes (binary search)
  const clear = (p) => !touching(p) && !nbOf.get(p).some((q) => touching(q, true, p));
  for (const p of pieces) {
    for (const [k, full] of [['L', p.Lfull], ['twist', p.twistFull]]) {
      const now = p[k];
      if (Math.abs(full - now) < 1e-6) continue;
      const at = (a) => { p[k] = now + (full - now) * a; setExt(p); };
      at(1);
      if (clear(p)) continue;
      let lo = 0, hi = 1;
      for (let it = 0; it < 4; it++) { const mid = (lo + hi) / 2; at(mid); if (clear(p)) lo = mid; else hi = mid; }
      at(lo);
    }
    p.shortened = p.L < p.Lfull - 1e-3;
    p.untwisted = Math.abs(p.twist - p.twistFull) > 1e-4;
    delete p.Lfull; delete p.twistFull;
  }

  // Number pieces: top row first, left to right
  pieces.sort((a, b) => (b.j - a.j) || (a.i - b.i));
  pieces.forEach((p, k) => { p.n = k + 1; });

  // the no-touch pass may have changed lean or twist: re-check the cut line
  for (const p of pieces) if (p.rel && fitInsideCut(s, p)) setExt(p);

  const smooth = !!(s.smoothTops && cTop > 0.001 && !pieces.some((p) => p.crown)); // crowns keep their points
  if (smooth) smoothTops(s, pieces, pitch);

  // a strong twist on a short blade makes its sides overhang more than ~45 degrees
  // (the outline shrinks towards the tip, so a corner travels about rmax * twist * (1 + tipCut) / 2 sideways)
  for (const p of pieces) p.steepTwist = (Math.abs(p.twist) * p.rmax * (1 + s.tipCut)) / 2 > 1.2 * p.h;
  // final printability check (after every adjustment above)
  for (const p of pieces) p.overhang = overhangCheck(s, p);
  const over = pieces.filter((p) => p.overhang > OVERHANG_WARN).sort((a, b) => b.overhang - a.overhang);
  return {
    pieces,
    R,
    cut,
    trimmed,
    dropped,
    freeBlades: pieces.filter((p) => p.overhangsBase).length,
    shortened: pieces.filter((p) => p.shortened).length,
    untwisted: pieces.filter((p) => p.untwisted).length,
    leanKept: pieces.filter((p) => p.leanKept).length,
    twistKept: pieces.filter((p) => p.twistKept).length,
    cutLimited: pieces.filter((p) => p.cutLimited).length,
    snapped: pieces.filter((p) => p.snapped).length,
    smooth,
    // final check on the finished blades, denser than the one above; slower,
    // so the app runs it after the picture is drawn. Pieces that still touch.
    touchCheck: () => pieces.filter((p) => touching(p, true)).map((p) => p.n),
    steepTwist: pieces.filter((p) => p.steepTwist).length,
    // pieces that overhang more than 45 degrees, worst first: { n, mm }
    overhangs: over.map((p) => ({ n: p.n, mm: p.overhang })),
    overhangWorst: over.length ? over[0].overhang : 0,
  };
}
