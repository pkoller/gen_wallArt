// Base outline and polygon helpers. The base plate is always the piece's grid
// cell (scaled by baseSize) and every blade starts on that outline.

export function signedArea(pts) {
  let a = 0;
  for (let i = 0; i < pts.length; i++) {
    const [x1, y1] = pts[i], [x2, y2] = pts[(i + 1) % pts.length];
    a += x1 * y2 - x2 * y1;
  }
  return a / 2;
}

export function ccw(pts) {
  return signedArea(pts) < 0 ? pts.slice().reverse() : pts;
}

// Base plate outline in mm, local frame of the panel: the piece's cell
// (piece-size polygon around the piece centre, CCW) scaled by baseSize.
export function baseOutline(s, theta, cell) {
  const k = s.baseSize;
  return cell.map(([x, y]) => [x * k, y * k]);
}


// Does the blade's own bottom prism replace the base plate exactly?
export function bladeIsBase(s) {
  return s.bladeSize >= 0.999;
}

export function baseThickness(s) {
  return s.base;
}

export function pointInPolygon(x, y, pts) {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i], [xj, yj] = pts[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

// Ear clipping for a simple CCW polygon -> triangles as index triples
export function triangulate(pts) {
  const idx = pts.map((_, i) => i);
  const tris = [];
  const cross = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  const inTri = (p, a, b, c) => cross(a, b, p) >= 0 && cross(b, c, p) >= 0 && cross(c, a, p) >= 0;
  let guard = 0;
  while (idx.length > 3 && guard++ < 10000) {
    let clipped = false;
    for (let i = 0; i < idx.length; i++) {
      const ia = idx[(i + idx.length - 1) % idx.length], ib = idx[i], ic = idx[(i + 1) % idx.length];
      const a = pts[ia], b = pts[ib], c = pts[ic];
      if (cross(a, b, c) <= 1e-12) continue;
      let ok = true;
      for (const j of idx) {
        if (j === ia || j === ib || j === ic) continue;
        if (inTri(pts[j], a, b, c)) { ok = false; break; }
      }
      if (!ok) continue;
      tris.push([ia, ib, ic]);
      idx.splice(i, 1);
      clipped = true;
      break;
    }
    if (!clipped) { // degenerate input: fall back to a fan
      for (let i = 1; i < idx.length - 1; i++) tris.push([idx[0], idx[i], idx[i + 1]]);
      return tris;
    }
  }
  if (idx.length === 3) tris.push([idx[0], idx[1], idx[2]]);
  return tris;
}

// ---------- polygon helpers for the edge cut ----------

export function polygonArea(pts) {
  return Math.abs(signedArea(pts));
}

export function polygonCentroid(pts) {
  let a = 0, cx = 0, cy = 0;
  for (let i = 0; i < pts.length; i++) {
    const [x1, y1] = pts[i], [x2, y2] = pts[(i + 1) % pts.length];
    const cr = x1 * y2 - x2 * y1;
    a += cr; cx += (x1 + x2) * cr; cy += (y1 + y2) * cr;
  }
  if (Math.abs(a) < 1e-9) return [0, 0];
  return [cx / (3 * a), cy / (3 * a)];
}

// Shrink a convex polygon by d (mm): every edge moves inward, corners re-meet.
export function insetConvex(pts, d) {
  const P = ccw(pts);
  const n = P.length;
  const lines = [];
  for (let i = 0; i < n; i++) {
    const [x1, y1] = P[i], [x2, y2] = P[(i + 1) % n];
    const len = Math.hypot(x2 - x1, y2 - y1) || 1;
    const nx = -(y2 - y1) / len, ny = (x2 - x1) / len; // inward (left) normal
    lines.push([x1 + nx * d, y1 + ny * d, x2 - x1, y2 - y1]);
  }
  const out = [];
  for (let i = 0; i < n; i++) {
    const [ax, ay, adx, ady] = lines[(i + n - 1) % n];
    const [bx, by, bdx, bdy] = lines[i];
    const den = adx * bdy - ady * bdx;
    if (Math.abs(den) < 1e-12) { out.push([bx, by]); continue; }
    const t = ((bx - ax) * bdy - (by - ay) * bdx) / den;
    out.push([ax + adx * t, ay + ady * t]);
  }
  return out;
}

// Sutherland-Hodgman: clip any simple polygon by a convex polygon. Both CCW.
export function clipConvex(subject, clip) {
  let out = ccw(subject);
  const C = ccw(clip);
  for (let i = 0; i < C.length && out.length; i++) {
    const [ax, ay] = C[i], [bx, by] = C[(i + 1) % C.length];
    const side = ([x, y]) => (bx - ax) * (y - ay) - (by - ay) * (x - ax); // >= 0 inside
    const input = out;
    out = [];
    for (let k = 0; k < input.length; k++) {
      const P = input[k], Q = input[(k + 1) % input.length];
      const sp = side(P), sq = side(Q);
      if (sp >= 0) out.push(P);
      if ((sp >= 0) !== (sq >= 0)) {
        const t = sp / (sp - sq);
        out.push([P[0] + (Q[0] - P[0]) * t, P[1] + (Q[1] - P[1]) * t]);
      }
    }
  }
  // drop near-duplicate points
  const clean = [];
  for (const p of out) {
    const q = clean[clean.length - 1];
    if (!q || Math.hypot(p[0] - q[0], p[1] - q[1]) > 1e-4) clean.push(p);
  }
  if (clean.length > 2 && Math.hypot(clean[0][0] - clean[clean.length - 1][0], clean[0][1] - clean[clean.length - 1][1]) < 1e-4) clean.pop();
  return clean;
}

// Distance from (x, y) to the nearest edge of a polygon
export function edgeDistance(x, y, pts) {
  let best = Infinity;
  for (let i = 0; i < pts.length; i++) {
    const [ax, ay] = pts[i], [bx, by] = pts[(i + 1) % pts.length];
    const dx = bx - ax, dy = by - ay;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)));
    best = Math.min(best, Math.hypot(ax + t * dx - x, ay + t * dy - y));
  }
  return best;
}
