// Simple neutral scale figure (like an architect's model person), built from
// capsules and spheres. Feet on y = 0, facing +z, height H in mm.
import * as THREE from 'three';

// style 'venom': the figure's right half taken over by glossy black goo,
// with a ragged seam, a few tendrils reaching across and a white eye.
export function humanFigure(H, color = '#8f8f8f', opacity = 0.45, style = null) {
  // semi-transparent "ghost": it gives scale without hiding the art or the wall
  const mat = new THREE.MeshStandardMaterial({ color, roughness: 0.85, transparent: opacity < 1, opacity, depthWrite: true });
  const meshes = [];
  const add = (geo, pos, scale) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(...pos);
    if (scale) m.scale.set(...scale);
    m.castShadow = false; m.receiveShadow = false;
    m.renderOrder = 1; // draw after the opaque scene
    meshes.push(m);
    return m;
  };
  // capsule between two points (x, y, z as fractions of H)
  const limb = (a, b, r) => {
    const A = new THREE.Vector3(...a).multiplyScalar(H), B = new THREE.Vector3(...b).multiplyScalar(H);
    const len = A.distanceTo(B);
    const m = add(new THREE.CapsuleGeometry(r * H, Math.max(0.001, len), 6, 14), [(A.x + B.x) / 2, (A.y + B.y) / 2, (A.z + B.z) / 2]);
    m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), B.clone().sub(A).normalize());
  };

  // head and neck
  add(new THREE.SphereGeometry(0.062 * H, 24, 16), [0, 0.928 * H, 0], [0.92, 1.08, 0.98]);
  limb([0, 0.83, 0], [0, 0.875, 0], 0.024);
  // torso and hips
  add(new THREE.CapsuleGeometry(0.085 * H, 0.17 * H, 6, 18), [0, 0.705 * H, 0], [1.28, 1, 0.72]);
  add(new THREE.SphereGeometry(0.09 * H, 20, 14), [0, 0.535 * H, 0], [1.12, 0.75, 0.78]);
  for (const side of [-1, 1]) {
    // legs
    limb([side * 0.052, 0.5, 0], [side * 0.05, 0.28, 0.004], 0.05);
    limb([side * 0.05, 0.27, 0.004], [side * 0.048, 0.055, 0], 0.037);
    // feet
    limb([side * 0.05, 0.022, -0.012], [side * 0.056, 0.02, 0.1], 0.022);
    // arms
    limb([side * 0.118, 0.8, 0], [side * 0.145, 0.625, -0.006], 0.03);
    limb([side * 0.146, 0.615, -0.006], [side * 0.155, 0.46, 0.02], 0.025);
    add(new THREE.SphereGeometry(0.03 * H, 14, 10), [side * 0.157 * H, 0.425 * H, 0.024 * H], [0.8, 1.25, 0.7]);
  }
  if (style === 'venom') venomize(meshes, H, mat);
  return meshes;
}

// Where the goo ends (x in mm, figure frame) at height y: a ragged line just
// right of the middle, so the black half reads clearly from the front.
function seamX(y, H) {
  const f = y / H;
  return H * (0.006 + 0.014 * Math.sin(f * 61) + 0.008 * Math.sin(f * 157 + 1.3));
}

function venomize(meshes, H, mat) {
  const goo = new THREE.MeshStandardMaterial({
    color: '#08080b', roughness: 0.22, metalness: 0.15,
    transparent: true, opacity: 0.88, depthWrite: true,
  });
  const v = new THREE.Vector3();
  for (const m of meshes) {
    m.updateMatrix();
    // split the triangles: index 0 = plain ghost, 1 = goo
    const g = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry;
    const pos = g.attributes.position, nor = g.attributes.normal;
    const tris = [[], []];
    for (let i = 0; i < pos.count; i += 3) {
      let cx = 0, cy = 0;
      for (let j = 0; j < 3; j++) { v.fromBufferAttribute(pos, i + j).applyMatrix4(m.matrix); cx += v.x / 3; cy += v.y / 3; }
      tris[cx < seamX(cy, H) ? 1 : 0].push(i);
    }
    const P = [], N = [];
    for (const list of tris) for (const i of list) for (let j = 0; j < 3; j++) {
      P.push(pos.getX(i + j), pos.getY(i + j), pos.getZ(i + j));
      N.push(nor.getX(i + j), nor.getY(i + j), nor.getZ(i + j));
    }
    const out = new THREE.BufferGeometry();
    out.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
    out.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
    out.addGroup(0, tris[0].length * 3, 0);
    out.addGroup(tris[0].length * 3, tris[1].length * 3, 1);
    m.geometry.dispose(); if (g !== m.geometry) g.dispose();
    m.geometry = out;
    m.material = [mat, goo];
  }

  const extra = (geo, material, pos, quat, scale) => {
    const m = new THREE.Mesh(geo, material);
    m.position.set(...pos);
    if (quat) m.quaternion.copy(quat);
    if (scale) m.scale.set(...scale);
    m.castShadow = false; m.receiveShadow = false;
    m.renderOrder = 1;
    meshes.push(m);
  };
  // tendrils reaching from the seam over the plain half (head, chest, belly, thigh)
  const up = new THREE.Vector3(0, 1, 0);
  for (const [y, len, ang, z] of [[0.95, 0.05, -0.5, 0.045], [0.74, 0.07, 0.35, 0.06], [0.64, 0.06, -0.25, 0.058], [0.42, 0.05, 0.15, 0.05]]) {
    const a = new THREE.Vector3(seamX(y * H, H), y * H, z * H);
    const dir = new THREE.Vector3(Math.cos(ang), Math.sin(ang), 0);
    const b = a.clone().addScaledVector(dir, len * H);
    const q = new THREE.Quaternion().setFromUnitVectors(up, dir);
    extra(new THREE.ConeGeometry(0.009 * H, len * H, 8), goo, [(a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2], q);
  }
  // one white, slanted eye on the black side of the face
  const eye = new THREE.MeshStandardMaterial({ color: '#f4f4f4', emissive: '#555555', roughness: 0.4, transparent: true, opacity: 0.95 });
  const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, -0.35, 0.55));
  extra(new THREE.SphereGeometry(0.02 * H, 16, 10), eye, [-0.024 * H, 0.94 * H, 0.054 * H], q, [1.25, 0.6, 0.35]);
}

