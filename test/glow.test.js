// The light field behind the tiles in the preview (src/glow.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lightField } from '../src/glow.js';

const box = (w, h) => [[-w, -h], [w, -h], [w, h], [-w, h]];

test('light reaches the whole panel, brightest near the strip, the same on both sides', () => {
  const { field, inside, size } = lightField([{ outline: box(150, 90), edge: box(165, 105), length: 960 }], 30, 380);
  const at = (x, y) => field[Math.floor((y / 380 + 0.5) * size) * size + Math.floor((x / 380 + 0.5) * size)];
  field.forEach((v, i) => { if (inside[i]) assert.ok(v > 0.3 && v < 6, String(v)); });
  assert.ok(at(135, 0) > at(0, 0));
  assert.ok(Math.abs(at(-120.5, 0.5) - at(120.5, 0.5)) < 0.1 * at(120, 0));
});
