// Height, direction and colour fields. All take panel-normalised coords
// (u, v) where the panel's larger half-dimension maps to 1, v points up.
import { createSimplex, hash2 } from './noise.js';

export const HEIGHT_PATTERNS = {
  flat: 'Flat',
  rings: 'Rings',
  waves: 'Waves',
  ripple: 'Ripple',
  dome: 'Dome',
  ramp: 'Ramp',
  noise: 'Noise',
  spiral: 'Spiral',
  image: 'Image',
};

export const DIRECTION_PATTERNS = {
  fixed: 'Fixed angle',
  radial: 'Radial (outward)',
  converge: 'Converge (inward)',
  swirl: 'Swirl',
  flow: 'Flow (curl noise)',
  downhill: 'Follow the surface',
  random: 'Random',
};

export const TWIST_PATTERNS = {
  uniform: 'Same everywhere',
  rows: 'Alternate rows',
  columns: 'Alternate columns',
  checker: 'Checker',
  radial: 'From centre out',
  height: 'By height',
  rings: 'Rings',
  angle: 'Around the centre',
  noise: 'Noise',
  random: 'Random',
};

export const COLOR_MODES = {
  height: 'By height',
  rings: 'Rings',
  stripes: 'Stripes',
  noise: 'Noise',
  direction: 'By direction',
  random: 'Random',
  image: 'From image',
};

const fract = (x) => x - Math.floor(x);
const clamp01 = (x) => Math.min(1, Math.max(0, x));

export function createFields(s, image) {
  const simplex = createSimplex(s.seed | 0);
  const simplex2 = createSimplex((s.seed | 0) + 9173);
  const freq = s.heightFreq;
  const phase = s.heightPhase * Math.PI * 2;
  const cx = s.centerX, cy = s.centerY; // pattern centre, normalised

  function heightRaw(u, v) {
    const x = u - cx, y = v - cy;
    const r = Math.hypot(x, y);
    switch (s.heightPattern) {
      case 'flat': return 1;
      case 'rings': return 0.5 + 0.5 * Math.cos(r * freq * Math.PI * 2 + phase);
      case 'waves': {
        const a = s.heightAngle * Math.PI / 180;
        const t = x * Math.cos(a) + y * Math.sin(a);
        const w = -x * Math.sin(a) + y * Math.cos(a);
        return 0.5 + 0.5 * Math.sin(t * freq * Math.PI * 2 + 0.8 * Math.sin(w * freq * 2.3) + phase);
      }
      case 'ripple': return clamp01((0.5 + 0.5 * Math.cos(r * freq * Math.PI * 2 + phase)) * Math.exp(-r * 0.9) * 1.15);
      case 'dome': return clamp01(Math.sqrt(Math.max(0, 1 - (r / 1.2) ** 2)));
      case 'ramp': {
        const a = s.heightAngle * Math.PI / 180;
        return clamp01(0.5 + 0.5 * (x * Math.cos(a) + y * Math.sin(a)));
      }
      case 'noise': return clamp01(0.5 + 0.75 * simplex.fbm(u * freq + 13.1, v * freq + 7.7, 3));
      case 'spiral': {
        const ang = Math.atan2(y, x);
        // whole number of arms, or the pattern breaks along one line
        const arms = Math.max(1, Math.round(s.spiralArms ?? 3));
        return 0.5 + 0.5 * Math.cos(ang * arms + r * freq * Math.PI * 2 + phase);
      }
      case 'image': return image ? image.luma(u, v) : 0.5;
      default: return 1;
    }
  }

  function height(u, v) {
    let f = heightRaw(u, v);
    if (s.heightInvert) f = 1 - f;
    return clamp01(f);
  }

  // Angle in radians (0 = +x / right, CCW positive)
  function direction(u, v, i, j) {
    const base = s.dirAngle * Math.PI / 180;
    // lean centre: the middle of radial / converge / swirl; slides the flow pattern
    const [dcx, dcy] = leanCentre(s, u, v);
    const x = u - dcx, y = v - dcy;
    switch (s.dirPattern) {
      case 'fixed': return base;
      case 'radial': return Math.atan2(y, x) + base;
      case 'converge': return Math.atan2(-y, -x) + base;
      case 'swirl': return Math.atan2(y, x) + Math.PI / 2 + base + Math.hypot(x, y) * s.dirTwist;
      case 'flow': {
        const e = 0.01, f = s.dirFreq;
        const n = (a, b) => simplex2.fbm((a - dcx) * f, (b - dcy) * f, 2);
        const dx = (n(u + e, v) - n(u - e, v)) / (2 * e);
        const dy = (n(u, v + e) - n(u, v - e)) / (2 * e);
        return Math.atan2(-dx, dy) + base; // curl: perpendicular to gradient
      }
      case 'downhill': {
        const e = 0.02;
        const dx = height(u + e, v) - height(u - e, v);
        const dy = height(u, v + e) - height(u, v - e);
        if (Math.abs(dx) + Math.abs(dy) < 1e-6) return base;
        return Math.atan2(-dy, -dx) + base;
      }
      case 'random': return hash2(i, j, s.seed + 77) * Math.PI * 2;
      default: return base;
    }
  }

  // Twist factor in [-1, 1]; multiplied by the twist angle per piece.
  function twist(u, v, f, i, j) {
    const x = u - cx, y = v - cy;
    const tf = s.twistFreq;
    switch (s.twistPattern) {
      case 'uniform': return 1;
      case 'rows': return j & 1 ? -1 : 1;
      case 'columns': return i & 1 ? -1 : 1;
      case 'checker': return (i + j) & 1 ? -1 : 1;
      case 'radial': return Math.min(1, Math.hypot(x, y));
      case 'height': return f * 2 - 1;
      case 'rings': return Math.cos(Math.hypot(x, y) * tf * Math.PI * 2);
      case 'angle': return Math.atan2(y, x) / Math.PI;
      case 'noise': return Math.max(-1, Math.min(1, 1.4 * simplex2.fbm(u * tf + 7.7, v * tf - 2.9, 2)));
      case 'random': return hash2(i, j, s.seed + 53) * 2 - 1;
      default: return 1;
    }
  }

  // Returns palette index 0..n-1
  function colour(u, v, f, angle, i, j) {
    const n = Math.max(1, s.colorCount);
    if (n === 1) return 0;
    const x = u - cx, y = v - cy;
    const cf = s.colorFreq;
    let t;
    switch (s.colorMode) {
      case 'height': t = f; return Math.min(n - 1, Math.floor(t * n));
      case 'rings': return ((Math.floor(Math.hypot(x, y) * cf * 2) % n) + n) % n;
      case 'stripes': {
        const a = s.colorAngle * Math.PI / 180;
        const k = Math.floor((x * Math.cos(a) + y * Math.sin(a)) * cf * 2);
        return ((k % n) + n) % n;
      }
      case 'noise': t = clamp01(0.5 + 0.8 * simplex2.fbm(u * cf + 3.3, v * cf - 5.1, 2)); return Math.min(n - 1, Math.floor(t * n));
      case 'direction': t = fract((angle - s.colorAngle * Math.PI / 180) / (Math.PI * 2)); return Math.min(n - 1, Math.floor(t * n));
      case 'random': return Math.floor(hash2(i, j, s.seed + 31) * n);
      case 'image': return image ? image.nearestPalette(u, v, s.palette.slice(0, n)) : 0;
      default: return 0;
    }
  }

  return { height, direction, colour, twist };
}

// Image sampler. At zoom 1 the picture covers the panel's bounding box
// ("cover"); imagePlacement() says where it lies on the panel (also used to
// show it over the art while it is moved).
export function imagePlacement(img, s) {
  const fit = Math.max(s.width / img.width, s.height / img.height); // mm per picture pixel at zoom 1
  const mmpp = fit * (s.imageScale || 1); // zoom 2: the picture twice as big
  return {
    w: img.width * mmpp, h: img.height * mmpp,                            // picture size on the panel, mm
    x: (s.imageX || 0) * s.width / 2, y: (s.imageY || 0) * s.height / 2, // its centre, mm from the panel centre
    rot: ((s.imageRotate || 0) * Math.PI) / 180,                          // turned anticlockwise
  };
}
// refs: the picture's own main colours, one per palette slot (dark -> light, as
// they were when it was loaded): a spot takes the slot of its nearest main
// colour. Comparing with the palette itself went wrong once the palette had
// been moved onto real filaments (a dark green turned into a bright one).
export function createImageSampler(img, s, refs = null) {
  const MAX = 512; // the picture is read at up to 512 px (zooming in stays sharp enough)
  const k = Math.min(1, MAX / Math.max(img.width, img.height));
  const cw = Math.max(1, Math.round(img.width * k)), ch = Math.max(1, Math.round(img.height * k));
  const canvas = document.createElement('canvas');
  canvas.width = cw; canvas.height = ch;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(img, 0, 0, cw, ch);
  const data = ctx.getImageData(0, 0, cw, ch).data;
  const half = Math.max(s.width, s.height) / 2;
  const pl = imagePlacement(img, s);
  const c = Math.cos(-pl.rot), sn = Math.sin(-pl.rot);

  function px(u, v) {
    // u,v normalised by half of the larger side -> mm -> into the turned, moved, zoomed picture
    const dx = u * half - pl.x, dy = v * half - pl.y;
    const lx = dx * c - dy * sn, ly = dx * sn + dy * c;
    // beyond the picture's edge its edge pixels carry on
    const px = Math.min(cw - 1, Math.max(0, Math.floor((lx / pl.w + 0.5) * cw)));
    const py = Math.min(ch - 1, Math.max(0, Math.floor((0.5 - ly / pl.h) * ch)));
    const k = (py * cw + px) * 4;
    return [data[k], data[k + 1], data[k + 2]];
  }
  const hexRgb = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
  // the mean colour over a piece (3 x 3 spots across most of a cell), not one
  // pixel: a noisy photo gives calm, even blades
  const spread = (0.3 * (s.cell || 25)) / half;
  function mean(u, v) {
    let r = 0, g = 0, b = 0;
    for (let a = -1; a <= 1; a++) for (let c = -1; c <= 1; c++) {
      const p = px(u + a * spread, v + c * spread);
      r += p[0]; g += p[1]; b += p[2];
    }
    return [r / 9, g / 9, b / 9];
  }
  const refRgb = refs && refs.length ? refs.map(hexRgb) : null;

  return {
    luma(u, v) { const [r, g, b] = mean(u, v); return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255; },
    nearestPalette(u, v, palette) {
      const c = mean(u, v);
      const cands = refRgb ? refRgb.slice(0, palette.length) : palette.map(hexRgb);
      let best = 0, bd = Infinity;
      cands.forEach((p, i) => {
        const d = (c[0] - p[0]) ** 2 * 0.3 + (c[1] - p[1]) ** 2 * 0.59 + (c[2] - p[2]) ** 2 * 0.11;
        if (d < bd) { bd = d; best = i; }
      });
      return best;
    },
  };
}

// The Ice cream cone preset only (scoopSwirls): each scoop of its picture
// swirls round its own middle. Circles in panel units (u, v, radius) of
// presets/ice-cream.png at 600 x 1067 mm, front scoop first.
const ICE_CREAM_SCOOPS = [
  [-0.244, 0.330, 0.318], // pink, left
  [0.289, 0.363, 0.268],  // green, right
  [0.006, 0.682, 0.318],  // brown, top
];
// The lean centre for a point (u, v): the scoop it lies on, else the panel's own
export function leanCentre(s, u, v) {
  if (s.scoopSwirls && s.dirPattern === 'swirl') {
    for (const [cx, cy, r] of ICE_CREAM_SCOOPS) if (Math.hypot(u - cx, v - cy) <= r) return [cx, cy];
  }
  return [s.dirCenterX || 0, s.dirCenterY || 0];
}
