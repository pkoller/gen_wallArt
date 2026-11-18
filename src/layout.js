// Grid layout, shape masks, per-piece parameters and the no-touch check.
import { createFields } from './fields.js';
import { bladeOutline, baseOutline, baseThickness, pointInPolygon, snapBaseSettings, ccw, DEFAULT_CUSTOM,
  insetConvex, clipConvex, polygonArea, polygonCentroid, edgeDistance } from './shapes.js';
import { gridCells } from './tilings.js';

export const DEFAULTS = {
  shape: 'rect',        // rect | oval | hexagon | arch
  width: 600,           // mm
  height: 450,          // mm
  grid: 'hex',          // hex | square | triangle | hat | house | cairo | trihex | floret (tilings.js)
  cell: 50,             // piece size across flats, mm
  gap: 1.5,             // gap between neighbouring pieces, mm
  edgeCut: 0,           // mm: trim the outer pieces along the outline moved this far inward (0 = off)
  edgeBladesFree: false, // with an edge cut: trimmed pieces keep their original tip (blade rises from the cut base to it)
  // base plate
  baseShape: 'cell',    // cell | circle | polygon | blade | none
  base: 2,              // base plate thickness, mm
  baseSize: 1,          // 0.4..1 of the cell
  baseSides: 6,
  baseRotate: 0,
  // surface
  minHeight: 6,
  maxHeight: 32,
  heightPattern: 'rings',
  heightFreq: 1.5,
  heightPhase: 0,
  heightAngle: 30,
  heightInvert: false,
  centerX: 0,
  centerY: 0,
  // blade
  bladeShape: 'base',   // base (snap to base) | triangle | polygon | star | circle | custom
  bladeSides: 5,
  starInner: 0.45,
  bladeRotate: 0,
  bladeSize: 1,         // footprint size; 1 = touches the cell edge (or the base edge when snapped)
  bladeWidth: 0.55,     // squash across the lean direction
  tipCut: 0,
  concavity: 0,         // side profile: 0 straight, >0 hollow, <0 bulging
  gravity: 0,           // blades sag downwards like rubber: tip drop as a share of the height
  twistAngle: 0,        // degrees the blade turns from bottom to top
  twistPattern: 'uniform',
  twistFreq: 1.5,            // 0 = sharp tip, 0.9 = flat top almost as big as the footprint
  customShape: DEFAULT_CUSTOM,
  dirPattern: 'swirl',
  dirAngle: 0,
  dirTwist: 0,
  dirFreq: 1.2,
  reach: 1.25,          // apex lean as multiple of blade radius (>1 overhangs the neighbour)
  // colour
  colorMode: 'height',
  colorCount: 3,
  colorFreq: 2,
  colorAngle: 0,
  palette: ['#1d3fbf', '#f2f0ea', '#e2462c', '#f2b31c', '#1f8a6e', '#232323'],
  seed: 7,
  // back of the pieces
  backNumbers: true,
  numberDepth: 0.6,
  // modular wall tiles
  mount: true,
  tileThickness: 4,
  tileSize: 240,
  tileColor: '#f2f0ea',
  screws: 2,
  screwDiameter: 4,
  clickMount: true,
  connectors: 2,         // bow-tie keys per tile seam
  keyhole: true,        // a keyhole slot in the top-centre tile to hang the panel on one nail
  lightweight: true,    // windows through the tiles under the pieces
  rimWidth: 3,          // mm of tile kept around each window
  spokeWidth: 2.5,      // mm, spokes from the rim to each click pin
  showPieces: true,     // preview only: hide the pieces to see the mounting
  fitClearance: 0.2,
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

function insideShape(s, x, y, m) {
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
  if (!(s.edgeCut > 0)) return null;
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
  if (s.bladeShape === 'base') {
    // follow this piece's base outline (trimmed on cut edge pieces), turned into the lean frame
    const k = s.bladeSize;
    const src = p.snapClip || baseOutline(snapBaseSettings(s), p.theta, p.cell);
    return ccw(toLean(src, p.theta).map(([x, y]) => [x * k, y * k]));
  }
  const foot = bladeOutline(s).map(([x, y]) => [x * p.rho, y * p.rho]);
  return p.cut ? clipConvex(foot, toLean(p.cut, p.theta)) : foot;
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
export function maxFrontShift(s, h) {
  let best = Infinity;
  for (let k = 1; k <= 40; k++) {
    const t = k / 40;
    best = Math.min(best, (profile(s, t) * h + OVERHANG_SLACK) / t);
  }
  return best;
}

// Gravity: the blade bends down the wall like rubber. The drop grows with the
// square of the height reached (a cantilever's bend), so the base stays put and
// the tip drops gravity * h. p.sag (0..1) scales it down where it would touch a
// neighbour, cross the cut or overhang too steeply to print. Lean frame offset.
export function sagOffset(s, p, t) {
  const g = (s.gravity || 0) * (p.sag ?? 1);
  if (!g) return [0, 0];
  const z = profile(s, t);
  const d = g * p.h * z * z;
  return [-Math.sin(p.theta) * d, -Math.cos(p.theta) * d]; // panel "down" in the lean frame
}

// The loft centre is the cell centre, or on a trimmed edge piece the middle of
// what is left (p.lc, lean frame), so its blade rises over the piece itself.
export function loftPoint(s, p, t, bx, by) {
  const sc = 1 - t * (1 - s.tipCut);
  const a = p.twist * t, c = Math.cos(a), sn = Math.sin(a);
  const [cx, cy] = p.lc || [0, 0];
  const dx = bx - cx, dy = by - cy;
  const [gx, gy] = sagOffset(s, p, t);
  return [cx + t * p.L + gx + sc * (dx * c - dy * sn), cy + gy + sc * (dx * sn + dy * c)];
}
export function apexPoint(p, s) {
  const [cx, cy] = p.lc || [0, 0];
  const [gx, gy] = s ? sagOffset(s, p, 1) : [0, 0];
  return [cx + p.L + gx, cy + gy];
}

export function bladeTopZ(s, q, X, Y) {
  const foot = q.foot;
  const dx = X - q.x, dy = Y - q.y;
  if (Math.hypot(dx, dy) > q.extR + 0.01) return -Infinity;
  const c = Math.cos(-q.theta), sn = Math.sin(-q.theta);
  const lx = dx * c - dy * sn, ly = dx * sn + dy * c;
  const zb = baseThickness(s);
  const STEPS = 10;
  for (let k = STEPS; k >= 0; k--) {
    const t = k / STEPS;
    const sc = 1 - t * (1 - s.tipCut);
    const [qcx, qcy] = q.lc || [0, 0];
    const [gx, gy] = sagOffset(s, q, t);
    if (sc < 1e-3) { if (Math.hypot(lx - qcx - t * q.L - gx, ly - qcy - gy) < 0.5) return zb + profile(s, t) * q.h; continue; }
    const px = (lx - qcx - t * q.L - gx) / sc, py = (ly - qcy - gy) / sc;
    const a = -q.twist * t, c2 = Math.cos(a), s2 = Math.sin(a);
    if (pointInPolygon(qcx + px * c2 - py * s2, qcy + px * s2 + py * c2, foot)) return zb + profile(s, t) * q.h;
  }
  return -Infinity;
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
    return inPanel(apexPoint(p, s));
  };
  let guard = 0, changed = false;
  while (!inside() && guard++ < 40) {
    changed = true;
    const tw = p.twist; p.twist = 0; const leanOk = inside(); p.twist = tw;
    if (!tw && p.L <= 0.3 && (p.sag ?? 1) > 0 && s.gravity) {
      // upright and untwisted but sagging over the cut: sag less
      p.sag = (p.sag ?? 1) * 0.8;
      if (p.sag < 0.02) p.sag = 0;
      p.sagReduced = true;
    } else if (tw && (leanOk || p.L <= 0.3)) {
      p.twist *= 0.8;
      if (Math.abs(p.twist) < 0.01) p.twist = 0;
      p.untwisted = true;
    } else {
      p.L *= 0.85;
      if (p.L < 0.3) p.L = 0;
      p.shortened = true;
    }
  }
  if (!inside()) { p.L = 0; p.twist = 0; p.sag = 0; changed = true; }
  return changed;
}

// Printability with gravity: every side of the bent blade may overhang at most
// 45 degrees (plus slack), measured from the base like the lean limit. Returns
// how far the worst side goes past that (mm, <= 0 is fine).
function overhangExcess(s, p) {
  const LEVELS = 24, DIRS = 16;
  let worst = -Infinity;
  for (let k = 0; k < DIRS; k++) {
    const a = (k / DIRS) * Math.PI * 2, ux = Math.cos(a), uy = Math.sin(a);
    let e0 = -Infinity;
    for (const [fx, fy] of p.foot) e0 = Math.max(e0, fx * ux + fy * uy);
    for (let i = 1; i <= LEVELS; i++) {
      const t = i / LEVELS;
      let e = -Infinity;
      for (const [fx, fy] of p.foot) { const [lx, ly] = loftPoint(s, p, t, fx, fy); e = Math.max(e, lx * ux + ly * uy); }
      worst = Math.max(worst, e - e0 - profile(s, t) * p.h - OVERHANG_SLACK);
    }
  }
  return worst;
}
// Printability check for every finished piece: at 12 heights, how far the
// blade's outline reaches out past its footprint in each of 12 directions,
// against what a 45 degree wall (plus the slack a printer bridges) allows.
// Catches lean, twist, sag, bulging sides and free edge blades alike.
// Returns the worst excess in mm (<= 0: prints without supports).
export function overhangCheck(s, p) {
  const LEVELS = 12, DIRS = 12;
  const dirs = [];
  for (let k = 0; k < DIRS; k++) { const a = (k / DIRS) * Math.PI * 2; dirs.push([Math.cos(a), Math.sin(a)]); }
  const e0 = dirs.map(([ux, uy]) => Math.max(...p.foot.map(([fx, fy]) => fx * ux + fy * uy)));
  let worst = -Infinity;
  for (let i = 1; i <= LEVELS; i++) {
    const t = i / LEVELS;
    const pts = p.foot.map(([fx, fy]) => loftPoint(s, p, t, fx, fy));
    const allowed = profile(s, t) * p.h + OVERHANG_SLACK;
    dirs.forEach(([ux, uy], k) => {
      let e = -Infinity;
      for (const [lx, ly] of pts) e = Math.max(e, lx * ux + ly * uy);
      worst = Math.max(worst, e - e0[k] - allowed);
    });
  }
  return worst;
}

// Sag a piece no more than it can be printed without supports. A blade whose
// lean or twist already overhangs is only kept from getting worse.
function fitSag(s, p) {
  if (!s.gravity || !(p.sag ?? 1)) return;
  const sag = p.sag ?? 1;
  p.sag = 0;
  const limit = Math.max(0, overhangExcess(s, p)) + 0.01;
  p.sag = sag;
  let guard = 0;
  while (p.sag > 0 && overhangExcess(s, p) > limit && guard++ < 30) {
    p.sag *= 0.85;
    if (p.sag < 0.02) p.sag = 0;
    p.sagReduced = true;
  }
}

export function buildLayout(s, image) {
  const fields = createFields(s, image);
  const d = s.cell;
  const pitch = d + s.gap;
  const half = Math.max(s.width, s.height) / 2;
  const cTop = s.tipCut;
  // the grid's cells inside the panel, each shrunk by half the gap to piece size
  // (cell: around the piece centre, CCW; R: circumradius; inR: inscribed radius)
  const cells = [];
  for (const c of gridCells(s, s.width / 2, s.height / 2)) {
    const cell = insetConvex(c.poly.map(([x, y]) => [x - c.x, y - c.y]), s.gap / 2);
    const R = Math.max(...cell.map(([x, y]) => Math.hypot(x, y)));
    if (!insideShape(s, c.x, c.y, R)) continue;
    cells.push({ ...c, cell, R, inR: edgeDistance(0, 0, cell) });
  }
  // how far the outline can move in before it touches a piece
  let startInset = 0;
  if (s.edgeCut > 0) {
    const outline = ccw(shapeOutline(s));
    startInset = Infinity;
    for (const c of cells) for (const [cx, cy] of c.cell) startInset = Math.min(startInset, edgeDistance(c.x + cx, c.y + cy, outline));
    if (!Number.isFinite(startInset)) startInset = 0;
  }
  const cut = cutOutline(s, startInset);

  const pieces = [];
  let trimmed = 0, dropped = 0;
  {
    for (const { i, j, x, y, cell, R, inR } of cells) {
      const cellArea = polygonArea(cell);
      const u = x / half, v = y / half;
      const f = fields.height(u, v);
      const theta = fields.direction(u, v, i, j);
      const twist = (s.twistAngle * Math.PI / 180) * fields.twist(u, v, f, i, j);
      const color = fields.colour(u, v, f, theta, i, j);
      const h = s.minHeight + (s.maxHeight - s.minHeight) * f;
      const rho = (d / 2) * s.bladeSize;
      const p = { i, j, x, y, f, h, theta, twist, color, rho, R, inR, cell };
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
          p.snapClip = clipConvex(baseOutline(snapBaseSettings(s), theta, cell), rel);
          // "blades may grow past the cut": the blade rises from the trimmed base
          // to the tip the whole piece would have had
          if (s.edgeBladesFree) p.freeBlade = true;
          trimmed++;
        }
      }
      p.foot = bladeFootprint(s, p);
      if (p.foot.length < 3 || polygonArea(p.foot) < 1) { dropped++; continue; }
      if (p.anchor && !p.freeBlade) p.lc = toLean([p.anchor], theta)[0];
      p.rmax = Math.max(...p.foot.map(([fx, fy]) => Math.hypot(fx, fy)));
      const mFront = Math.max(...p.foot.map(([fx]) => fx)); // front-most footprint point, mm
      // printability: the front of the blade may overhang by at most 45 degrees
      p.Lwant = s.reach * (d / 2) * s.bladeSize;
      // radial / inward / swirl have no direction at their centre: a piece sitting
      // right on the pattern centre stands upright
      if (CENTRED.includes(s.dirPattern) && Math.hypot(x - s.centerX * half, y - s.centerY * half) < pitch * 0.3) {
        p.Lwant = 0;
        p.centre = true;
      }
      // The front edge may overhang at up to 45 degrees, with 1.5 mm of slack
      // (a printer bridges that), so hollow sides that rise slowly at first
      // still allow a fair lean. maxFrontShift checks every level of the edge.
      // a free edge blade keeps the lean of the whole piece: use the untrimmed footprint
      const mFrontTip = p.freeBlade
        ? Math.max(...bladeFootprint(s, { ...p, cut: undefined, snapClip: undefined, foot: undefined }).map(([fx]) => fx))
        : mFront;
      p.L = Math.max(0, Math.min(p.Lwant, mFrontTip * (1 - cTop) + maxFrontShift(s, h)));
      // ...which may overhang its trimmed base more than 45 degrees: those need supports
      if (p.freeBlade) p.overhangsBase = p.L > mFront * (1 - cTop) + maxFrontShift(s, h) + 0.01;
      // with an edge cut, no part of a blade may reach over the cut line
      if (s.gravity) fitSag(s, p);
      if (rel && !s.edgeBladesFree) { p.rel = rel; fitInsideCut(s, p); }
      p.shortened = p.L < p.Lwant - 1e-6;
      pieces.push(p);
    }
  }
  const R = Math.max(0, ...pieces.map((p) => p.R));
  const setExt = (p) => {
    const lc = p.lc ? Math.hypot(p.lc[0], p.lc[1]) : 0;
    const drop = (s.gravity || 0) * (p.sag ?? 1) * p.h;
    p.extR = Math.max(p.rmax + drop, lc + p.L + drop + cTop * p.rmax);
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
  for (const p of pieces) {
    p.nb = [];
    const bx = Math.floor(p.x / bucket), by = Math.floor(p.y / bucket);
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      for (const q of hash.get(keyOf(bx + dx, by + dy)) || []) {
        if (q !== p && Math.hypot(q.x - p.x, q.y - p.y) < p.R + q.R + 0.15 * pitch) p.nb.push(q);
      }
    }
  }

  // No-touch check: sample the side surfaces of every blade that reaches out of
  // its own footprint and shorten its lean until it clears all neighbours.
  const zb = baseThickness(s);
  const T_STEPS = 6;
  function collides(p) {
    if (p.L <= 1e-6 && !p.twist && !(s.gravity && (p.sag ?? 1))) return false; // stays over its own footprint
    const foot = p.foot;
    const step = Math.max(1, Math.floor(foot.length / 12));
    const cs = Math.cos(p.theta), sn = Math.sin(p.theta);
    for (let k = 0; k < foot.length; k += step) {
      const [bx, by] = foot[k];
      for (let ti = 1; ti <= T_STEPS; ti++) {
        const t = ti / T_STEPS;
        const [lx, ly] = loftPoint(s, p, t, bx, by);
        if (Math.hypot(lx, ly) <= p.inR) continue;
        const X = p.x + lx * cs - ly * sn, Y = p.y + lx * sn + ly * cs;
        const Z = zb + profile(s, t) * p.h;
        for (const q of p.nb) {
          let top = bladeTopZ(s, q, X, Y);
          if (zb > 0 && Math.hypot(X - q.x, Y - q.y) <= q.R + s.gap) top = Math.max(top, zb);
          if (top > -Infinity && Z < top + CLEARANCE) return true;
        }
      }
    }
    return false;
  }
  for (let pass = 0; pass < 4; pass++) {
    let changed = false;
    for (const p of pieces) {
      let guard = 0;
      while (guard++ < 24 && collides(p)) {
        if (p.L > 0) {
          p.L *= 0.75;
          if (p.L < 0.3) p.L = 0;
          setExt(p);
          p.shortened = true;
        } else if (!p.twist) {
          // upright and untwisted, but its sag reaches a neighbour: sag less
          p.sag = (p.sag ?? 1) * 0.75;
          if (p.sag < 0.02) p.sag = 0;
          p.sagReduced = true;
          setExt(p);
        } else {
          // upright but its twisting corners still reach a neighbour: twist less
          p.twist *= 0.75;
          if (Math.abs(p.twist) < 0.01) p.twist = 0;
          p.untwisted = true;
        }
        changed = true;
      }
    }
    if (!changed) break;
  }

  // Number pieces: top row first, left to right
  pieces.sort((a, b) => (b.j - a.j) || (a.i - b.i));
  pieces.forEach((p, k) => { p.n = k + 1; delete p.nb; });

  // the no-touch pass may have changed lean or twist: re-check the cut line
  for (const p of pieces) if (p.rel && fitInsideCut(s, p)) setExt(p);
  // ...and, with less lean, whether the sag still prints
  if (s.gravity) for (const p of pieces) { fitSag(s, p); setExt(p); }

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
    sagReduced: pieces.filter((p) => p.sagReduced).length,
    shortened: pieces.filter((p) => p.shortened).length,
    untwisted: pieces.filter((p) => p.untwisted).length,
    steepTwist: pieces.filter((p) => p.steepTwist).length,
    // pieces that overhang more than 45 degrees, worst first: { n, mm }
    overhangs: over.map((p) => ({ n: p.n, mm: p.overhang })),
    overhangWorst: over.length ? over[0].overhang : 0,
  };
}
