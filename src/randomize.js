// Randomize, block by block. Each entry rolls the parameters of one block of
// the side panel (same titles as SECTIONS in main.js), within ranges that print
// well. The big Randomize button starts from the default preset and rolls
// every block here; the small dice next to a heading rolls just that block.
// Not here, so never randomized: back & mounting, scale figure, printing.
// The base is always the grid cell and the blade footprint always snaps to it.
import { GRIDS } from './tilings.js';
import { BOARD_SHAPES, WOODS } from './board.js';
import { buildLayout, bladeTopZ } from './layout.js';
import { socketTooShallow, mountDims, mountPoint } from './csg.js';
import { baseThickness } from './shapes.js';

const pick = (a) => a[Math.floor(Math.random() * a.length)];
const range = (lo, hi, step = 0.01) => Math.round((lo + Math.random() * (hi - lo)) / step) * step;
const chance = (p) => Math.random() < p;

export const RANDOM_BLOCKS = {
  'Panel': (S) => {
    // piece size: any whole mm from 25 to 100 that gives about 60 to 500 pieces
    const area = S.width * S.height;
    const sizeFor = (n) => Math.sqrt(area / ((Math.sqrt(3) / 2) * n)) - S.gap; // n pieces
    const lo = Math.max(25, Math.ceil(sizeFor(500))), hi = Math.min(100, Math.floor(sizeFor(60)));
    return {
      shape: pick(['rect', 'rect', 'oval', 'oval', 'hexagon', 'arch']),
      grid: pick(Object.keys(GRIDS)),
      cell: lo <= hi ? range(lo, hi, 1) : lo > 100 ? 100 : 25, // too big a panel: the biggest; too small: the smallest
      edgeCut: chance(0.5) ? range(4, 20, 1) : 0,
      edgeBladesFree: false,
      voronoiSeed: range(1, 999, 1),
      voronoiRegularity: range(0.2, 1, 0.05),
      sizeVar: chance(0.75) ? range(0.3, 0.9) : 0,
      sizePattern: pick(['noise', 'noise', 'centre', 'ramp', 'surface']),
      sizeFreq: range(0.8, 2.5, 0.05),
      sizeAngle: range(0, 360, 1),
      sizeInvert: chance(0.3),
    };
  },
  'Base plate': () => ({
    base: range(1.6, 3, 0.2),
    baseSize: range(0.9, 1),
  }),
  'Blade shape': () => ({
    bladeSize: range(0.8, 1),
    tipCut: range(0, 0.06),
    tipCount: chance(0.2) ? range(2, 4, 1) : 1,
    notchDepth: range(0.15, 0.5, 0.01),
    tipSpread: range(0.7, 1.2, 0.01),
    tipRound: chance(0.3) ? range(0.2, 0.8, 0.01) : 0,
    concavity: chance(0.75) ? range(0, 1.8, 0.05) : range(-0.4, 0, 0.05),
  }),
  'Twist': () => ({
    twistAngle: chance(0.45) ? (chance(0.5) ? 1 : -1) * range(15, 60, 1) : 0,
    twistPattern: pick(['uniform', 'checker', 'radial', 'height', 'rings', 'angle', 'noise']),
    twistFreq: range(0.8, 3, 0.05),
  }),
  'Surface': () => {
    const heightPattern = pick(['rings', 'waves', 'ripple', 'dome', 'ramp', 'noise', 'spiral', 'spiral', 'noise', 'waves']);
    // at least 7 mm: lower pieces get too thin over their click socket
    const minHeight = range(7, 15, 1);
    return {
      heightPattern,
      minHeight,
      maxHeight: range(Math.max(15, minHeight + 5), 40, 1),
      heightFreq: range(0.5, heightPattern === 'noise' ? 2 : 3, 0.05),
      heightPhase: range(0, 1),
      spiralArms: pick([1, 2, 3, 3, 4, 5, 6, 8]),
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
    dirCenterX: chance(0.6) ? 0 : range(-0.35, 0.35),
    dirCenterY: chance(0.6) ? 0 : range(-0.35, 0.35),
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

// Safety net after rolling: no piece too thin for its click socket (it would
// show through the blade). The material over a socket grows with the
// blade's height (the blade leaves the socket at the same loft level), so the
// extra minimum height each thin piece needs is worked out directly and the
// heights are raised by the largest of those. A piece that would need more
// than 20 mm has its blade leave the socket almost at once (strongly hollow
// sides with a strong lean): then the sides get only a little hollow, the lean
// less and the blades a bit taller, in one step. Checked again after each
// change (at most six layouts; a socket that shows through the side can need
// more than the cover on top says, so each step adds at least 2 mm). Returns the changed values.
export function fitSockets(S) {
  const s = { ...S };
  const need = mountDims(s).SOCK_D + 0.8 + 0.2; // what socketTooShallow wants, plus a little
  const zb = baseThickness(s);
  for (let k = 0; k < 6; k++) {
    const thin = buildLayout(s, null).pieces.filter((p) => socketTooShallow(s, p));
    if (!thin.length) break;
    let raise = 0;
    for (const p of thin) {
      const mp = mountPoint(s, p);
      const top = Math.min(...mp.pins.map(([x, y]) => bladeTopZ(s, p, p.x + x, p.y + y)));
      const frac = (top - zb) / p.h; // cover per mm of height (over the thinnest socket)
      raise = Math.max(raise, frac > 0.02 ? (need - zb) / frac - p.h : Infinity);
    }
    raise = Math.max(2, raise);
    if (raise <= 20) {
      s.minHeight += Math.ceil(raise); s.maxHeight += Math.ceil(raise);
    } else {
      // in one step: sides only a little hollow, less lean, and a bit taller
      s.concavity = Math.min(s.concavity, 0.3);
      s.reach = Math.min(s.reach, 0.8);
      s.minHeight += 4; s.maxHeight += 4;
    }
  }
  const out = {};
  for (const k of ['minHeight', 'maxHeight', 'concavity', 'reach']) if (s[k] !== S[k]) out[k] = s[k];
  return out;
}
