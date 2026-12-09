// Designs the tests run on: the default design and every built-in preset that
// works without a browser (presets with a shape picture need a canvas).
import { DEFAULTS, buildLayout } from '../src/layout.js';
import { PRESETS } from '../src/presets.js';

export function design(values = {}) {
  return { ...structuredClone(DEFAULTS), ...structuredClone(values) };
}

export const DESIGNS = [
  ['Defaults', design()],
  ...Object.entries(PRESETS).filter(([, v]) => !v.shapeImage).map(([name, v]) => [name, design(v)]),
];

const layouts = new Map();
// buildLayout is the slow part: one per design, shared by all tests in a file
export function layoutOf(s) {
  if (!layouts.has(s)) layouts.set(s, buildLayout(s, null, {}));
  return layouts.get(s);
}
