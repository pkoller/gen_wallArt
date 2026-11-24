// Solid modelling with manifold-3d (WASM): one clean solid per piece with the
// number recessed into its back and the click socket cut in.
import { pieceParts } from './geometry.js';
import { baseThickness, pointInPolygon, edgeDistance } from './shapes.js';
import { bladeTopZ, pieceBase } from './layout.js';

const MANIFOLD_URL = 'https://cdn.jsdelivr.net/npm/manifold-3d@2.5.1/manifold.js';
let loading = null;
export function loadManifold() {
  if (!loading) loading = import(MANIFOLD_URL).then(async (m) => { const w = await m.default(); w.setup(); return w; });
  return loading;
}

// Click mount dimensions (mm). The pin sits on the wall tile, the socket in the piece.
export function mountDims(s) {
  const c = s.fitClearance;
  // The pin is a hollow sleeve split into four springy fingers. It stands in a
  // ring-shaped moat in the tile, so the fingers start deep inside the tile and
  // are long enough to bend: a short solid split pin could hardly bend at all,
  // clicked on very hard and broke.
  // 6 mm across (4.8 mm fingers broke too easily); fit 0.05 clicked best in test prints
  const PIN_R = 3.0, PIN_H = 3.2, BARB = 0.25;
  const barbZ = PIN_H - 0.9;                     // widest point of the barb above the tile
  const d = {
    PIN_R, PIN_H, BARB, barbZ,
    SLOT: 1.0,                                 // two crossing slots: four fingers
    PIN_IN: 1.7,                               // the sleeve's inner radius (fingers 1.3 mm thick)
    MOAT_R: PIN_R + 0.6,                       // the moat around the pin, into the tile
    PIN_CH: 0.4,                               // 45 degree chamfer around the pin root, on the moat floor
    MOUTH: 0.4,                                // lead-in chamfer at the socket mouth
    SOCK_R: PIN_R + c * 0.5,                   // socket bore (half the fit clearance: a full one let pieces wobble)
    SOCK_D: PIN_H + 0.4,                       // socket depth into the piece
    GROOVE_R: PIN_R + BARB + c * 0.25 - 0.05,  // undercut the barb snaps into (the fingers stay a touch pressed: no wobble)
    // the groove: straight from the barb's widest point up (G0..G1); below it a 45
    // degree cone that matches the barb's lower flank, so the piece sits snug (no
    // axial play) and comes off by sliding over it instead of catching on a step
    G0: barbZ, G1: barbZ + 0.5,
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
  const b = pieceBase(s, p);
  if (b && baseThickness(s) > 0) return b;
  const c = Math.cos(p.theta), sn = Math.sin(p.theta);
  return p.foot.map(([x, y]) => [x * c - y * sn, x * sn + y * c]);
}

// Where the click socket sits on a piece (panel frame, relative to its centre):
// the centre, or the middle of what is left of a piece trimmed by the edge cut.
// socket/key are false when they do not fit; such a piece is glued instead.
// p.pinShift moves it sideways (the keyhole pushes click pins out of its way).
export function mountPoint(s, p, shift = p.pinShift) {
  const back = backOutline(s, p);
  const [ax, ay] = p.anchor || [0, 0];
  const x = ax + (shift ? shift[0] : 0), y = ay + (shift ? shift[1] : 0);
  const d = mountDims(s);
  const socket = !!s.clickMount && pointInPolygon(x, y, back) && edgeDistance(x, y, back) >= d.GROOVE_R + 1.2;
  const key = socket && d.hasKey && pointInPolygon(x, y + d.keyY, back) && edgeDistance(x, y + d.keyY, back) >= d.KEYHOLE_R + 0.8;
  return { x, y, socket, key };
}

// Where the number goes on the back: { h, x, y } in the panel frame, or null if it does not fit.
export function numberPlacement(s, p) {
  const n = String(p.n).length;
  const mp = mountPoint(s, p);
  const back = backOutline(s, p).map(([x, y]) => [x - mp.x, y - mp.y]);
  const Rc = inradius(back) - 1;
  const avoid = mp.socket ? mountDims(s).GROOVE_R + 1 : 0;
  for (let h = 8; h >= 2.5; h -= 0.25) {
    const w = textWidth(n, h);
    if (mp.socket) {
      if ((w / 2) ** 2 + (avoid + h) ** 2 <= Rc * Rc) return { h, x: mp.x, y: mp.y - (avoid + h / 2) };
    } else if ((w / 2) ** 2 + (h / 2) ** 2 <= Rc * Rc) return { h, x: mp.x, y: mp.y };
  }
  return null;
}

// Is the piece solid enough above its socket for the click socket?
export function socketTooShallow(s, p) {
  const mp = mountPoint(s, p);
  if (!mp.socket) return false;
  const zb = baseThickness(s);
  // a snapped tip may sit lower at a corner: count with the lowest
  const dz = p.snap ? Math.min(0, ...p.snap.map((d) => (d ? d[2] : 0))) : 0;
  const top = Math.max(bladeTopZ(s, p, p.x + mp.x, p.y + mp.y) + dz, zb);
  return top - mountDims(s).SOCK_D < 0.8;
}

// One piece as a single solid in its lean frame (as it lies on the plate).
export function pieceSolid(W, s, p) {
  const k = scope();
  try {
    const parts = pieceParts(s, p).map((m) => k(toManifold(W, m)));
    let man = parts.length > 1 ? k(W.Manifold.union(parts)) : parts[0];
    // features are built in the panel frame, then turned into the lean frame
    const toLean = (m) => k(m.rotate([0, 0, (-p.theta * 180) / Math.PI]));
    const cuts = [];
    const mp = mountPoint(s, p);
    if (mp.socket) {
      const d = mountDims(s);
      const at = (m, dz = 0, dy = 0) => k(m.translate([mp.x, mp.y + dy, dz]));
      // thin piece: add a small solid boss so the socket cannot break through the front
      if (!p.noBoss && socketTooShallow(s, p)) { // p.noBoss: the user switched the boss off
        man = k(man.add(toLean(at(k(W.Manifold.cylinder(d.SOCK_D + 0.9, d.GROOVE_R + 1.2, d.GROOVE_R + 0.6, 40))))));
      }
      cuts.push(at(k(W.Manifold.cylinder(d.SOCK_D + 0.05, d.SOCK_R, d.SOCK_R, 40)), -0.05));
      cuts.push(at(k(W.Manifold.cylinder(d.G1 - d.G0, d.GROOVE_R, d.GROOVE_R, 40)), d.G0));
      const cone = d.GROOVE_R - d.SOCK_R;
      cuts.push(at(k(W.Manifold.cylinder(cone + 0.001, d.SOCK_R, d.GROOVE_R, 40)), d.G0 - cone));
      // the socket mouth: a small lead-in that guides the pin in
      const ch = d.MOUTH;
      cuts.push(at(k(W.Manifold.cylinder(ch, d.SOCK_R + ch, d.SOCK_R, 40)), -0.001));
      if (mp.key) cuts.push(at(k(W.Manifold.cylinder(d.KEYHOLE_D + 0.05, d.KEYHOLE_R, d.KEYHOLE_R, 24)), -0.05, d.keyY));
    }
    if (s.backNumbers) {
      const pl = numberPlacement(s, p);
      if (pl) {
        const cs = k(textSection(W, String(p.n), pl.h, true));
        cuts.push(k(cs.extrude(s.numberDepth + 0.05).translate([pl.x, pl.y, -0.05])));
      }
    }
    if (cuts.length) man = k(man.subtract(toLean(k(W.Manifold.union(cuts)))));
    return fromManifold(man);
  } finally {
    k.free();
  }
}
