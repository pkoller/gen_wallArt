// A readable file name from the design: colours, piece shape, panel shape.
// e.g. orange_hexagons_on_circle, black_blue_squares_on_ellipse
import { filamentFor } from './filaments.js';
import { GRID_PIECES } from './tilings.js';

// rough everyday name of a colour
export function colourName(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || ''));
  if (!m) return 'colour';
  const n = parseInt(m[1], 16);
  const r = (n >> 16) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2, d = max - min;
  if (l < 0.13) return 'black';
  if (l > 0.9 && d < 0.15) return 'white';
  const s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));
  if (s < 0.15) return l < 0.35 ? 'dark_grey' : l > 0.75 ? 'light_grey' : 'grey';
  let h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  h = (h * 60 + 360) % 360;
  if (h < 15 || h >= 340) return l < 0.3 ? 'dark_red' : 'red';
  if (h < 40) return l < 0.4 ? 'brown' : 'orange';
  if (h < 65) return l < 0.35 ? 'olive' : 'yellow';
  if (h < 165) return l < 0.3 ? 'dark_green' : 'green';
  if (h < 195) return 'teal';
  if (h < 250) return l < 0.3 ? 'navy' : 'blue';
  if (h < 290) return 'purple';
  return 'pink';
}

export function suggestFileName(S) {
  const count = Math.max(1, Math.min(6, S.colorCount || 1));
  const colours = [];
  for (const hex of (S.palette || []).slice(0, count)) {
    const name = filamentFor(hex)?.short || colourName(hex);
    if (!colours.includes(name)) colours.push(name);
  }
  const pieces = GRID_PIECES[S.grid] || 'pieces';
  const panel = S.shape === 'oval' ? (S.width === S.height ? 'circle' : 'ellipse')
    : S.shape === 'rect' ? (S.width === S.height ? 'square' : 'rectangle')
    : S.shape === 'arch' ? 'arch' : S.shape === 'image' ? 'silhouette' : S.shape === 'hexagon' ? 'hexagon' : 'panel';
  return [...colours.slice(0, 3), pieces, 'on', panel].join('_');
}

// what the user typed -> a safe file name (no extension), or '' if nothing usable
export function cleanFileName(s) {
  return String(s || '').trim().replace(/\.json$/i, '').toLowerCase()
    .replace(/[\s-]+/g, '_').replace(/[^a-z0-9_äöüß]+/g, '').replace(/_+/g, '_').replace(/^_|_$/g, '').slice(0, 80);
}
