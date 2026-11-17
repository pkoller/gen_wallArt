// Grid layout, shape masks, per-piece parameters and the no-touch check.
import { createFields } from './fields.js';
import { bladeOutline, baseOutline, baseThickness, pointInPolygon, snapBaseSettings, ccw, DEFAULT_CUSTOM } from './shapes.js';

export const DEFAULTS = {
  shape: 'rect',        // rect | oval | hexagon | arch
  width: 600,           // mm
  height: 450,          // mm
  grid: 'hex',          // hex | square
  cell: 50,             // piece size across flats, mm
  gap: 1.5,             // gap between neighbouring pieces, mm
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
  tipCut: 0,            // 0 = sharp tip, 0.9 = flat top almost as big as the footprint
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
  connectors: 1,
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

// Blade footprint in mm, lean frame (+x = lean), CCW.
export function bladeFootprint(s, p) {
  if (p.foot) return p.foot;
  if (s.bladeShape === 'base') {
    // follow this piece's base outline, turned into the lean frame
    const c = Math.cos(-p.theta), sn = Math.sin(-p.theta), k = s.bladeSize;
    return ccw(baseOutline(snapBaseSettings(s), p.theta, p.R).map(([x, y]) => [(x * c - y * sn) * k, (x * sn + y * c) * k]));
  }
  return bladeOutline(s).map(([x, y]) => [x * p.rho, y * p.rho]);
}

// Highest point of piece q's blade above panel point (X, Y), or -Infinity.
// The blade is a loft: at level t in [0,1] its outline is t*(L,0) + (1 - t*(1-c)) * footprint.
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
    if (sc < 1e-3) { if (Math.hypot(lx - t * q.L, ly) < 0.5) return zb + t * q.h; continue; }
    if (pointInPolygon((lx - t * q.L) / sc, ly / sc, foot)) return zb + t * q.h;
  }
  return -Infinity;
}

export function buildLayout(s, image) {
  const fields = createFields(s, image);
  const d = s.cell;
  const pitch = d + s.gap;
  const hex = s.grid === 'hex';
  const R = hex ? d / Math.sqrt(3) : d / Math.SQRT2; // circumradius of the cell
  const px = pitch;
  const py = hex ? pitch * Math.sqrt(3) / 2 : pitch;
  const half = Math.max(s.width, s.height) / 2;
  const nx = Math.ceil(s.width / px) + 2;
  const ny = Math.ceil(s.height / py) + 2;
  const cTop = s.tipCut;

  const pieces = [];
  const byKey = new Map();
  for (let j = -ny; j <= ny; j++) {
    for (let i = -nx; i <= nx; i++) {
      const x = i * px + (hex && (j & 1) ? px / 2 : 0);
      const y = j * py;
      if (!insideShape(s, x, y, R)) continue;
      const u = x / half, v = y / half;
      const f = fields.height(u, v);
      const theta = fields.direction(u, v, i, j);
      const color = fields.colour(u, v, f, theta, i, j);
      const h = s.minHeight + (s.maxHeight - s.minHeight) * f;
      const rho = (d / 2) * s.bladeSize;
      const p = { i, j, x, y, f, h, theta, color, rho, R };
      p.foot = bladeFootprint(s, p);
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
      p.L = Math.max(0, Math.min(p.Lwant, mFront * (1 - cTop) + h));
      p.shortened = p.L < p.Lwant - 1e-6;
      pieces.push(p);
      byKey.set(i + ',' + j, p);
    }
  }
  const setExt = (p) => { p.extR = Math.max(p.rmax, p.L + cTop * p.rmax); };
  pieces.forEach(setExt);

  // Neighbours (within ~1.6 pitch)
  for (const p of pieces) {
    p.nb = [];
    for (let dj = -2; dj <= 2; dj++) for (let di = -2; di <= 2; di++) {
      if (!di && !dj) continue;
      const q = byKey.get((p.i + di) + ',' + (p.j + dj));
      if (q && Math.hypot(q.x - p.x, q.y - p.y) < pitch * 1.6) p.nb.push(q);
    }
  }

  // No-touch check: sample the side surfaces of every blade that reaches out of
  // its own footprint and shorten its lean until it clears all neighbours.
  const inR = d / 2;
  const zb = baseThickness(s);
  const T_STEPS = 6;
  function collides(p) {
    if (p.L <= 1e-6) return false; // no lean: the blade stays over its own footprint
    const foot = p.foot;
    const step = Math.max(1, Math.floor(foot.length / 12));
    const cs = Math.cos(p.theta), sn = Math.sin(p.theta);
    for (let k = 0; k < foot.length; k += step) {
      const [bx, by] = foot[k];
      for (let ti = 1; ti <= T_STEPS; ti++) {
        const t = ti / T_STEPS;
        const sc = 1 - t * (1 - cTop);
        const lx = t * p.L + sc * bx, ly = sc * by;
        if (Math.hypot(lx, ly) <= inR) continue;
        const X = p.x + lx * cs - ly * sn, Y = p.y + lx * sn + ly * cs;
        const Z = zb + t * p.h;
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
      while (guard++ < 12 && collides(p)) {
        p.L *= 0.75;
        if (p.L < 0.3) p.L = 0;
        setExt(p);
        p.shortened = true; changed = true;
      }
    }
    if (!changed) break;
  }

  // Number pieces: top row first, left to right
  pieces.sort((a, b) => (b.j - a.j) || (a.i - b.i));
  pieces.forEach((p, k) => { p.n = k + 1; delete p.nb; });

  return {
    pieces,
    R,
    shortened: pieces.filter((p) => p.shortened).length,
  };
}
