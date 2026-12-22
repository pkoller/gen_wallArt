// The light frame's parts and the tiles on them, as real solids (the backlit preset).
// One thickness per test file, so they run at the same time.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import Module from 'manifold-3d';
import { planTiles, tileSections, tileSolid } from '../src/tiles.js';
import { lightSegment, lightHoles, MIN_DEPTH } from '../src/lightframe.js';
import { toManifold, scope } from '../src/csg.js';
import { PRESETS } from '../src/presets.js';
import { design, layoutOf } from './designs.js';

const W = await Module();
W.setup();
const volume = (m) => m.getProperties().volume;
const planned = (s) => {
  const plan = planTiles(s, layoutOf(s));
  return { plan, sections: tileSections(W, s, plan) };
};

// extra: more settings (frame offset, smoothing, strip facing)
export const testSolids = (tileThickness, extra = {}) => test(`Ice ice baby with ${tileThickness} mm tiles${Object.keys(extra).length ? ' and ' + JSON.stringify(extra) : ''}, real solids`, () => {
  const s = design({ ...PRESETS['Ice ice baby'], lightFrame: true, tileThickness, ...extra });
  const { plan, sections } = planned(s), D = plan.light.depth, k = scope();
  try {
    assert.ok(D >= MIN_DEPTH);
    const parts = plan.light.segments.map((g) => k(toManifold(W, lightSegment(W, s, plan, g).mesh)));
    parts.forEach((m, i) => {
      assert.equal(m.decompose().map((c) => k(c)).length, 1, `F${i + 1} is one part`);
      for (const n of parts.slice(i + 1)) assert.ok(volume(k(m.intersect(n))) < 1e-3, 'two parts overlap');
      // a pin ends below the tile's front: the blade over it lies flat
      assert.ok(m.boundingBox().max[2] < D + tileThickness);
    });
    const frame = k(W.Manifold.union(parts));
    // the wall is the panel's exact outline (or the planned wall): right under the tiles, all the way up
    const tiles = k(k(W.CrossSection.union(sections.map((c) => k(c.offset(0.6, 'Miter', 2))))).offset(-0.6, 'Miter', 2));
    const panel = k(new W.CrossSection(plan.light.rings.map((r) => r.edge), 'Positive'));
    assert.ok(k(panel.subtract(tiles)).area() < 1, 'the wall leaves the tiles');
    const top = k(frame.slice(D - 0.5)), band = k(panel.subtract(k(panel.offset(-2, 'Miter', 2))));
    assert.ok(k(top.subtract(panel)).area() < 1, 'the wall sticks out');
    assert.ok(k(band.subtract(top)).area() < 0.01 * band.area(), 'the wall leaves the outline');
    plan.tiles.forEach((t, i) => {
      const q = scope(); // a tile is heavy: freed before the next one
      try {
        const tile = q(toManifold(W, tileSolid(W, s, plan, t, sections[i]).mesh));
        assert.equal(tile.decompose().map((c) => q(c)).length, 1);
        for (const [x, y] of lightHoles(s, plan, t)) {
          // just the surroundings of the pin
          const box = q(q(W.Manifold.cylinder(20, 9, 9, 32)).translate([x, y, D - 5]));
          const pin = q(frame.intersect(box)), hole = q(tile.intersect(q(box.translate([0, 0, -D]))));
          const overlap = (up) => volume(q(q(hole.translate([0, 0, D + up])).intersect(pin)));
          // only the barb's flank presses, as on the blades' clips
          const seated = overlap(0), lifted = overlap(0.5);
          assert.ok(seated > 0.2 && seated < 0.6, `tile ${t.n}: ${seated.toFixed(3)} mm³`);
          // pulled off, the barb has to pass the hole: the clip holds
          assert.ok(lifted > 1.5 * seated, `tile ${t.n} is held: ${lifted.toFixed(3)} mm³`);
        }
        // the whole tile lies on the frame without cutting into it anywhere else
        const all = volume(q(q(tile.translate([0, 0, D])).intersect(frame)));
        assert.ok(all < 0.6 * lightHoles(s, plan, t).length, `tile ${t.n} cuts into the frame: ${all.toFixed(2)} mm³`);
      } finally { q.free(); }
    });
  } finally { k.free(); }
});
