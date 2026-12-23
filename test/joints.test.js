// The click-in tabs between wall tiles (src/joints.js), on the real solids.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import Module from 'manifold-3d';
import { planTiles, tileSections, tileSolid, tileGroups, pinLengths, lockingPin, TILE_MARGIN } from '../src/tiles.js';
import { tabsClash } from '../src/joints.js';
import { toManifold, mountObstacles } from '../src/csg.js';
import { DESIGNS, design, layoutOf } from './designs.js';

const W = await Module();
W.setup();
const volume = (m) => m.getProperties().volume;
const planned = (s) => {
  const plan = planTiles(s, layoutOf(s));
  return { plan, sections: tileSections(W, s, plan) };
};

for (const [name, s] of DESIGNS) {
  describe(name, () => {
    const { plan, sections } = planned(s);

    test('the tiles hold together as one panel', () => {
      assert.equal(tileGroups(plan).length, 1);
    });

    test('a tile with its tabs fits on the build plate', () => {
      sections.forEach((cs, i) => {
        const b = cs.bounds(), size = Math.max(b.max[0] - b.min[0], b.max[1] - b.min[1]);
        assert.ok(size <= s.plateSize - 2 * TILE_MARGIN + 0.5, `tile ${i + 1}: ${size.toFixed(1)} mm`);
      });
    });

    test('no two tabs touch', () => {
      for (const [i, a] of plan.tabs.entries()) for (const b of plan.tabs.slice(i + 1)) {
        assert.ok(Math.hypot(a.x - b.x, a.y - b.y) > 60 || !tabsClash(a, b), `tabs ${a.n} and ${b.n}`);
      }
    });

    // the opening for a tab must not cut into a click pin's moat: that clip would break
    test('every tab stays clear of the click pins', () => {
      if (!s.clickMount) return;
      for (const t of plan.tabs) for (const p of plan.tiles[t.ib].pieces) for (const [x, y, r] of mountObstacles(s, p)) {
        const u = (x - t.x) * Math.cos(t.ang) + (y - t.y) * Math.sin(t.ang), v = -(x - t.x) * Math.sin(t.ang) + (y - t.y) * Math.cos(t.ang);
        const box = Math.hypot(Math.max(t.z.NL - u, 0, u - t.z.X), Math.max(0, Math.abs(v) - t.z.HW / 2));
        assert.ok(box > r, `tab ${t.n}, piece ${p.n}`);
      }
    });

    test('one locking pin per tab', () => {
      assert.equal(pinLengths(plan).reduce((n, p) => n + p.count, 0), plan.tabs.length);
    });
  });
}

// Where the tabs sit on a seam, on designs whose pieces leave them room
const ROOMY = ['Defaults', 'Big Autumn circle', 'Greenwall', 'Ocean flow', 'White lava', 'Silk waves', 'Square ring', 'Lava'];
for (const [name, s] of DESIGNS.filter(([n]) => ROOMY.includes(n))) {
  describe(`${name}: tabs along a seam`, () => {
    const { plan } = planned(s);
    const seams = plan.seams.map((q) => ({ ...q, us: plan.tabs.filter((t) => (t.ia === q.ia && t.ib === q.ib) || (t.ia === q.ib && t.ib === q.ia)).sort((a, b) => a.u - b.u) }));

    test('a seam is measured once along its length', () => {
      for (const q of seams) assert.ok(Math.abs(q.along - q.length) < 0.1 * q.length + 3, `tiles ${q.a} and ${q.b}: ${q.along.toFixed(0)} for ${q.length.toFixed(0)} mm`);
    });

    test('a single tab sits in the middle', () => {
      for (const q of seams.filter((x) => x.us.length === 1)) assert.ok(Math.abs(q.us[0].u - q.along / 2) < 1.5, `tiles ${q.a} and ${q.b}`);
    });

    test('of several, the outer ones leave no loose end', () => {
      for (const q of seams.filter((x) => x.us.length > 1)) {
        const a = q.us[0], b = q.us[q.us.length - 1];
        const loose = Math.max(a.u - a.z.HW / 2, q.along - b.u - b.z.HW / 2);
        assert.ok(loose < 25, `tiles ${q.a} and ${q.b}: ${loose.toFixed(0)} mm`);
      }
    });

    test('the ones between are spread evenly', () => {
      for (const q of seams.filter((x) => x.us.length > 2)) {
        const u = q.us.map((t) => t.u), step = (u[u.length - 1] - u[0]) / (u.length - 1);
        u.forEach((v, i) => assert.ok(Math.abs(v - u[0] - i * step) < 0.25 * step, `tiles ${q.a} and ${q.b}: ${u.map((x) => x.toFixed(0))}`));
      }
    });
  });
}

test('no tabs when connectors are switched off', () => {
  const { plan } = planned(design({ connectors: 0 }));
  assert.equal(plan.tabs.length, 0);
});

// The real solids: the default design, the thinnest tiles, and small pieces where
// some seams have bow-ties instead
const SOLID = { width: 300, height: 260, tileSize: 170 };
for (const [name, s] of [
  ['4 mm tiles', design(SOLID)],
  ['2.5 mm tiles', design({ ...SOLID, tileThickness: 2.5 })],
  ['hexagons of 25 mm', design({ ...SOLID, cell: 25, gap: 0.5 })],
  ['voronoi', design({ ...SOLID, grid: 'voronoi', cell: 35, gap: 0.5 })],
  ['very small pieces', design({ ...SOLID, width: 220, cell: 18 })],
]) {
  describe(`solids: ${name}`, () => {
    const { plan, sections } = planned(s);
    const solids = plan.tiles.map((t, i) => toManifold(W, tileSolid(W, s, plan, t, sections[i]).mesh));

    test('there is something to join', () => {
      assert.ok(plan.tiles.length > 1 && plan.tabs.length + plan.connectors.length > 0);
      assert.equal(tileGroups(plan).length, 1);
    });

    test('every tile is one solid', () => {
      assert.deepEqual(solids.map((m) => m.decompose().length), solids.map(() => 1));
    });

    test('joined tiles do not overlap', () => {
      for (const q of plan.seams) assert.ok(volume(solids[q.ia].intersect(solids[q.ib])) < 0.01, `tiles ${q.a} and ${q.b}`);
    });

    test('joined tiles hold each other: the ridge catches when one is lifted', () => {
      for (const q of plan.seams.filter((x) => x.length > 35)) {
        assert.ok(volume(solids[q.ia].translate([0, 0, 0.6]).intersect(solids[q.ib])) > 0.2, `tiles ${q.a} and ${q.b}`);
      }
    });

    for (const t of plan.tabs) {
      test(`tab ${t.n}: goes in with its spring bent, holds when let go, locking pin fits`, () => {
        const { z } = t, at = (m) => m.rotate([0, 0, (t.ang * 180) / Math.PI]).translate([t.x, t.y, 0]);
        const A = solids[t.ia], B = solids[t.ib];
        const strip = A.intersect(at(W.Manifold.cube([6, z.SL - 0.8, 14]).translate([z.X - 0.81, 0.4 - z.SL / 2, -2])));
        const bent = [-z.nose * Math.cos(t.ang), -z.nose * Math.sin(t.ang)];
        for (const dz of [-1.2, -0.6, 0.6, 1.2]) assert.ok(volume(strip.translate([...bent, dz]).intersect(B)) < 0.05, `bent, ${dz} mm up`);
        assert.ok(volume(strip.translate([0, 0, 0.8]).intersect(B)) > 0.3, 'the nose holds');
        const pin = toManifold(W, lockingPin(W, s, z.PIN)).rotate([90, 0, 0]).rotate([0, 0, 90]), b = pin.boundingBox();
        const inSlot = at(pin.translate([z.X - 1.3 - (b.min[0] + b.max[0]) / 2, 0, 0.2 - b.min[2]]));
        assert.ok(volume(inSlot.intersect(A)) < 0.02 && volume(inSlot.intersect(B)) < 0.02, 'pin');
        // and it blocks the spring: bent in, the strip would hit the pin
        assert.ok(volume(strip.translate([...bent, 0]).intersect(inSlot)) > 0.5, 'locked');
      });
    }
  });
}
