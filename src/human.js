// Simple neutral scale figure (like an architect's model person), built from
// capsules and spheres. Feet on y = 0, facing +z, height H in mm.
import * as THREE from 'three';

export function humanFigure(H, color = '#8f8f8f', opacity = 0.45) {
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
  return meshes;
}
