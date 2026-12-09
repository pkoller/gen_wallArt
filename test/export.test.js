import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { packPlates } from '../src/export.js';
import { DESIGNS, layoutOf } from './designs.js';

for (const [name, s] of DESIGNS) {
  describe(name, () => {
    const layout = layoutOf(s);
    const plates = packPlates(s, layout);

    test('every piece is on exactly one build plate', () => {
      const count = new Map();
      for (const pl of plates) for (const it of pl.items) count.set(it.piece.n, (count.get(it.piece.n) || 0) + 1);
      for (const p of layout.pieces) assert.equal(count.get(p.n), 1, `piece ${p.n}`);
    });

    test('a build plate holds one filament colour only', () => {
      for (const pl of plates) for (const it of pl.items) assert.equal(it.piece.color, pl.color, `plate ${pl.number}`);
    });

    test('build plates are numbered 1, 2, 3, ...', () => {
      assert.deepEqual(plates.map((p) => p.number), plates.map((_, i) => i + 1));
    });
  });
}
