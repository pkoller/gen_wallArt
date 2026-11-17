// Blade and base outlines, polygon helpers.
// Blade outlines live in a local frame where +x is the lean direction.

export const BLADE_SHAPES = {
  base: 'Snap to base',
  triangle: 'Triangle',
  polygon: 'Polygon (n sides)',
  star: 'Star',
  circle: 'Circle (cone)',
  custom: 'Custom (draw)',
};

export const BASE_SHAPES = {
  cell: 'Grid cell (hex / square)',
  circle: 'Circle',
  polygon: 'Polygon (n sides)',
  blade: 'Same as blade',
  none: 'No base plate',
};

export const DEFAULT_CUSTOM = [[1, 0], [-0.55, 0.75], [-0.2, 0], [-0.55, -0.75]];

export function signedArea(pts) {
  let a = 0;
  for (let i = 0; i < pts.length; i++) {
    const [x1, y1] = pts[i], [x2, y2] = pts[(i + 1) % pts.length];
    a += x1 * y2 - x2 * y1;
  }
  return a / 2;
}

export function ccw(pts) {
  return signedArea(pts) < 0 ? pts.slice().reverse() : pts;
}

function ngon(n, r = 1, rot = 0) {
  const out = [];
  for (let k = 0; k < n; k++) { const a = rot + (k * 2 * Math.PI) / n; out.push([r * Math.cos(a), r * Math.sin(a)]); }
  return out;
}

function normalise(pts) {
  const m = Math.max(...pts.map(([x, y]) => Math.hypot(x, y))) || 1;
  return pts.map(([x, y]) => [x / m, y / m]);
}

// Raw outline before width / rotation, max radius 1
export function rawBladeOutline(s) {
  switch (s.bladeShape) {
    case 'polygon': return ngon(Math.max(3, Math.round(s.bladeSides)));
    case 'circle': return ngon(32);
    case 'star': {
      const n = Math.max(3, Math.round(s.bladeSides));
      const out = [];
      for (let k = 0; k < 2 * n; k++) {
        const r = k % 2 ? s.starInner : 1;
        const a = (k * Math.PI) / n;
        out.push([r * Math.cos(a), r * Math.sin(a)]);
      }
      return out;
    }
    case 'custom': return s.customShape && s.customShape.length >= 3 ? normalise(s.customShape) : DEFAULT_CUSTOM;
    case 'base': return normalise(baseOutline(snapBaseSettings(s), 0, cellRadius(s)));
    default: return ngon(3);
  }
}

// Unit blade outline (max radius 1), CCW, in the lean frame.
export function bladeOutline(s) {
  const rot = (s.bladeRotate * Math.PI) / 180;
  const w = 0.15 + 0.85 * s.bladeWidth;
  const cr = Math.cos(rot), sr = Math.sin(rot);
  const pts = rawBladeOutline(s).map(([x, y]) => [x * cr - y * sr, (x * sr + y * cr) * w]);
  return ccw(normalise(pts));
}

// Base plate outline in mm, local frame of the panel (not rotated with the lean),
// given the piece's lean angle theta. Returns null for "no base plate".
export function baseOutline(s, theta, cellR) {
  const inR = s.cell / 2; // inscribed radius of the grid cell
  const k = s.baseSize;
  switch (s.baseShape) {
    case 'none': return null;
    case 'circle': return ngon(40, inR * k);
    case 'polygon': return ngon(Math.max(3, Math.round(s.baseSides)), inR * k, (s.baseRotate * Math.PI) / 180);
    case 'blade': {
      if (s.bladeShape === 'base') return baseOutline({ ...s, baseShape: 'cell' }, theta, cellR);
      const c = Math.cos(theta), sn = Math.sin(theta);
      return bladeOutline(s).map(([x, y]) => [(x * c - y * sn) * inR * k, (x * sn + y * c) * inR * k]);
    }
    default: {
      const n = s.grid === 'hex' ? 6 : 4;
      return ngon(n, cellR * k, s.grid === 'hex' ? Math.PI / 6 : Math.PI / 4);
    }
  }
}

export function cellRadius(s) {
  return s.grid === 'hex' ? s.cell / Math.sqrt(3) : s.cell / Math.SQRT2;
}

// The base outline a snapped blade follows: without a base plate (or when the
// base copies the blade) the blade follows the grid cell instead.
export function snapBaseSettings(s) {
  if (s.baseShape === 'none' || s.baseShape === 'blade') return { ...s, baseShape: 'cell', baseSize: 1 };
  return s;
}

// Does the blade's own bottom prism replace the base plate exactly?
export function bladeIsBase(s) {
  return s.bladeShape === 'base' && s.bladeSize >= 0.999 && s.baseShape !== 'none';
}

export function baseThickness(s) {
  return s.baseShape === 'none' ? 0 : s.base;
}

export function pointInPolygon(x, y, pts) {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i], [xj, yj] = pts[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

// Ear clipping for a simple CCW polygon -> triangles as index triples
export function triangulate(pts) {
  const idx = pts.map((_, i) => i);
  const tris = [];
  const cross = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  const inTri = (p, a, b, c) => cross(a, b, p) >= 0 && cross(b, c, p) >= 0 && cross(c, a, p) >= 0;
  let guard = 0;
  while (idx.length > 3 && guard++ < 10000) {
    let clipped = false;
    for (let i = 0; i < idx.length; i++) {
      const ia = idx[(i + idx.length - 1) % idx.length], ib = idx[i], ic = idx[(i + 1) % idx.length];
      const a = pts[ia], b = pts[ib], c = pts[ic];
      if (cross(a, b, c) <= 1e-12) continue;
      let ok = true;
      for (const j of idx) {
        if (j === ia || j === ib || j === ic) continue;
        if (inTri(pts[j], a, b, c)) { ok = false; break; }
      }
      if (!ok) continue;
      tris.push([ia, ib, ic]);
      idx.splice(i, 1);
      clipped = true;
      break;
    }
    if (!clipped) { // degenerate input: fall back to a fan
      for (let i = 1; i < idx.length - 1; i++) tris.push([idx[0], idx[i], idx[i + 1]]);
      return tris;
    }
  }
  if (idx.length === 3) tris.push([idx[0], idx[1], idx[2]]);
  return tris;
}
