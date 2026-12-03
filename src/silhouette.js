// Panel shape from a picture: its silhouette. A picture with a transparent
// background uses its alpha channel; otherwise the background is the colour
// around the picture's edge, filled in from the edge (so white spots enclosed by
// the motif stay part of it). The motif is cut to its bounding box: the panel
// has the silhouette's proportions.
//
// Panel mm (x right, y up, centre 0) map onto the silhouette's pixels by the
// panel's width and height.

let current = null;
export function setSilhouette(sil) { current = sil; }
export function getSilhouette() { return current; }

let nextId = 1;
const MAX = 420; // the picture is read at up to this many pixels across

export function makeSilhouette(img) {
  const k = Math.min(1, MAX / Math.max(img.width, img.height));
  const W = Math.max(1, Math.round(img.width * k)), H = Math.max(1, Math.round(img.height * k));
  const cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const ctx = cv.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(img, 0, 0, W, H);
  const d = ctx.getImageData(0, 0, W, H).data;
  const N = W * H;
  let fg = new Uint8Array(N);

  let clear = 0;
  for (let i = 0; i < N; i++) if (d[i * 4 + 3] < 128) clear++;
  if (clear > 0.01 * N) {
    for (let i = 0; i < N; i++) fg[i] = d[i * 4 + 3] >= 128 ? 1 : 0;
  } else {
    // the background: the most common colour along the edge
    const bins = new Map();
    const edge = [];
    for (let x = 0; x < W; x++) edge.push(x, (H - 1) * W + x);
    for (let y = 1; y < H - 1; y++) edge.push(y * W, y * W + W - 1);
    for (const i of edge) {
      const key = (d[i * 4] >> 4) << 8 | (d[i * 4 + 1] >> 4) << 4 | (d[i * 4 + 2] >> 4);
      const b = bins.get(key) || { n: 0, r: 0, g: 0, b: 0 };
      b.n++; b.r += d[i * 4]; b.g += d[i * 4 + 1]; b.b += d[i * 4 + 2];
      bins.set(key, b);
    }
    let best = null;
    for (const b of bins.values()) if (!best || b.n > best.n) best = b;
    const bg = [best.r / best.n, best.g / best.n, best.b / best.n];
    const TOL = 48 * 48;
    const isBg = (i) => (d[i * 4] - bg[0]) ** 2 + (d[i * 4 + 1] - bg[1]) ** 2 + (d[i * 4 + 2] - bg[2]) ** 2 < TOL;
    // flood fill from the edge through background-coloured pixels
    const seen = new Uint8Array(N);
    const stack = [];
    for (const i of edge) if (!seen[i] && isBg(i)) { seen[i] = 1; stack.push(i); }
    while (stack.length) {
      const i = stack.pop(), x = i % W, y = (i - x) / W;
      const nb = [x > 0 ? i - 1 : -1, x < W - 1 ? i + 1 : -1, y > 0 ? i - W : -1, y < H - 1 ? i + W : -1];
      for (const j of nb) if (j >= 0 && !seen[j] && isBg(j)) { seen[j] = 1; stack.push(j); }
    }
    for (let i = 0; i < N; i++) fg[i] = seen[i] ? 0 : 1;
  }

  // keep the big parts only (drops specks and stray pixels)
  const label = new Int32Array(N).fill(-1);
  const sizes = [];
  for (let s0 = 0; s0 < N; s0++) {
    if (!fg[s0] || label[s0] >= 0) continue;
    const id = sizes.length;
    let n = 0;
    const stack = [s0];
    label[s0] = id;
    while (stack.length) {
      const i = stack.pop(), x = i % W, y = (i - x) / W;
      n++;
      const nb = [x > 0 ? i - 1 : -1, x < W - 1 ? i + 1 : -1, y > 0 ? i - W : -1, y < H - 1 ? i + W : -1];
      for (const j of nb) if (j >= 0 && fg[j] && label[j] < 0) { label[j] = id; stack.push(j); }
    }
    sizes.push(n);
  }
  if (!sizes.length) return null;
  const big = Math.max(...sizes);
  let x0 = W, y0 = H, x1 = -1, y1 = -1;
  for (let i = 0; i < N; i++) {
    if (fg[i] && sizes[label[i]] < 0.02 * big) fg[i] = 0;
    if (fg[i]) { const x = i % W, y = (i - x) / W; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  }

  // cut to the motif's bounding box
  const w = x1 - x0 + 1, h = y1 - y0 + 1;
  const mask = new Uint8Array(w * h);
  const rgb = new Uint8Array(w * h * 3);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y + y0) * W + (x + x0), o = y * w + x;
    mask[o] = fg[i];
    rgb[o * 3] = d[i * 4]; rgb[o * 3 + 1] = d[i * 4 + 1]; rgb[o * 3 + 2] = d[i * 4 + 2];
  }
  return { id: nextId++, w, h, aspect: w / h, mask, rgb, dist: signedDistance(mask, w, h), outline: traceOutline(mask, w, h) };
}

// Signed distance in pixels: > 0 inside (to the nearest background pixel or
// the picture's edge), < 0 outside (to the nearest motif pixel). Chamfer 1 / sqrt 2.
function signedDistance(mask, w, h) {
  const pass = (target) => {
    const D = new Float32Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = y * w + x;
      // inside: everything beyond the box is background
      D[i] = mask[i] === target ? 0 : target === 0 ? Math.min(x + 1, w - x, y + 1, h - y) : 1e9;
    }
    const R2 = Math.SQRT2;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = y * w + x;
      let v = D[i];
      if (x > 0) v = Math.min(v, D[i - 1] + 1);
      if (y > 0) {
        v = Math.min(v, D[i - w] + 1);
        if (x > 0) v = Math.min(v, D[i - w - 1] + R2);
        if (x < w - 1) v = Math.min(v, D[i - w + 1] + R2);
      }
      D[i] = v;
    }
    for (let y = h - 1; y >= 0; y--) for (let x = w - 1; x >= 0; x--) {
      const i = y * w + x;
      let v = D[i];
      if (x < w - 1) v = Math.min(v, D[i + 1] + 1);
      if (y < h - 1) {
        v = Math.min(v, D[i + w] + 1);
        if (x < w - 1) v = Math.min(v, D[i + w + 1] + R2);
        if (x > 0) v = Math.min(v, D[i + w - 1] + R2);
      }
      D[i] = v;
    }
    return D;
  };
  const din = pass(0), dout = pass(1);
  const out = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) out[i] = mask[i] ? din[i] - 0.5 : 0.5 - dout[i];
  return out;
}

// The outer outline: pixel edges between motif and background, chained into
// loops; the longest loop, simplified. Points as (u, v): -0.5..0.5, v up.
function traceOutline(mask, w, h) {
  const at = (x, y) => (x >= 0 && y >= 0 && x < w && y < h ? mask[y * w + x] : 0);
  const W1 = w + 1;
  const out = new Map(); // corner -> [next corners]
  const add = (ax, ay, bx, by) => {
    const a = ay * W1 + ax;
    let l = out.get(a); if (!l) out.set(a, l = []);
    l.push(by * W1 + bx);
  };
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (!mask[y * w + x]) continue;
    // each side facing the background, walked with the motif on one side
    if (!at(x, y - 1)) add(x, y, x + 1, y);
    if (!at(x + 1, y)) add(x + 1, y, x + 1, y + 1);
    if (!at(x, y + 1)) add(x + 1, y + 1, x, y + 1);
    if (!at(x - 1, y)) add(x, y + 1, x, y);
  }
  let best = [];
  for (const start of [...out.keys()]) {
    if (!out.get(start)?.length) continue;
    const loop = [];
    let c = start;
    for (let guard = 0; guard < 4 * w * h + 8; guard++) {
      const l = out.get(c);
      if (!l || !l.length) break;
      loop.push(c);
      c = l.pop();
      if (c === start) break;
    }
    if (loop.length > best.length) best = loop;
  }
  const pts = best.map((c) => [c % W1, Math.floor(c / W1)]);
  return simplify(pts, 0.8).map(([x, y]) => [x / w - 0.5, 0.5 - y / h]);
}

// Douglas-Peucker on a closed loop
function simplify(pts, eps) {
  if (pts.length < 8) return pts;
  const mid = Math.floor(pts.length / 2);
  const loop = [...pts, pts[0]];
  const pick = (a, b) => {
    const [ax, ay] = loop[a], [bx, by] = loop[b];
    const dx = bx - ax, dy = by - ay, L = Math.hypot(dx, dy) || 1;
    let far = -1, fd = eps;
    for (let i = a + 1; i < b; i++) {
      const dd = Math.abs((loop[i][0] - ax) * dy - (loop[i][1] - ay) * dx) / L;
      if (dd > fd) { fd = dd; far = i; }
    }
    return far < 0 ? [a] : [...pick(a, far), ...pick(far, b)];
  };
  return [...pick(0, mid), ...pick(mid, loop.length - 1)].map((i) => loop[i]);
}

// ---------- the silhouette on the panel ----------
const toPx = (sil, s, x, y) => [(x / s.width + 0.5) * sil.w, (0.5 - y / s.height) * sil.h];
const mmPerPx = (sil, s) => (s.width / sil.w + s.height / sil.h) / 2;

export function silInside(sil, s, x, y) {
  const [px, py] = toPx(sil, s, x, y);
  const ix = Math.floor(px), iy = Math.floor(py);
  return ix >= 0 && iy >= 0 && ix < sil.w && iy < sil.h && sil.mask[iy * sil.w + ix] === 1;
}

// signed distance to the outline, mm (> 0 inside)
export function silDist(sil, s, x, y) {
  const [px, py] = toPx(sil, s, x, y);
  const ix = Math.min(sil.w - 1, Math.max(0, Math.floor(px))), iy = Math.min(sil.h - 1, Math.max(0, Math.floor(py)));
  const beyond = Math.hypot(Math.max(0, -px, px - sil.w), Math.max(0, -py, py - sil.h));
  const d = sil.dist[iy * sil.w + ix];
  return (beyond > 0 ? Math.min(d, 0) - beyond : d) * mmPerPx(sil, s);
}

export function silOutline(sil, s) {
  return sil.outline.map(([u, v]) => [u * s.width, v * s.height]);
}

// Points spread over a polygon (absolute mm): a 6 x 6 grid over its box, kept
// where they lie in it, plus its centre
function samplesIn(poly) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity, cx = 0, cy = 0;
  for (const [x, y] of poly) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); cx += x; cy += y; }
  const out = [[cx / poly.length, cy / poly.length]];
  const n = 6;
  for (let a = 0; a < n; a++) for (let b = 0; b < n; b++) {
    const x = x0 + ((a + 0.5) / n) * (x1 - x0), y = y0 + ((b + 0.5) / n) * (y1 - y0);
    if (inPoly(x, y, poly)) out.push([x, y]);
  }
  return out;
}
function inPoly(x, y, pts) {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i], [xj, yj] = pts[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

// share of a polygon (absolute mm) inside the silhouette, 0..1
export function silCoverage(sil, s, poly) {
  const pts = samplesIn(poly);
  let n = 0;
  for (const [x, y] of pts) if (silInside(sil, s, x, y)) n++;
  return n / pts.length;
}

// ---------- colours ----------
// The silhouette's n main colours (only the motif's pixels), dark -> light
export function silColours(sil, n) {
  const { w, h, rgb, mask } = sil;
  const near = (i, j) => (rgb[i * 3] - rgb[j * 3]) ** 2 + (rgb[i * 3 + 1] - rgb[j * 3 + 1]) ** 2 + (rgb[i * 3 + 2] - rgb[j * 3 + 2]) ** 2 < 24 * 24;
  const pick = (flatOnly) => {
    const px = [];
    const step = Math.max(1, Math.floor(Math.sqrt((w * h) / 9000)));
    for (let y = 1; y < h - 1; y += step) for (let x = 1; x < w - 1; x += step) {
      const i = y * w + x;
      if (!mask[i]) continue;
      // flat spots only: the blend pixels along drawn lines are no colour of their own
      if (flatOnly && !(near(i, i - 1) && near(i, i + 1) && near(i, i - w) && near(i, i + w))) continue;
      px.push([rgb[i * 3], rgb[i * 3 + 1], rgb[i * 3 + 2]]);
    }
    return px;
  };
  let px = pick(true);
  if (px.length < 50) px = pick(false); // a noisy photo: no flat spots
  // more colours asked than the picture has: twins are dropped
  const out = [];
  const rgbOf = (hx) => [1, 3, 5].map((k) => parseInt(hx.slice(k, k + 2), 16));
  for (const c of mainColours(px, n)) {
    const a = rgbOf(c);
    if (!out.some((o) => { const b = rgbOf(o); return (a[0] - b[0]) ** 2 * 0.3 + (a[1] - b[1]) ** 2 * 0.59 + (a[2] - b[2]) ** 2 * 0.11 < 12 * 12; })) out.push(c);
  }
  return out;
}

// k-means: the n main colours of a list of [r, g, b], dark -> light, as hex
export function mainColours(px, n) {
  if (!px.length) return [];
  const dist = (a, b) => (a[0] - b[0]) ** 2 * 0.3 + (a[1] - b[1]) ** 2 * 0.59 + (a[2] - b[2]) ** 2 * 0.11;
  const lum = (p) => 0.2126 * p[0] + 0.7152 * p[1] + 0.0722 * p[2];
  // start: the darkest pixel, then each time the pixel farthest from the chosen ones
  const centres = [px.reduce((a, b) => (lum(b) < lum(a) ? b : a)).slice()];
  const near = px.map((p) => dist(p, centres[0]));
  while (centres.length < n) {
    let fi = 0;
    for (let k = 1; k < px.length; k++) if (near[k] > near[fi]) fi = k;
    if (near[fi] < 1) break; // fewer distinct colours than asked
    centres.push(px[fi].slice());
    px.forEach((p, k) => { near[k] = Math.min(near[k], dist(p, centres[centres.length - 1])); });
  }
  for (let it = 0; it < 12; it++) {
    const sum = centres.map(() => [0, 0, 0, 0]);
    for (const p of px) {
      let b = 0, bd = Infinity;
      centres.forEach((c, k) => { const dd = dist(p, c); if (dd < bd) { bd = dd; b = k; } });
      const s = sum[b]; s[0] += p[0]; s[1] += p[1]; s[2] += p[2]; s[3]++;
    }
    sum.forEach((s, k) => { if (s[3]) centres[k] = [s[0] / s[3], s[1] / s[3], s[2] / s[3]]; });
  }
  const hex = (c) => '#' + c.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('');
  return centres.sort((a, b) => lum(a) - lum(b)).map(hex);
}

// Which of the main colours (refs, hex) a piece gets: the one most of the
// motif under it is closest to (a vote, so a thin dark outline does not muddy a fill)
export function silColourIndex(sil, s, poly, refs) {
  const rgb = refs.map((h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)]);
  const votes = new Array(rgb.length).fill(0);
  const pick = (r, g, b) => {
    let best = 0, bd = Infinity;
    rgb.forEach((p, k) => { const d = (r - p[0]) ** 2 * 0.3 + (g - p[1]) ** 2 * 0.59 + (b - p[2]) ** 2 * 0.11; if (d < bd) { bd = d; best = k; } });
    return best;
  };
  let any = false;
  const pts = samplesIn(poly);
  for (const [x, y] of pts) {
    const [px, py] = toPx(sil, s, x, y);
    const ix = Math.floor(px), iy = Math.floor(py);
    if (ix < 0 || iy < 0 || ix >= sil.w || iy >= sil.h) continue;
    const i = iy * sil.w + ix;
    if (!sil.mask[i]) continue;
    votes[pick(sil.rgb[i * 3], sil.rgb[i * 3 + 1], sil.rgb[i * 3 + 2])]++;
    any = true;
  }
  if (!any) {
    // no motif under the piece's sample spots: the nearest motif pixel's colour
    const [cx, cy] = pts[0];
    const [px, py] = toPx(sil, s, cx, cy);
    let bi = -1, bd = Infinity;
    for (let y = 0; y < sil.h; y += 2) for (let x = 0; x < sil.w; x += 2) {
      const i = y * sil.w + x;
      if (!sil.mask[i]) continue;
      const dd = (x - px) ** 2 + (y - py) ** 2;
      if (dd < bd) { bd = dd; bi = i; }
    }
    return bi < 0 ? 0 : pick(sil.rgb[bi * 3], sil.rgb[bi * 3 + 1], sil.rgb[bi * 3 + 2]);
  }
  let best = 0;
  votes.forEach((v, k) => { if (v > votes[best]) best = k; });
  return best;
}
