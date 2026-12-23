// The light frame's options: offset in and out (the wall tiles grow with it),
// a smoothed outline and an LED strip facing the wall.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import Module from 'manifold-3d';
import { planTiles, tileSections, TILE_MARGIN } from '../src/tiles.js';
import { edgeDistance, pointInPolygon } from '../src/shapes.js';
import { PRESETS } from '../src/presets.js';
import { design, layoutOf } from './designs.js';

const W = await Module();
W.setup();
const toXY = (loop) => Array.from(loop, (q) => [q.x ?? q[0], q.y ?? q[1]]);
const base = design({ ...PRESETS['Ice ice baby'], lightFrame: true });
function planned(extra) {
  const s = { ...base, ...extra }, plan = planTiles(s, layoutOf(s));
  const sections = tileSections(W, s, plan);
  const tiles = W.CrossSection.union(sections.map((c) => c.offset(0.6, 'Miter', 2))).offset(-0.6, 'Miter', 2);
  const loops = tiles.toPolygons().map(toXY);
  tiles.delete();
  return { s, plan, light: plan.light, loops };
}
const inside = (loops, x, y) => loops.reduce((odd, P) => (pointInPolygon(x, y, P) ? !odd : odd), false);
const toTiles = (loops, x, y) => Math.min(...loops.map((P) => edgeDistance(x, y, P)));
const perimeter = (P) => P.reduce((a, [x, y], i) => a + Math.hypot(P[(i + 1) % P.length][0] - x, P[(i + 1) % P.length][1] - y), 0);
const sound = (s, light) => {
  assert.ok(light && light.segments.length && light.pins.length);
  for (const g of light.segments) {
    const pts = g.foot.flat(), xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
    assert.ok(Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) <= s.plateSize - 2 * TILE_MARGIN, `F${g.n}`);
  }
};

const plain = planned({});
describe('Ice ice baby, light frame', () => {
  test('offset inward: the wall runs that far inside the tiles', () => {
    const { s, light, loops } = planned({ lightOffset: -10 });
    sound(s, light);
    for (const r of light.rings) for (const [x, y] of r.edge) {
      assert.ok(inside(loops, x, y), 'inside');
      assert.ok(toTiles(loops, x, y) > 9.5, `${toTiles(loops, x, y).toFixed(2)} mm`);
    }
  });

  test('offset outward: the wall tiles grow with the wall and still cover it', () => {
    const { s, light, loops } = planned({ lightOffset: 10 });
    sound(s, light);
    const span = (L) => { const xs = L.flat().map((p) => p[0]); return Math.max(...xs) - Math.min(...xs); };
    assert.ok(span(loops) > span(plain.loops) + 2 * 9, `${span(loops).toFixed(1)} vs ${span(plain.loops).toFixed(1)}`);
    assert.ok(span(light.rings.map((r) => r.edge)) > span(plain.light.rings.map((r) => r.edge)) + 2 * 9);
    for (const r of light.rings) for (const [x, y] of r.edge) assert.ok(inside(loops, x, y) || toTiles(loops, x, y) < 0.7);
  });

  test('smoothing rounds the outline and keeps it under the tiles', () => {
    const { s, light, loops } = planned({ lightSmooth: 40 });
    sound(s, light);
    const len = (l) => l.rings.reduce((a, r) => a + perimeter(r.edge), 0);
    assert.ok(len(light) < 0.97 * len(plain.light), `${len(light).toFixed(0)} vs ${len(plain.light).toFixed(0)}`);
    for (const r of light.rings) for (const [x, y] of r.edge) assert.ok(inside(loops, x, y) || toTiles(loops, x, y) < 0.7);
  });

  test('a strip facing the wall: the rail leaves room for it, the glow comes off the wall', () => {
    const { s, light } = planned({ ledFacing: 'out' });
    sound(s, light);
    for (const r of light.rings) {
      assert.equal(r.glowFrom, r.edge);
      for (const [x, y] of r.outline) assert.ok(edgeDistance(x, y, r.edge) > 14.4, `${edgeDistance(x, y, r.edge).toFixed(2)} mm`);
    }
    for (const r of plain.light.rings) assert.equal(r.glowFrom, r.outline);
  });
});
