import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { planTiles, overlappingConnectors, clipsOverPockets } from '../src/tiles.js';
import { DESIGNS, layoutOf } from './designs.js';

const withTiles = DESIGNS.filter(([, s]) => s.tileThickness > 0);

for (const [name, s] of withTiles) {
  describe(name, () => {
    const layout = layoutOf(s);
    const plan = planTiles(s, layout);

    test('every piece sits on exactly one wall tile', () => {
      const seen = new Map();
      for (const t of plan.tiles) for (const p of t.pieces) seen.set(p.n, (seen.get(p.n) || 0) + 1);
      for (const p of layout.pieces) assert.equal(seen.get(p.n), 1, `piece ${p.n}`);
    });

    test('no two connector pockets overlap', () => {
      const bad = overlappingConnectors(s, plan.connectors).map(([a, b]) => `${a.n}+${b.n}`);
      assert.deepEqual(bad, []);
    });

    test('every connector joins two different tiles', () => {
      for (const c of plan.connectors) assert.notEqual(c.a, c.b, `connector ${c.n}`);
    });

    // 2026-12-09: a pocket under a click pin made its moat shallower, so that
    // clip was shorter and clicked differently (piece 39, "italian ice")
    test('every clip is the same length (no moat over a connector pocket)', () => {
      const bad = clipsOverPockets(s, plan).map((c) => `piece ${c.piece} on tile ${c.tile}`);
      assert.deepEqual(bad, []);
    });

    test('the same design gives the same tiles', () => {
      const again = planTiles(s, layoutOf(s));
      assert.equal(again.tiles.length, plan.tiles.length);
      assert.equal(again.connectors.length, plan.connectors.length);
    });
  });
}
