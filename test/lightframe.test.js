// The light frame for LED strips (src/lightframe.js), planned for every design and
// built as real solids for the backlit preset.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import Module from 'manifold-3d';
import { planTiles, tileSections, TILE_MARGIN } from '../src/tiles.js';
import { cutDistance, postRadius } from '../src/lightframe.js';
import { mountDims, mountObstacles } from '../src/csg.js';
import { edgeDistance } from '../src/shapes.js';
import { DESIGNS, design, layoutOf } from './designs.js';

const W = await Module();
W.setup();
const planned = (s) => {
  const plan = planTiles(s, layoutOf(s));
  return { plan, sections: tileSections(W, s, plan) };
};

for (const [name, base] of DESIGNS) {
  describe(name, () => {
    const s = { ...base, lightFrame: true };
    const { plan, sections } = planned(s), light = plan.light, d = mountDims(s);

    test('there is a frame, and every cut makes a part', () => {
      assert.ok(light);
      for (const r of light.rings) assert.equal(r.segments.length, Math.max(1, r.cuts.length));
    });

    test('every part fits on the build plate', () => {
      for (const g of light.segments) {
        const pts = g.foot.flat(), xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
        const size = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
        assert.ok(size <= s.plateSize - 2 * TILE_MARGIN, `F${g.n}: ${size.toFixed(1)} mm`);
      }
    });

    test('its pins stay clear of the click pins and of the tile edges', () => {
      for (const p of light.pins) {
        const i = plan.tiles.findIndex((t) => t.n === p.tile);
        for (const q of plan.tiles[i].pieces) for (const [x, y, r] of mountObstacles(s, q)) assert.ok(Math.hypot(x - p.x, y - p.y) > r + d.GROOVE_R, `pin ${p.n}, piece ${q.n}`);
        for (const loop of sections[i].toPolygons()) assert.ok(edgeDistance(p.x, p.y, Array.from(loop, (q) => [q.x ?? q[0], q.y ?? q[1]])) > d.GROOVE_R + 1.5, `pin ${p.n}, edge of tile ${p.tile}`);
      }
    });

    test('no cut runs through a post or a screw hole', () => {
      for (const r of light.rings) for (const c of r.cuts) {
        for (const p of light.pins) assert.ok(cutDistance(c, p.x, p.y) > postRadius(s) + 0.5, `pin ${p.n}`);
        for (const q of light.screws) assert.ok(cutDistance(c, q.x, q.y) > s.screwDiameter + 1, 'screw');
      }
    });

    test('the tiles have no wall screws and no keyhole, the frame has', () => {
      assert.ok(plan.tiles.every((t) => !t.screws.length) && !plan.keyhole);
      if (s.screws) assert.ok(light.screws.length);
      if (s.keyhole) assert.ok(light.keyhole);
    });
  });
}

test('no frame when it is switched off', () => {
  assert.equal(planned(design()).plan.light, null);
});
