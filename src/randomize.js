// "Randomize": a whole new design. Everything that shapes the look is rolled,
// grid and panel shape included, within ranges that print well. Kept: the
// panel's width and height (it has to fit the wall), wall tiles, the wooden
// board, the scale figure and the print settings. The blade footprint always
// snaps to the base.
import { GRIDS } from './tilings.js';

const pick = (a) => a[Math.floor(Math.random() * a.length)];
const range = (lo, hi, step = 0.01) => Math.round((lo + Math.random() * (hi - lo)) / step) * step;
const chance = (p) => Math.random() < p;

export function randomLook(S, palettes) {
  const grid = pick(Object.keys(GRIDS));
  // piece size: about 60 to 500 pieces on this panel
  const area = S.width * S.height;
  const sizes = [25, 35, 50, 75, 100].filter((c) => {
    const n = area / ((Math.sqrt(3) / 2) * (c + S.gap) ** 2);
    return n >= 60 && n <= 500;
  });
  const cell = sizes.length ? pick(sizes) : (area > 500000 ? 50 : 35);
  const heightPattern = pick(['rings', 'waves', 'ripple', 'dome', 'ramp', 'noise', 'spiral', 'spiral', 'noise', 'waves']);
  const minHeight = range(3, 10, 1);
  const twisted = chance(0.45);
  return {
    shape: pick(['rect', 'rect', 'oval', 'oval', 'hexagon', 'arch']),
    grid,
    cell,
    edgeCut: chance(0.5) ? range(4, 20, 1) : 0,
    edgeBladesFree: false,

    heightPattern,
    minHeight,
    maxHeight: minHeight + range(14, 40, 1),
    heightFreq: range(0.5, heightPattern === 'noise' ? 2 : 3, 0.05),
    heightPhase: range(0, 1),
    heightAngle: range(0, 360, 1),
    heightInvert: chance(0.25),
    centerX: chance(0.6) ? 0 : range(-0.35, 0.35),
    centerY: chance(0.6) ? 0 : range(-0.35, 0.35),

    bladeShape: 'base',
    bladeSize: range(0.8, 1),
    tipCut: range(0, 0.06),
    concavity: chance(0.75) ? range(0, 1.8, 0.05) : range(-0.4, 0, 0.05),
    gravity: chance(0.2) ? range(0.2, 0.6) : 0,

    twistAngle: twisted ? (chance(0.5) ? 1 : -1) * range(15, 60, 1) : 0,
    twistPattern: pick(['uniform', 'checker', 'radial', 'height', 'rings', 'angle', 'noise']),
    twistFreq: range(0.8, 3, 0.05),

    dirPattern: pick(['radial', 'converge', 'swirl', 'flow', 'downhill', 'fixed', 'swirl', 'flow']),
    dirAngle: range(0, 360, 1),
    dirTwist: (chance(0.5) ? 1 : -1) * range(0.4, 2, 0.05),
    dirFreq: range(0.5, 1.5, 0.05),
    reach: range(0.6, 1.4),

    colorMode: pick(['height', 'height', 'rings', 'stripes', 'noise', 'direction', 'random']),
    colorCount: pick([2, 2, 3, 3, 3, 4]),
    colorFreq: range(1, 4, 0.1),
    colorAngle: range(0, 360, 1),
    palette: [...pick(Object.values(palettes))],
    seed: Math.floor(Math.random() * 99999),
  };
}
