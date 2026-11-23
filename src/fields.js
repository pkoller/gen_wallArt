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
    const dcx = s.dirCenterX || 0, dcy = s.dirCenterY || 0;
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

// Image sampler: fits the picture to the panel bounding box ("cover").
export function createImageSampler(img, panelW, panelH) {
  const N = 256;
  const canvas = document.createElement('canvas');
  const aspect = panelW / panelH;
  const cw = aspect >= 1 ? N : Math.round(N * aspect);
  const ch = aspect >= 1 ? Math.round(N / aspect) : N;
  canvas.width = cw; canvas.height = ch;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const ia = img.width / img.height;
  let sw, sh, sx, sy;
  if (ia > aspect) { sh = img.height; sw = sh * aspect; sx = (img.width - sw) / 2; sy = 0; }
  else { sw = img.width; sh = sw / aspect; sx = 0; sy = (img.height - sh) / 2; }
  ctx.drawImage(img, sx, sy, sw, sh, 0, 0, cw, ch);
  const data = ctx.getImageData(0, 0, cw, ch).data;
  const half = Math.max(panelW, panelH) / 2;

  function px(u, v) {
    // u,v normalised by half of the larger side -> mm -> pixel
    const xmm = u * half, ymm = v * half;
    const px = Math.min(cw - 1, Math.max(0, Math.floor((xmm / panelW + 0.5) * cw)));
    const py = Math.min(ch - 1, Math.max(0, Math.floor((0.5 - ymm / panelH) * ch)));
    const k = (py * cw + px) * 4;
    return [data[k], data[k + 1], data[k + 2]];
  }
  const hexRgb = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];

  return {
    luma(u, v) { const [r, g, b] = px(u, v); return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255; },
    nearestPalette(u, v, palette) {
      const c = px(u, v);
      let best = 0, bd = Infinity;
      palette.forEach((h, i) => {
        const p = hexRgb(h);
        const d = (c[0] - p[0]) ** 2 * 0.3 + (c[1] - p[1]) ** 2 * 0.59 + (c[2] - p[2]) ** 2 * 0.11;
        if (d < bd) { bd = d; best = i; }
      });
      return best;
    },
  };
}
