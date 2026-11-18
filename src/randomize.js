// Randomize, block by block. Each entry rolls the parameters of one block of
// the side panel (same titles as SECTIONS in main.js), within ranges that print
// well. The big Randomize button starts from the Greenwall preset and rolls
// every block here; the small dice next to a heading rolls just that block.
// Not here, so never randomized: back & mounting, scale figure, printing.
// The blade footprint always snaps to the base.
import { GRIDS } from './tilings.js';
import { BOARD_SHAPES, WOODS } from './board.js';

const pick = (a) => a[Math.floor(Math.random() * a.length)];
const range = (lo, hi, step = 0.01) => Math.round((lo + Math.random() * (hi - lo)) / step) * step;
const chance = (p) => Math.random() < p;

export const RANDOM_BLOCKS = {
  'Panel': (S) => {
    // piece size: about 60 to 500 pieces on this panel
    const area = S.width * S.height;
    const sizes = [25, 35, 50, 75, 100].filter((c) => {
      const n = area / ((Math.sqrt(3) / 2) * (c + S.gap) ** 2);
      return n >= 60 && n <= 500;
    });
    return {
      shape: pick(['rect', 'rect', 'oval', 'oval', 'hexagon', 'arch']),
      grid: pick(Object.keys(GRIDS)),
      cell: sizes.length ? pick(sizes) : (area > 500000 ? 50 : 35),
      edgeCut: chance(0.5) ? range(4, 20, 1) : 0,
      edgeBladesFree: false,
    };
  },
  'Base plate': () => {
    const baseShape = pick(['cell', 'cell', 'cell', 'cell', 'circle', 'polygon']);
    return {
      baseShape,
      base: range(1.6, 3, 0.2),
      baseSize: baseShape === 'cell' ? range(0.9, 1) : range(0.85, 1),
      baseSides: range(3, 8, 1),
      baseRotate: range(0, 360, 1),
    };
  },
  'Blade shape': () => ({
    bladeShape: 'base',
    bladeSize: range(0.8, 1),
    tipCut: range(0, 0.06),
    concavity: chance(0.75) ? range(0, 1.8, 0.05) : range(-0.4, 0, 0.05),
    gravity: chance(0.2) ? range(0.2, 0.6) : 0,
  }),
  'Twist': () => ({
    twistAngle: chance(0.45) ? (chance(0.5) ? 1 : -1) * range(15, 60, 1) : 0,
    twistPattern: pick(['uniform', 'checker', 'radial', 'height', 'rings', 'angle', 'noise']),
    twistFreq: range(0.8, 3, 0.05),
  }),
  'Surface': () => {
    const heightPattern = pick(['rings', 'waves', 'ripple', 'dome', 'ramp', 'noise', 'spiral', 'spiral', 'noise', 'waves']);
    const minHeight = range(3, 10, 1);
    return {
      heightPattern,
      minHeight,
      maxHeight: minHeight + range(14, 40, 1),
      heightFreq: range(0.5, heightPattern === 'noise' ? 2 : 3, 0.05),
      heightPhase: range(0, 1),
      heightAngle: range(0, 360, 1),
      heightInvert: chance(0.25),
      centerX: chance(0.6) ? 0 : range(-0.35, 0.35),
      centerY: chance(0.6) ? 0 : range(-0.35, 0.35),
    };
  },
  'Lean': () => ({
    dirPattern: pick(['radial', 'converge', 'swirl', 'flow', 'downhill', 'fixed', 'swirl', 'flow']),
    dirAngle: range(0, 360, 1),
    dirTwist: (chance(0.5) ? 1 : -1) * range(0.4, 2, 0.05),
    dirFreq: range(0.5, 1.5, 0.05),
    reach: range(0.6, 1.4),
  }),
  'Colour': (S, palettes) => ({
    colorMode: pick(['height', 'height', 'rings', 'stripes', 'noise', 'direction', 'random']),
    colorCount: pick([2, 2, 3, 3, 3, 4]),
    colorFreq: range(1, 4, 0.1),
    colorAngle: range(0, 360, 1),
    palette: [...pick(Object.values(palettes))],
  }),
  'Randomness': () => ({ seed: Math.floor(Math.random() * 99999) }),
  'Wooden board (preview)': () => ({
    boardShape: pick(Object.keys(BOARD_SHAPES)),
    boardSides: range(5, 8, 1),
    boardMargin: range(15, 60, 5),
    boardRotate: chance(0.7) ? 0 : range(0, 90, 15),
    wood: pick(Object.keys(WOODS)),
  }),
};

// One block, or all of them
export function randomBlock(title, S, palettes) {
  const f = RANDOM_BLOCKS[title];
  return f ? f(S, palettes) : {};
}
export function randomLook(S, palettes) {
  let out = {};
  for (const title of Object.keys(RANDOM_BLOCKS)) out = { ...out, ...RANDOM_BLOCKS[title]({ ...S, ...out }, palettes) };
  return out;
}
