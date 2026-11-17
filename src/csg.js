// Solid modelling with manifold-3d (WASM): one clean solid per piece with the
// number recessed into its back and the click socket cut in.
import { pieceParts } from './geometry.js';
import { baseOutline, baseThickness } from './shapes.js';
import { bladeTopZ } from './layout.js';

const MANIFOLD_URL = 'https://cdn.jsdelivr.net/npm/manifold-3d@2.5.1/manifold.js';
let loading = null;
export function loadManifold() {
  if (!loading) loading = import(MANIFOLD_URL).then(async (m) => { const w = await m.default(); w.setup(); return w; });
  return loading;
}

// Click mount dimensions (mm). The pin sits on the wall tile, the socket in the piece.
export function mountDims(s) {
  const c = s.fitClearance;
  const PIN_R = 2.4, PIN_H = 3.2, BARB = 0.35;
  const barbZ = PIN_H - 1.05;                    // widest point of the barb above the tile
  const d = {
    PIN_R, PIN_H, BARB, barbZ, SLOT: 1.2,
    SOCK_R: PIN_R + c,                         // socket bore
    SOCK_D: PIN_H + 0.4,                       // socket depth into the piece
    GROOVE_R: PIN_R + BARB + c * 0.75,         // undercut the barb snaps into
    G0: barbZ - 0.4, G1: barbZ + 0.5,
    KEY_R: 1.3,
    KEYHOLE_R: 1.3 + c,
  };
  // The key pin makes each piece fit one way only (wall-up = +y). Its hole stays
  // inside the base plate (the blade may not cover that spot), so it needs a base.
  d.KEYHOLE_D = Math.min(2.4, baseThickness(s) - 0.6);
  d.hasKey = d.KEYHOLE_D >= 0.9;
  d.KEY_H = d.KEYHOLE_D - 0.4;
  d.keyY = Math.max(d.GROOVE_R + d.KEYHOLE_R + 1, s.cell * 0.25);
  return d;
}

// ---------- mesh <-> manifold ----------
export function toManifold(W, mesh) {
  const vp = new Float32Array(mesh.verts.length * 3);
  mesh.verts.forEach((v, i) => { vp[i * 3] = v[0]; vp[i * 3 + 1] = v[1]; vp[i * 3 + 2] = v[2]; });
  const tv = new Uint32Array(mesh.tris.length * 3);
  mesh.tris.forEach((t, i) => { tv[i * 3] = t[0]; tv[i * 3 + 1] = t[1]; tv[i * 3 + 2] = t[2]; });
  const m = new W.Mesh({ numProp: 3, vertProperties: vp, triVerts: tv });
  m.merge();
  return new W.Manifold(m);
}

export function fromManifold(man) {
  const m = man.getMesh();
  const verts = [], tris = [];
  for (let i = 0; i < m.vertProperties.length; i += m.numProp) verts.push([m.vertProperties[i], m.vertProperties[i + 1], m.vertProperties[i + 2]]);
  for (let i = 0; i < m.triVerts.length; i += 3) tris.push([m.triVerts[i], m.triVerts[i + 1], m.triVerts[i + 2]]);
  return { verts, tris };
}

// Collects wasm objects so they can be freed together.
export function scope() {
  const list = [];
  const k = (o) => { list.push(o); return o; };
  k.free = () => { for (const o of list) { try { o.delete(); } catch {} } list.length = 0; };
  return k;
}

// ---------- digits (blocky 7-segment font) ----------
const SEGMENTS = { 0: 'abcdef', 1: 'bc', 2: 'abged', 3: 'abgcd', 4: 'fgbc', 5: 'afgcd', 6: 'afgedc', 7: 'abc', 8: 'abcdefg', 9: 'abcdfg' };
export const textWidth = (n, h) => n * 0.6 * h + (n - 1) * 0.25 * h;

// Text as a CrossSection centred on the origin. mirror = readable from behind.
export function textSection(W, str, h, mirror) {
  const w = 0.6 * h, t = 0.18 * h, hm = h / 2, gap = 0.25 * h;
  const R = { a: [0, h - t, w, h], b: [w - t, hm, w, h], c: [w - t, 0, w, hm], d: [0, 0, w, t], e: [0, 0, t, hm], f: [0, hm, t, h], g: [0, hm - t / 2, w, hm + t / 2] };
  const total = textWidth(str.length, h);
  const rects = [];
  [...str].forEach((ch, i) => {
    const x0 = i * (w + gap) - total / 2;
    for (const sg of SEGMENTS[ch] || '') {
      const [x1, y1, x2, y2] = R[sg];
      let r = [[x0 + x1, y1 - hm], [x0 + x2, y1 - hm], [x0 + x2, y2 - hm], [x0 + x1, y2 - hm]];
      if (mirror) r = r.map(([x, y]) => [-x, y]).reverse();
      rects.push(r);
    }
  });
  return new W.CrossSection(rects, 'Positive');
}

// Inradius of a polygon around the origin (distance to the nearest edge)
function inradius(pts) {
  let best = Infinity;
  for (let i = 0; i < pts.length; i++) {
    const [ax, ay] = pts[i], [bx, by] = pts[(i + 1) % pts.length];
    const dx = bx - ax, dy = by - ay;
    const t = Math.max(0, Math.min(1, -(ax * dx + ay * dy) / (dx * dx + dy * dy || 1)));
    best = Math.min(best, Math.hypot(ax + t * dx, ay + t * dy));
  }
  return best;
}

// Outline of the piece's back face in the panel frame
function backOutline(s, p) {
  const b = baseOutline(s, p.theta, p.R);
  if (b && baseThickness(s) > 0) return b;
  const c = Math.cos(p.theta), sn = Math.sin(p.theta);
  return p.foot.map(([x, y]) => [x * c - y * sn, x * sn + y * c]);
}

// Where the number goes on the back: { h, y } in the panel frame, or null if it does not fit.
export function numberPlacement(s, p) {
  const n = String(p.n).length;
  const Rc = inradius(backOutline(s, p)) - 1;
  const avoid = s.clickMount ? mountDims(s).GROOVE_R + 1 : 0;
  for (let h = 8; h >= 2.5; h -= 0.25) {
    const w = textWidth(n, h);
    if (s.clickMount) {
      if ((w / 2) ** 2 + (avoid + h) ** 2 <= Rc * Rc) return { h, y: -(avoid + h / 2) };
    } else if ((w / 2) ** 2 + (h / 2) ** 2 <= Rc * Rc) return { h, y: 0 };
  }
  return null;
}

// Is the piece solid enough above its centre for the click socket?
export function socketTooShallow(s, p) {
  const zb = baseThickness(s);
  const top = Math.max(bladeTopZ(s, p, p.x, p.y), zb);
  return top - mountDims(s).SOCK_D < 0.8;
}

// One piece as a single solid in its lean frame (as it lies on the plate).
export function pieceSolid(W, s, p) {
  const k = scope();
  try {
    const parts = pieceParts(s, p).map((m) => k(toManifold(W, m)));
    let man = parts.length > 1 ? k(W.Manifold.union(parts)) : parts[0];
    const cuts = [];
    if (s.clickMount) {
      const d = mountDims(s);
      // thin piece: add a small solid boss so the socket cannot break through the front
      if (socketTooShallow(s, p)) {
        man = k(man.add(k(W.Manifold.cylinder(d.SOCK_D + 0.9, d.GROOVE_R + 1.2, d.GROOVE_R + 0.6, 40))));
      }
      cuts.push(k(W.Manifold.cylinder(d.SOCK_D + 0.05, d.SOCK_R, d.SOCK_R, 40).translate([0, 0, -0.05])));
      cuts.push(k(W.Manifold.cylinder(d.G1 - d.G0, d.GROOVE_R, d.GROOVE_R, 40).translate([0, 0, d.G0])));
      // chamfer the socket mouth so the pin finds its way in
      cuts.push(k(W.Manifold.cylinder(0.6, d.SOCK_R + 0.6, d.SOCK_R, 40).translate([0, 0, -0.001])));
      if (d.hasKey) cuts.push(k(W.Manifold.cylinder(d.KEYHOLE_D + 0.05, d.KEYHOLE_R, d.KEYHOLE_R, 24).translate([0, d.keyY, -0.05])));
    }
    if (s.backNumbers) {
      const pl = numberPlacement(s, p);
      if (pl) {
        const cs = k(textSection(W, String(p.n), pl.h, true));
        cuts.push(k(cs.extrude(s.numberDepth + 0.05).translate([0, pl.y, -0.05])));
      }
    }
    if (cuts.length) {
      const all = k(W.Manifold.union(cuts));
      const rotated = k(all.rotate([0, 0, (-p.theta * 180) / Math.PI]));
      man = k(man.subtract(rotated));
    }
    return fromManifold(man);
  } finally {
    k.free();
  }
}
