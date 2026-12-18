import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { planTiles, overlappingConnectors, clipsOverPockets, KEYHOLE } from '../src/tiles.js';
import { mountDims, mountObstacles, socketTooShallow } from '../src/csg.js';
import { DESIGNS, design, layoutOf } from './designs.js';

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

    // 2026-12-18: a pin moved aside for the keyhole was moved too little, and the
    // keyhole cut into it (Monochrome flower, piece 25)
    test('the keyhole stays clear of every click pin', () => {
      const kh = plan.keyhole;
      if (!kh || !s.clickMount) return;
      for (const p of layout.pieces) for (const [x, y, r] of mountObstacles(s, p)) {
        const d = Math.hypot(x - kh.x, y - Math.max(kh.y, Math.min(kh.y + KEYHOLE.LEN, y)));
        assert.ok(d > KEYHOLE.HEAD_R + r, `piece ${p.n}`);
      }
    });

    test('the same design gives the same tiles', () => {
      const again = planTiles(s, layoutOf(s));
      assert.equal(again.tiles.length, plan.tiles.length);
      assert.equal(again.connectors.length, plan.connectors.length);
    });
  });
}

// Presets only: the plain default design has some blades that are too low (the app warns)
for (const [name, s] of withTiles.filter(([n, d]) => n !== 'Defaults' && d.clickMount)) {
  test(`${name}: no click socket shows through a blade`, () => {
    const layout = layoutOf(s);
    planTiles(s, layout); // the keyhole may push pins sideways
    assert.deepEqual(layout.pieces.filter((p) => socketTooShallow(s, p)).map((p) => p.n), []);
  });
}

// 2026-12-16: PLA fingers broke off at the root. Strain of a finger bent in by
// the barb, as a beam: 3 * bend * distance to the neutral axis / length squared.
test('click pin fingers bend little enough for PLA on a 3 mm tile', () => {
  const s = design({ tileThickness: 3 });
  const d = mountDims(s);
  const length = d.barbZ + (s.tileThickness - 1) - d.ROOT;
  const bend = d.PIN_R + d.BARB - d.SOCK_R;
  // 1.05 mm: neutral axis of a quarter sleeve (less the slots) to its far fibre
  const strain = (3 * bend * 1.05) / length ** 2;
  assert.ok(strain < 0.03, `strain ${(100 * strain).toFixed(1)} %`);
});
