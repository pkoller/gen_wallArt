// Wooden mounting board for the preview: outline sized around the panel, plus a
// procedural wood-grain texture.
import * as THREE from 'three';
import { createSimplex } from './noise.js';
import { shapeOutline } from './layout.js';

export const BOARD_SHAPES = {
  rect: 'Rectangle',
  panel: 'Same as panel',
  circle: 'Circle',
  triangle: 'Triangle',
  hexagon: 'Hexagon',
  octagon: 'Octagon',
  polygon: 'Polygon (n sides)',
};

export const WOODS = {
  oak: { name: 'Oak', light: '#cfa771', dark: '#9a7041' },
  walnut: { name: 'Walnut', light: '#7d5638', dark: '#45291a' },
  birch: { name: 'Birch plywood', light: '#ead7b2', dark: '#cdb186' },
  ash: { name: 'Ash', light: '#e2d0ab', dark: '#b49a6e' },
  pine: { name: 'Pine', light: '#e6c38b', dark: '#bf8648' },
  black: { name: 'Black stained', light: '#3d3632', dark: '#191513' },
};

const SIDES = { triangle: 3, hexagon: 6, octagon: 8 };

// Outline points of everything printed (tiles, or the pieces' cells), panel mm
export function boardContent(s, layout, tiles) {
  if (tiles) return tiles.polygons.flat(2); // tiles -> loops -> points
  const pts = [];
  for (const p of layout.pieces) for (let k = 0; k < 6; k++) { const a = (k * Math.PI) / 3; pts.push([p.x + p.R * Math.cos(a), p.y + p.R * Math.sin(a)]); }
  return pts;
}

// Board outline (CCW, mm, panel frame). `content` = points the board must enclose.
export function boardOutline(s, content) {
  const m = s.boardMargin;
  const pts = content.length ? content : shapeOutline(s);
  const rot = (s.boardRotate * Math.PI) / 180;
  if (s.boardShape === 'panel') {
    return shapeOutline({ ...s, width: s.width + 2 * m, height: s.height + 2 * m });
  }
  if (s.boardShape === 'rect') {
    // rotated rectangle: extents along the rotated axes
    const c = Math.cos(rot), sn = Math.sin(rot);
    let hw = 0, hh = 0;
    for (const [x, y] of pts) { hw = Math.max(hw, Math.abs(x * c + y * sn)); hh = Math.max(hh, Math.abs(-x * sn + y * c)); }
    hw += m; hh += m;
    return [[hw, -hh], [hw, hh], [-hw, hh], [-hw, -hh]].map(([x, y]) => [x * c - y * sn, x * sn + y * c]);
  }
  if (s.boardShape === 'circle') {
    const r = Math.max(...pts.map(([x, y]) => Math.hypot(x, y))) + m;
    const out = [];
    for (let k = 0; k < 96; k++) { const a = (k / 96) * Math.PI * 2; out.push([r * Math.cos(a), r * Math.sin(a)]); }
    return out;
  }
  // regular polygon with a flat bottom edge (before rotation)
  const n = SIDES[s.boardShape] || Math.max(3, Math.round(s.boardSides));
  const normals = [];
  for (let k = 0; k < n; k++) normals.push(-Math.PI / 2 + rot + (k * 2 * Math.PI) / n);
  let r = 0; // inradius needed so every content point is inside
  for (const [x, y] of pts) for (const a of normals) r = Math.max(r, x * Math.cos(a) + y * Math.sin(a));
  r += m;
  const R = r / Math.cos(Math.PI / n);
  const out = [];
  for (let k = 0; k < n; k++) { const a = normals[k] + Math.PI / n; out.push([R * Math.cos(a), R * Math.sin(a)]); }
  return out;
}

// Procedural wood grain (plank running left-right), cached per wood type.
const cache = new Map();
export function woodTexture(kind) {
  if (cache.has(kind)) return cache.get(kind);
  const wood = WOODS[kind] || WOODS.oak;
  const N = 1024;
  const canvas = document.createElement('canvas');
  canvas.width = N; canvas.height = N;
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(N, N);
  const noise = createSimplex(kind.length * 97 + 13);
  const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const L = hex(wood.light), D = hex(wood.dark);
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      // tileable in x: sample noise on a circle
      const a = (x / N) * Math.PI * 2;
      const nx = Math.cos(a) * 1.2, nz = Math.sin(a) * 1.2;
      // grain runs along x: everything changes slowly in x and quickly in y
      const warp = noise.fbm(nx * 0.45, nz * 0.45 + y * 0.004, 3);
      const lines = 0.5 + 0.5 * Math.sin((y / N) * Math.PI * 2 * 30 + warp * 5);
      const late = Math.pow(lines, 6);                                    // thin dark late-wood lines
      const tone = noise.fbm(nx * 0.25 + 3, nz * 0.25 + y * 0.0025, 2) * 0.22; // broad colour drift
      const fibre = noise.noise(nx * 2.5, nz * 2.5 + y * 0.45) * 0.07;     // fine streaks
      const v = Math.min(1, Math.max(0, 0.3 + late * 0.38 + tone + fibre));
      const k = (y * N + x) * 4;
      img.data[k] = L[0] + (D[0] - L[0]) * v;
      img.data[k + 1] = L[1] + (D[1] - L[1]) * v;
      img.data[k + 2] = L[2] + (D[2] - L[2]) * v;
      img.data[k + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = tex.wrapT = THREE.MirroredRepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  cache.set(kind, tex);
  return tex;
}

// Board mesh: top face at z = 0, extruded down by its thickness, small bevel.
export function boardMesh(s, content) {
  const outline = boardOutline(s, content);
  const bevel = Math.min(2, s.boardThickness / 4);
  // shrink the outline by the bevel so the bevelled board keeps the planned size
  const cx = 0, cy = 0;
  const shape = new THREE.Shape(outline.map(([x, y]) => {
    const r = Math.hypot(x - cx, y - cy) || 1;
    const k = Math.max(0, r - bevel) / r;
    return new THREE.Vector2(x * k, y * k);
  }));
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: Math.max(0.5, s.boardThickness - 2 * bevel),
    bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 2, curveSegments: 1,
  });
  geo.translate(0, 0, -s.boardThickness + bevel);
  // UVs: world mm -> texture (one texture repeat = 700 mm)
  const tex = woodTexture(s.wood);
  tex.repeat.set(1 / 700, 1 / 700);
  const mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.75, metalness: 0 });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  mesh.castShadow = true;
  const ext = Math.max(...outline.map(([x, y]) => Math.max(Math.abs(x), Math.abs(y))));
  return { mesh, ext };
}
