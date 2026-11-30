// Piece meshes (indexed triangles), shared by the preview and the 3MF export.
import { bladeFootprint, ringPoint, apexPoint, pieceBase, crownPoint, tipLevel } from './layout.js';
import { baseOutline, baseThickness, triangulate, ccw, bladeIsBase } from './shapes.js';

// Adds a closed extrusion of `poly` (CCW, local mm) from z0 to z1.
function addPrism(verts, tris, poly, z0, z1) {
  const n = poly.length, o = verts.length;
  for (const [x, y] of poly) verts.push([x, y, z0]);
  for (const [x, y] of poly) verts.push([x, y, z1]);
  for (const [a, b, c] of triangulate(poly)) {
    tris.push([o + a, o + c, o + b]);           // bottom, facing down
    tris.push([o + n + a, o + n + b, o + n + c]); // top, facing up
  }
  for (let k = 0; k < n; k++) {
    const a = k, b = (k + 1) % n;
    tris.push([o + a, o + b, o + n + b]);
    tris.push([o + a, o + n + b, o + n + a]);
  }
}

// Mesh of one piece centred on the origin. `rot` is the extra rotation around z
// applied to the whole piece (the preview uses the lean angle, plates use 0).
// The blade is built in its lean frame (+x = lean) and the base plate in the panel frame.
// The separate closed parts of a piece (base plate, blade) in the lean frame (+x = lean),
// centred on the origin, unrotated. The base plate outline is turned into the lean frame.
export function pieceParts(s, p) {
  const parts = [];
  const zb = baseThickness(s);

  const base = pieceBase(s, p);
  // a full-size snapped blade already forms the base
  if (base && zb > 0 && !bladeIsBase(s)) {
    const verts = [], tris = [];
    const c = Math.cos(-p.theta), sn = Math.sin(-p.theta);
    const local = ccw(base.map(([x, y]) => [x * c - y * sn, x * sn + y * c]));
    addPrism(verts, tris, local, 0, zb);
    parts.push({ verts, tris });
  }

  // blade: footprint prism from 0 to zb, then a loft to the (cut) tip
  const verts = [], tris = [];
  const foot = bladeFootprint(s, p);
  const n = foot.length;
  const ct = s.tipCut;
  for (const [x, y] of foot) verts.push([x, y, 0]);
  let ring = 0;
  if (zb > 0) {
    for (const [x, y] of foot) verts.push([x, y, zb]);
    for (let k = 0; k < n; k++) {
      const a = k, b = (k + 1) % n;
      tris.push([a, b, n + b]);
      tris.push([a, n + b, n + a]);
    }
    ring = n;
  }
  for (const [a, b, c] of triangulate(foot)) tris.push([a, c, b]); // bottom
  // loft in rings; a twisted blade gets one ring per ~10 degrees of twist
  const twist = p.twist || 0;
  const twistRings = twist ? Math.max(4, Math.ceil(Math.abs(twist) / (Math.PI / 18))) : 1;
  // (and curved sides or a bent blade need rings too)
  const curved = (s.concavity || 0) !== 0 || (s.bendy && p.L > 0);
  const rings = Math.max(twistRings, curved ? 14 : 1);
  const tipRings = Math.max(rings, s.tipRound > 0 ? 18 : 1); // a rounded tip needs rings to show its curve
  const sharp = ct <= 0.001;
  const cr = p.crown;
  if (cr) {
    crownLoft(s, p, foot, verts, tris, ring, rings, tipRings, sharp);
    parts.push({ verts, tris });
    return parts;
  }
  const last = sharp ? tipRings - 1 : tipRings; // a sharp blade ends in an apex instead of a ring
  let prev = ring;
  for (let r = 1; r <= last; r++) {
    const tl = tipLevel(s, r / tipRings); // closer together near a rounded tip
    const o = verts.length;
    for (let k = 0; k < n; k++) verts.push(ringPoint(s, { ...p, foot }, tl, k)); // with the tip snap blended in
    for (let k = 0; k < n; k++) {
      const a = k, b = (k + 1) % n;
      tris.push([prev + a, prev + b, o + b]);
      tris.push([prev + a, o + b, o + a]);
    }
    prev = o;
  }
  if (sharp) {
    const apex = verts.length;
    verts.push([...apexPoint(p, s), zb + p.h]);
    for (let k = 0; k < n; k++) tris.push([prev + k, prev + ((k + 1) % n), apex]);
  } else if (p.snap) {
    // a snapped top is no longer flat: fan it from its middle, so it folds evenly
    const mid = verts.length;
    const top = verts.slice(prev, prev + n);
    verts.push([0, 1, 2].map((i) => top.reduce((a, v) => a + v[i], 0) / n));
    for (let k = 0; k < n; k++) tris.push([prev + k, prev + ((k + 1) % n), mid]);
  } else {
    for (const [a, b, c] of triangulate(foot)) tris.push([prev + a, prev + b, prev + c]); // flat top
  }
  parts.push({ verts, tris });
  return parts;
}

// A crowned blade: the loft up to the notch bottom (t0), then every wedge of
// that section lofted on to its own point (or flat top), sharing the ring at t0
// and the centre point there with its neighbours. `prev` is the ring the loft
// starts from.
function crownLoft(s, p, foot, verts, tris, prev, rings, tipRings, sharp) {
  const cr = p.crown, t0 = cr.t0, n = foot.length;
  const side = (A, B) => {
    for (let k = 0; k < A.length; k++) {
      const a = k, b = (k + 1) % A.length;
      tris.push([A[a], A[b], B[b]]);
      tris.push([A[a], B[b], B[a]]);
    }
  };
  const ringAt = (k0) => foot.map((_, k) => k0 + k);
  const Rb = t0 > 1e-6 ? Math.max(1, Math.ceil(rings * t0)) : 0;
  for (let r = 1; r <= Rb; r++) {
    const o = verts.length;
    for (let k = 0; k < n; k++) verts.push(crownPoint(s, p, (t0 * r) / Rb, ...foot[k]));
    side(ringAt(prev), ringAt(o));
    prev = o;
  }
  const [cx, cy] = p.lc || [0, 0];
  const centre = verts.length;
  verts.push(crownPoint(s, p, t0, cx, cy));
  const Rw = s.tipRound > 0 ? tipRings : Math.max(1, Math.ceil(rings * (1 - t0)));
  cr.wedges.forEach((idx, j) => {
    const pts = idx.map((k) => (k < 0 ? [cx, cy] : foot[k]));
    let base = idx.map((k) => (k < 0 ? centre : prev + k));
    const last = sharp ? Rw - 1 : Rw;
    for (let r = 1; r <= last; r++) {
      const t = t0 + (1 - t0) * tipLevel(s, r / Rw), o = verts.length;
      for (const [x, y] of pts) verts.push(crownPoint(s, p, t, x, y, j));
      const next = pts.map((_, k) => o + k);
      side(base, next);
      base = next;
    }
    if (sharp) {
      const apex = verts.length;
      verts.push(crownPoint(s, p, 1, cx + cr.c[j][0], cy + cr.c[j][1], j));
      for (let k = 0; k < base.length; k++) tris.push([base[k], base[(k + 1) % base.length], apex]);
    } else {
      for (const [a, b, c] of triangulate(pts)) tris.push([base[a], base[b], base[c]]); // flat top
    }
  });
}

export function rotateMesh(m, rot) {
  if (!rot) return m;
  const cr = Math.cos(rot), sr = Math.sin(rot);
  for (const v of m.verts) { const x = v[0], y = v[1]; v[0] = x * cr - y * sr; v[1] = x * sr + y * cr; }
  return m;
}

// All parts of one piece as one mesh (overlapping shells). `rot` is the rotation
// around z applied to the whole piece: the preview uses the lean angle, plates use 0.
export function pieceMesh(s, p, rot = p.theta) {
  const verts = [], tris = [];
  for (const part of pieceParts(s, p)) {
    const o = verts.length;
    verts.push(...part.verts);
    for (const [a, b, c] of part.tris) tris.push([a + o, b + o, c + o]);
  }
  return rotateMesh({ verts, tris }, rot);
}

export function meshVolume({ verts, tris }) {
  let v = 0;
  for (const [a, b, c] of tris) {
    const A = verts[a], B = verts[b], C = verts[c];
    v += (A[0] * (B[1] * C[2] - B[2] * C[1]) - A[1] * (B[0] * C[2] - B[2] * C[0]) + A[2] * (B[0] * C[1] - B[1] * C[0])) / 6;
  }
  return v; // mm^3
}
