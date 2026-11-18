// "Randomize": a new look for the same panel. Size, shape, grid, piece size,
// mounting, board and print settings stay; heights, blades, twist, lean and
// colours are rolled within ranges that print well and look good.
const pick = (a) => a[Math.floor(Math.random() * a.length)];
const range = (lo, hi, step = 0.01) => Math.round((lo + Math.random() * (hi - lo)) / step) * step;
const chance = (p) => Math.random() < p;

export function randomLook(S, palettes) {
  const heightPattern = pick(['rings', 'waves', 'ripple', 'dome', 'ramp', 'noise', 'spiral', 'spiral', 'noise', 'waves']);
  const minHeight = range(3, 10, 1);
  const twisted = chance(0.45);
  const bladeShape = chance(0.6) ? 'base' : pick(['triangle', 'polygon', 'star', 'circle']);
  const colorCount = pick([2, 2, 3, 3, 3, 4]);
  const palette = [...pick(Object.values(palettes))];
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

    bladeShape,
    bladeSides: range(3, 7, 1),
    starInner: range(0.35, 0.65),
    bladeSize: range(0.75, 1),
    bladeWidth: range(0.35, 1),
    bladeRotate: range(0, 360, 1),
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
    colorCount,
    colorFreq: range(1, 4, 0.1),
    colorAngle: range(0, 360, 1),
    palette,
    seed: Math.floor(Math.random() * 99999),
  };
}
