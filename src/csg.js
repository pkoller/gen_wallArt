// Solid modelling with manifold-3d (WASM): one clean solid per piece with the
// number recessed into its back and the click socket cut in.
import { pieceParts } from './geometry.js';
import { baseThickness, pointInPolygon, edgeDistance } from './shapes.js';
import { bladeTopLevel, profile, pieceBase, ringPoint } from './layout.js';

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
  // 7.5 mm across: the 6 mm pin still broke.
  // 5 mm tall with a 0.25 barb: at 4 mm and 0.45 PETG held, but PLA fingers broke
  // off. The strain at a finger's root goes with barb / length squared; on a 3 mm
  // tile it was about 8 %, more than PLA takes, and is now about 2.4 %. At 5 mm a
  // 0.30 barb could not be pulled off again; 0.15 held firmly when new, but the
  // barb wears with every click and it was too loose after a few
  // (tests 10 and 12: 0.15 to 0.40 printed).
  // Fit 0.05 clicked best in test prints.
  // The downforce: the barb's tip has room in the groove (TIP_GAP), so it never
  // pushes sideways on the groove wall. Only the barb's lower 45 degree flank
  // touches: the cone under the groove is a little steeper than the flank, so the
  // two overlap in a triangle, nothing at the bottom and PULL at the tip. The
  // fingers spring out against that cone and pull the piece down onto the tile.
  // (Earlier the groove was narrower than the barb: the tip pushed on the wall,
  // mostly sideways, and held the blade down too weakly, tests 6 to 8.)
  // PULL 0.2 clicked best in test 9 (0.1 / 0.2 / 0.3 printed).
  // s.pinBarb / s.pinPull: test prints only.
  const PIN_R = 3.75, PIN_H = 5.0, BARB = s.pinBarb ?? 0.25, PULL = s.pinPull ?? 0.2, TIP_GAP = 0.1;
  const barbZ = PIN_H - 1.1;                     // widest point of the barb above the tile
  const sockR = PIN_R + c * 0.5, grooveR = PIN_R + BARB + TIP_GAP + c * 0.5;
  // the cone: from the barb's flank where it meets the bore (no overlap) up through
  // a point PULL above the barb's tip, on out to the groove wall
  const coneZ0 = barbZ - (PIN_R + BARB - sockR);
  const slope = (barbZ + PULL - coneZ0) / (PIN_R + BARB - sockR);
  const g0 = coneZ0 + slope * (grooveR - sockR);
  const d = {
    PIN_R, PIN_H, BARB, barbZ,
    SLOT: 1.0,                                 // two crossing slots: four fingers
    PIN_IN: 2.15,                              // the sleeve's inner radius (fingers 1.6 mm thick)
    ROOT: 0.5,                                 // solid ring under the fingers, above the moat floor
    FILLET: 1.0,                               // round fillet around the pin root, on the moat floor
    FILLET_IN: 0.6,                            // round fillet in the bottom of the sleeve's bore
    MOAT_R: PIN_R + 1.0 + 0.5,                 // the moat around the pin, into the tile (room for the fillet)
    MOUTH: 0.4,                                // lead-in chamfer at the socket mouth
    SOCK_R: sockR,                             // socket bore (half the fit clearance: a full one let pieces wobble)
    SOCK_D: PIN_H + 0.6,                       // socket depth into the piece (its ceiling prints as a bridge and sags: room for that)
    GROOVE_R: grooveR,                         // the groove the barb snaps into (wider than the barb: its tip stays free)
    PULL, TIP_GAP,
    // the groove: the pulling cone from CONE_Z0 (at the bore) up to G0 (at the
    // groove wall), straight up to G1, then a 45 degree top back to the bore
    CONE_Z0: coneZ0, G0: g0, G1: g0 + 0.35,
    KEY_R: 1.3,
    KEYHOLE_R: 1.3 + c,
  };
  // The key pin makes each piece fit one way only (anywhere round the pins, see
  // mountPoint). Its hole stays
  // inside the base plate (the blade may not cover that spot), so it needs a base.
  d.KEYHOLE_D = Math.min(2.4, baseThickness(s) - 0.6);
  d.hasKey = d.KEYHOLE_D >= 0.9;
  d.KEY_H = d.KEYHOLE_D - 0.4;
  d.keyY = Math.max(d.GROOVE_R + d.KEYHOLE_R + 1, d.MOAT_R + d.KEY_R + 0.6, s.cell * 0.25); // clear of the moat
  d.pinGap = s.cell * 0.4; // centre to centre of two pins (twoPins): 20 mm at 50 mm, 40 mm at 100 mm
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

// Does the click socket stay inside the blade? The socket's real outline (bore,
// pulling cone, groove, 45 degree top, ceiling) is checked ring by ring against
// the blade's cross-section at that height, with WALL mm of blade kept round it
// and over its ceiling. Below the base's top it is in the base (mountPoint keeps
// it clear of the base's edge). Less than WALL: the socket shows through.
const WALL = 0.4; // one perimeter of a 0.4 mm nozzle
function socketRings(d) {
  const rings = [];
  for (let z = 0; z < d.CONE_Z0; z += 0.3) rings.push([z, d.SOCK_R]);
  for (let i = 0; i <= 3; i++) rings.push([d.CONE_Z0 + (d.G0 - d.CONE_Z0) * i / 3, d.SOCK_R + (d.GROOVE_R - d.SOCK_R) * i / 3]);
  rings.push([(d.G0 + d.G1) / 2, d.GROOVE_R], [d.G1, d.GROOVE_R]);
  const cone = d.GROOVE_R - d.SOCK_R;
  for (let i = 1; i <= 3; i++) rings.push([d.G1 + cone * i / 3, d.GROOVE_R - cone * i / 3]);
  for (let z = d.G1 + cone + 0.3; z < d.SOCK_D; z += 0.3) rings.push([z, d.SOCK_R]);
  rings.push([d.SOCK_D, d.SOCK_R]);
  return rings;
}
// The blade's cross-section at height z (panel frame, relative to the piece
// centre), or null above its top. A snapped (lowered) tip corner counts as
// pulling the whole section down by as much as it reaches at that level.
const sectionCache = new WeakMap();
function bladeSection(s, p, z) {
  let c = sectionCache.get(p);
  if (!c || c.s !== s) { c = { s, at: new Map() }; sectionCache.set(p, c); }
  const key = z.toFixed(3);
  if (c.at.has(key)) return c.at.get(key);
  const zb = baseThickness(s);
  const dz = p.snap ? Math.min(0, ...p.snap.map((d) => (d ? d[2] : 0))) : 0;
  const f = (t) => zb + profile(s, t) * p.h + dz * t;
  let poly = null;
  if (f(1) >= z) {
    let lo = 0, hi = 1;
    for (let i = 0; i < 30; i++) { const m = (lo + hi) / 2; if (f(m) < z) lo = m; else hi = m; }
    const cs = Math.cos(p.theta), sn = Math.sin(p.theta);
    // above a crown's notches the middle is open: no section to hold a socket
    if (p.crown && hi > p.crown.t0) poly = null;
    else poly = p.foot.map((_, k) => { const [x, y] = ringPoint(s, p, hi, k); return [x * cs - y * sn, x * sn + y * cs]; });
  }
  c.at.set(key, poly);
  return poly;
}
function socketInBlade(s, p, px, py) {
  if (!p.foot || !(p.h > 0)) return true;
  const d = mountDims(s), zb = baseThickness(s);
  const holds = (z, r) => { const poly = bladeSection(s, p, z); return !!poly && pointInPolygon(px, py, poly) && edgeDistance(px, py, poly) >= r; };
  for (const [z, r] of socketRings(d)) if (z > zb && !holds(z, r + WALL)) return false;
  return holds(Math.max(zb, d.SOCK_D) + WALL, d.SOCK_R); // the ceiling
}

// Pieces of 50 mm and more hang on two click pins (one above the other: that
// holds the heavy piece against tipping away from the wall best).
export const twoPins = (s, p = null) => (p?.size || s.cell) >= 50;

// Where the click sockets sit on a piece (panel frame, relative to its centre).
// x, y: the middle (the piece centre, or the middle of what is left of a piece
// trimmed by the edge cut). pins: [[x, y], ...] the click pins, two one above the
// other on pieces of 50 mm and more (one when two do not fit). keyAt: [x, y] of
// the key pin, or null. socket/key are false when they do not fit; such a piece
// is glued instead. p.pinShift moves it all sideways (the keyhole pushes click
// pins out of its way).
export function mountPoint(s, p, shift = p.pinShift) {
  const back = backOutline(s, p);
  const [ax, ay] = p.anchor || [0, 0];
  const x = ax + (shift ? shift[0] : 0), y = ay + (shift ? shift[1] : 0);
  const d = { ...mountDims(s) };
  if (p.size) { // a piece with its own size (Voronoi): pin gap and key pin distance follow it
    d.keyY = Math.max(d.GROOVE_R + d.KEYHOLE_R + 1, d.MOAT_R + d.KEY_R + 0.6, p.size * 0.25);
    d.pinGap = p.size * 0.4;
  }
  const fits = (px, py, r) => pointInPolygon(px, py, back) && edgeDistance(px, py, back) >= r;
  const pinOnBase = ([px, py]) => fits(px, py, d.GROOVE_R + 1.2);
  const pinFits = (pin) => pinOnBase(pin) && socketInBlade(s, p, pin[0], pin[1]);
  const keyFits = ([px, py]) => d.hasKey && fits(px, py, d.KEYHOLE_R + 0.8);
  // The key pin can sit anywhere around the pins: any spot off the middle stops a
  // piece going on turned round. First choice straight up (one pin) or beside
  // the middle (two pins), then round the circle in 15 degree steps, then closer
  // in, down to just clear of the moat.
  const keyMin = Math.max(d.GROOVE_R + d.KEYHOLE_R + 1, d.MOAT_R + d.KEY_R + 0.6);
  const findKey = (pins, a0) => {
    if (!d.hasKey) return null;
    const clearOfPins = ([kx, ky]) => pins.every(([px, py]) => Math.hypot(kx - px, ky - py) >= keyMin - 1e-6);
    const radii = [d.keyY];
    for (let r = d.keyY - 1; r > keyMin; r -= 1) radii.push(r);
    if (keyMin < d.keyY) radii.push(keyMin);
    const centres = pins.length > 1 ? [[x, y], ...pins] : pins;
    for (const r of radii) {
      for (let i = 0; i < 24; i++) {
        const a = a0 + (i % 2 ? 1 : -1) * Math.ceil(i / 2) * (Math.PI / 12); // 0, +15, -15, +30, ...
        for (const [cx, cy] of centres) {
          const at = [cx + r * Math.cos(a), cy + r * Math.sin(a)];
          if (clearOfPins(at) && keyFits(at)) return at;
        }
      }
    }
    return null;
  };
  if (s.clickMount && twoPins(s, p)) {
    // closer together when the full gap would put a socket out of the blade's side
    // (never so close that the two moats in the tile meet)
    const minGap = 2 * d.MOAT_R + 1;
    for (let gap = d.pinGap; gap >= minGap - 1e-6; gap -= 1) {
      const pins = [[x, y + gap / 2], [x, y - gap / 2]];
      if (pins.every(pinFits)) { const keyAt = findKey(pins, 0); return { x, y, pins, socket: true, key: !!keyAt, keyAt }; }
    }
  }
  // one pin; on the base but not inside the blade it still goes in (socketTooShallow warns)
  const socket = !!s.clickMount && pinOnBase([x, y]);
  const keyAt = socket ? findKey([[x, y]], Math.PI / 2) : null;
  return { x, y, pins: socket ? [[x, y]] : [], socket, key: !!keyAt, keyAt };
}

// Click pins and key pin of a piece in panel mm: [[x, y, r], ...] with the pins'
// moat radius and the key pin's radius (for keeping things out of their way).
export function mountObstacles(s, p, mp = mountPoint(s, p)) {
  const d = mountDims(s);
  const out = mp.pins.map(([x, y]) => [p.x + x, p.y + y, d.MOAT_R]);
  if (mp.keyAt) out.push([p.x + mp.keyAt[0], p.y + mp.keyAt[1], d.KEY_R]);
  return out;
}

// Any free spot on the back for a number of n digits: clear of the edge (1 mm),
// the sockets and the key hole. Largest number first, then nearest to (cx, cy).
function freeNumberSpot(s, p, mp, n, cx, cy) {
  const d = mountDims(s);
  const back = backOutline(s, p);
  // as deep as the number goes the socket is only its bore and lead-in (the
  // groove starts deeper): 0.8 mm of wall to that is enough
  const pinR = d.SOCK_R + d.MOUTH + 0.8;
  const rd = (x, y, w, h, px, py) => Math.hypot(Math.max(0, Math.abs(px - x) - w / 2), Math.max(0, Math.abs(py - y) - h / 2));
  const clear = (x, y, w, h) => {
    const corners = [[x - w / 2, y - h / 2], [x + w / 2, y - h / 2], [x + w / 2, y + h / 2], [x - w / 2, y + h / 2]];
    if (!corners.every(([a, b]) => pointInPolygon(a, b, back) && edgeDistance(a, b, back) >= 0.8)) return false;
    return mp.pins.every(([px, py]) => rd(x, y, w, h, px, py) >= pinR) && (!mp.keyAt || rd(x, y, w, h, ...mp.keyAt) >= d.KEYHOLE_R + 0.8);
  };
  const xs = back.map((q) => q[0]), ys = back.map((q) => q[1]);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  for (let h = 8; h >= 2.5; h -= 0.25) {
    const w = textWidth(n, h);
    let best = null;
    for (let x = x0 + w / 2; x <= x1 - w / 2; x += 0.5) {
      for (let y = y0 + h / 2; y <= y1 - h / 2; y += 0.5) {
        const dist = Math.hypot(x - cx, y - cy);
        if ((!best || dist < best.dist) && clear(x, y, w, h)) best = { h, x, y, dist };
      }
    }
    if (best) return { h, x: best.x, y: best.y };
  }
  return null;
}

// Where the number goes on the back: { h, x, y } in the panel frame, or null if it does not fit.
export function numberPlacement(s, p) {
  const n = String(p.n).length;
  const mp = mountPoint(s, p);
  if (mp.pins.length > 1) {
    // two pins: between them, on the side away from the key pin; else below the lower one
    const d = mountDims(s);
    const back = backOutline(s, p);
    const clear = (x, y, w, h) => {
      const corners = [[x - w / 2, y - h / 2], [x + w / 2, y - h / 2], [x + w / 2, y + h / 2], [x - w / 2, y + h / 2]];
      if (!corners.every(([a, b]) => pointInPolygon(a, b, back) && edgeDistance(a, b, back) >= 1)) return false;
      const rd = (px, py) => Math.hypot(Math.max(0, Math.abs(px - x) - w / 2), Math.max(0, Math.abs(py - y) - h / 2));
      return mp.pins.every(([px, py]) => rd(px, py) >= d.GROOVE_R + 1) && (!mp.keyAt || rd(...mp.keyAt) >= d.KEYHOLE_R + 1);
    };
    const low = mp.pins[mp.pins.length - 1];
    for (let h = 8; h >= 2.5; h -= 0.25) {
      const w = textWidth(n, h);
      for (const [x, y] of [[mp.x - w / 2 - 1, mp.y], [mp.x, mp.y], [low[0], low[1] - d.GROOVE_R - 1 - h / 2]]) {
        if (clear(x, y, w, h)) return { h, x, y };
      }
    }
    // none of those spots: anywhere free on the back
    return freeNumberSpot(s, p, mp, n, mp.x, mp.y);
  }
  const d = mountDims(s);
  const backP = backOutline(s, p);
  const back = backP.map(([x, y]) => [x - mp.x, y - mp.y]);
  const Rc = inradius(back) - 1;
  const avoid = mp.socket ? d.GROOVE_R + 1 : 0;
  // the key pin can sit anywhere round the pin: keep the number clear of its hole
  const keyClear = (x, y, w, h) => !mp.keyAt
    || Math.hypot(Math.max(0, Math.abs(mp.keyAt[0] - x) - w / 2), Math.max(0, Math.abs(mp.keyAt[1] - y) - h / 2)) >= d.KEYHOLE_R + 1;
  const clear = (x, y, w, h) => {
    const corners = [[x - w / 2, y - h / 2], [x + w / 2, y - h / 2], [x + w / 2, y + h / 2], [x - w / 2, y + h / 2]];
    if (!corners.every(([a, b]) => pointInPolygon(a, b, backP) && edgeDistance(a, b, backP) >= 1)) return false;
    const rd = Math.hypot(Math.max(0, Math.abs(mp.x - x) - w / 2), Math.max(0, Math.abs(mp.y - y) - h / 2));
    return rd >= avoid && keyClear(x, y, w, h);
  };
  for (let h = 8; h >= 2.5; h -= 0.25) {
    const w = textWidth(n, h);
    if (mp.socket) {
      const below = [mp.x, mp.y - (avoid + h / 2)];
      if ((w / 2) ** 2 + (avoid + h) ** 2 <= Rc * Rc && keyClear(...below, w, h)) return { h, x: below[0], y: below[1] };
      // the key pin is below: above, left or right of the pin instead
      for (const [x, y] of [[mp.x, mp.y + avoid + h / 2], [mp.x - avoid - w / 2, mp.y], [mp.x + avoid + w / 2, mp.y]]) {
        if (clear(x, y, w, h)) return { h, x, y };
      }
    } else if ((w / 2) ** 2 + (h / 2) ** 2 <= Rc * Rc) return { h, x: mp.x, y: mp.y };
  }
  // none of those spots: anywhere free on the back
  return freeNumberSpot(s, p, mp, n, mp.x, mp.y);
}

// How much material is over a socket at (x, y) (panel frame, relative to the piece centre)
export function socketCover(s, p, x, y) {
  const zb = baseThickness(s);
  // a snapped tip may sit lower at a corner: count with the lowest, but only as
  // far as it reaches down to this level (the snap fades in from 0 at the base
  // to full at the tip; counting it in full made tall blades look too thin)
  const t = bladeTopLevel(s, p, p.x + x, p.y + y);
  if (t < 0) return zb;
  const dz = p.snap ? Math.min(0, ...p.snap.map((d) => (d ? d[2] : 0))) : 0;
  return Math.max(zb + profile(s, t) * p.h + dz * t, zb);
}
const pinTooShallow = (s, p, [x, y]) => !socketInBlade(s, p, x, y);

// Is the piece solid enough above its sockets for the click sockets?
export function socketTooShallow(s, p, shift = p.pinShift) {
  const mp = mountPoint(s, p, shift);
  return mp.socket && mp.pins.some((pin) => pinTooShallow(s, p, pin));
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
      for (const pin of mp.pins) {
        const at = (m, dz = 0) => k(m.translate([pin[0], pin[1], dz]));
        cuts.push(at(k(W.Manifold.cylinder(d.SOCK_D + 0.05, d.SOCK_R, d.SOCK_R, 40)), -0.05));
        cuts.push(at(k(W.Manifold.cylinder(d.G1 - d.G0, d.GROOVE_R, d.GROOVE_R, 40)), d.G0));
        const cone = d.GROOVE_R - d.SOCK_R;
        // the groove's top: a 45 degree cone instead of a flat ring, so it prints without sagging
        cuts.push(at(k(W.Manifold.cylinder(cone + 0.001, d.GROOVE_R, d.SOCK_R, 40)), d.G1 - 0.001));
        // the pulling cone under the groove (a little steeper than the barb's flank)
        cuts.push(at(k(W.Manifold.cylinder(d.G0 - d.CONE_Z0 + 0.001, d.SOCK_R, d.GROOVE_R, 40)), d.CONE_Z0));
        // the socket mouth: a small lead-in that guides the pin in
        const ch = d.MOUTH;
        cuts.push(at(k(W.Manifold.cylinder(ch, d.SOCK_R + ch, d.SOCK_R, 40)), -0.001));
      }
      if (mp.keyAt) cuts.push(k(k(W.Manifold.cylinder(d.KEYHOLE_D + 0.05, d.KEYHOLE_R, d.KEYHOLE_R, 24)).translate([mp.keyAt[0], mp.keyAt[1], -0.05])));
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

// The click pin: a hollow sleeve with a barb, split into four springy fingers. It
// stands in a moat md deep, so the fingers start deep down and are long enough to
// bend without breaking. z = 0 is the face it stands on. h: its height above it.
export function clickPin(W, k, d, md, h = d.PIN_H) {
  const { PIN_R: r, BARB: b, PIN_IN: ri, FILLET: rf0, FILLET_IN: rfi, ROOT } = d, zb = h - (d.PIN_H - d.barbZ);
  // quarter circle from (x0, y0) to (x1, y1) around (cx, cy)
  const arc = (cx, cy, rad, a0, a1, n = 8) => Array.from({ length: n + 1 }, (_, i) => {
    const a = a0 + ((a1 - a0) * i) / n;
    return [cx + rad * Math.cos(a), cy + rad * Math.sin(a)];
  });
  const z0 = -md; // the moat floor, below the tile's top face
  const rf = Math.min(rf0, md); // a shallow moat: a smaller fillet (it stays below the tile's face)
  // outside: from the moat floor at r + rf up to the sleeve at z0 + rf (concave)
  const profile = k(new W.CrossSection([[[0, z0 - 0.3], [r + rf, z0 - 0.3], [r + rf, z0], ...arc(r + rf, z0 + rf, rf, -Math.PI / 2, -Math.PI).slice(1, -1), [r, z0 + rf], [r, zb - b], [r + b, zb], [r - 0.3, h], [0, h]]]));
  let pin = k(profile.revolve(64));
  const fz = z0 + ROOT; // the fingers start here (solid ring below)
  // the bore, with its bottom edge rounded: a fillet in the inside corner
  const bore = k(new W.CrossSection([[[0, fz], ...arc(ri - rfi, fz + rfi, rfi, -Math.PI / 2, 0), [ri, h + 1], [0, h + 1]]]));
  pin = k(pin.subtract(k(bore.revolve(48))));
  // two crossing slots with round ends: a square corner is where a pin cracks
  const sr = d.SLOT / 2, L = 2 * (r + 2);
  const slot = k(k(W.Manifold.cube([d.SLOT, L, h - fz + 1], true).translate([0, 0, fz + sr + (h - fz + 1) / 2]))
    .add(k(W.Manifold.cylinder(L, sr, sr, 24, true).rotate([90, 0, 0]).translate([0, 0, fz + sr]))));
  pin = k(k(pin.subtract(slot)).subtract(k(slot.rotate([0, 0, 90]))));
  return pin;
}
