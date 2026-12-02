import * as THREE from 'three';

// Procedural placeholder geometry; authored models and mutation art will replace it.
export function createCreatureScene(hatched: boolean, traits: readonly string[] = []) {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#152720');
  const camera = new THREE.PerspectiveCamera(33, 1, 0.1, 100);
  camera.position.set(4.2, 3.0, 6.9); camera.lookAt(0, 0.7, 0);
  scene.add(new THREE.HemisphereLight(0xe2f3d0, 0x233c31, 2.0));
  const key = new THREE.DirectionalLight(0xffe9c2, 2.8); key.position.set(3, 6, 5); scene.add(key);
  const rim = new THREE.DirectionalLight(0x77d59b, 1.6); rim.position.set(-4, 2, -4); scene.add(rim);
  const stone = new THREE.MeshStandardMaterial({ color: '#435544', roughness: 0.82 });
  const palette: Record<string, string> = { moss: '#74966b', copper: '#af7657', indigo: '#676f9a', ivory: '#d2c8a8', saffron: '#c9a75d', teal: '#548d82', crimson: '#a86260', slate: '#788d8e' };
  const paletteName = traits.find(trait => trait.startsWith('palette:'))?.slice(8) || 'moss';
  const skin = new THREE.MeshStandardMaterial({ color: palette[paletteName] || palette.moss, roughness: 0.72 });
  const skinDark = new THREE.MeshStandardMaterial({ color: new THREE.Color(palette[paletteName] || palette.moss).multiplyScalar(0.52), roughness: 0.85 });
  const shell = new THREE.MeshStandardMaterial({ color: '#c3d2a5', roughness: 0.65 });
  const amber = new THREE.MeshStandardMaterial({ color: '#eec56c', roughness: 0.32 });
  const pupil = new THREE.MeshStandardMaterial({ color: '#111b16', roughness: 0.3 });
  const materialAccent = new THREE.MeshStandardMaterial({ color: '#badb9f', roughness: 0.55 });
  const pedestal = new THREE.Mesh(new THREE.CylinderGeometry(1.65, 1.85, 0.22, 48), stone);
  pedestal.position.y = -0.16; scene.add(pedestal);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(1.55, 0.022, 8, 72), materialAccent);
  ring.rotation.x = Math.PI / 2; ring.position.y = -0.035; scene.add(ring);
  const creature = new THREE.Group(); scene.add(creature);
  // Shared geometry keeps a mutation-rich creature practical on mobile GPUs.
  const sphereGeometry = new THREE.SphereGeometry(1, 20, 14);
  const orb = (group: THREE.Group, material: THREE.Material, x: number, y: number, z: number, sx: number, sy: number, sz: number) => {
    const mesh = new THREE.Mesh(sphereGeometry, material);
    mesh.position.set(x, y, z); mesh.scale.set(sx, sy, sz); group.add(mesh); return mesh;
  };
  if (!hatched) {
    const egg = orb(creature, shell, 0, 1.02, 0, 0.77, 1.05, 0.77);
    egg.geometry = sphereGeometry.clone();
    // Taper the egg toward its crown.
    const position = egg.geometry.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < position.count; i++) { const y = position.getY(i); const taper = 1 - 0.18 * Math.max(y, 0); position.setX(i, position.getX(i) * taper); position.setZ(i, position.getZ(i) * taper); }
    egg.geometry.computeVertexNormals();
    for (let i = 0; i < 22; i++) {
      const theta = i * 2.399963, y = -0.68 + (i / 21) * 1.35, radius = Math.sqrt(Math.max(0, 1 - y * y));
      const spot = orb(creature, skinDark, Math.cos(theta) * radius * 0.769, 1.02 + y * 1.05, Math.sin(theta) * radius * 0.769, 0.065, 0.045, 0.018);
      spot.lookAt(spot.position.x * 2, spot.position.y, spot.position.z * 2);
    }
  } else {
    orb(creature, skin, 0, 0.78, 0, 0.78, 0.58, 1.08);
    orb(creature, skin, 0, 1.18, 0.82, 0.61, 0.52, 0.62);
    orb(creature, skin, 0, 1.02, 1.31, 0.48, 0.27, 0.53);
    orb(creature, skinDark, 0, 0.90, 1.57, 0.41, 0.10, 0.27);
    for (const side of [-1, 1]) {
      orb(creature, skin, side * 0.57, 0.42, 0.55, 0.25, 0.35, 0.28);
      orb(creature, skin, side * 0.55, 0.42, -0.55, 0.28, 0.35, 0.30);
      orb(creature, skinDark, side * 0.63, 0.17, 0.72, 0.30, 0.13, 0.34);
      orb(creature, skinDark, side * 0.63, 0.17, -0.38, 0.30, 0.13, 0.34);
      orb(creature, amber, side * 0.48, 1.31, 1.11, 0.15, 0.16, 0.13);
      orb(creature, pupil, side * 0.51, 1.32, 1.215, 0.055, 0.10, 0.045);
      orb(creature, skinDark, side * 0.22, 1.12, 1.74, 0.045, 0.025, 0.03);
    }
    for (let i = 0; i < 6; i++) {
      const tail = orb(creature, i % 2 ? skinDark : skin, 0, 0.60 - i * 0.055, -1.05 - i * 0.27, 0.50 - i * 0.065, 0.31 - i * 0.035, 0.38);
      tail.rotation.y = i * 0.06;
    }
    for (let i = 0; i < 8; i++) {
      const spike = new THREE.Mesh(new THREE.ConeGeometry(0.12 - i * 0.008, (traits.includes('spines:lightning') ? 0.39 : 0.22) - i * 0.01, 6), traits.includes('spines:lightning') ? amber : skinDark);
      spike.position.set(0, 1.26 - i * 0.07, 0.25 - i * 0.27); creature.add(spike);
    }
    const pattern = traits.find(trait => trait.startsWith('pattern:'))?.slice(8) || '';
    const marks = new THREE.Group(); marks.name = `pattern:${pattern}`; creature.add(marks);
    for (const side of [-1, 1]) {
      if (pattern === 'banded') for (let i = 0; i < 5; i++) {
        const band = orb(marks, skinDark, side * 0.70, 0.80, 0.48 - i * 0.27, 0.035, 0.34, 0.095); band.rotation.x = -0.24;
      }
      if (pattern === 'marbled') for (let i = 0; i < 18; i++) {
        const z = 0.55 - i * 0.075, y = 0.83 + Math.sin(i * 0.6) * 0.16;
        orb(marks, skinDark, side * (0.70 - Math.abs(y - 0.82) * 0.24), y, z, 0.035, 0.07, 0.075);
      }
      if (pattern === 'speckled' || pattern === 'flecked') for (let i = 0; i < 18; i++) {
        const y = 0.59 + ((i * 7) % 11) * 0.045, z = 0.57 - ((i * 13) % 19) * 0.067;
        const size = pattern === 'speckled' ? 0.035 : 0.052;
        const spot = orb(marks, i % 4 === 0 ? materialAccent : skinDark, side * (0.70 - Math.abs(y - 0.82) * 0.25), y, z, 0.025, size, size * (pattern === 'flecked' ? 2.1 : 1));
        if (pattern === 'flecked') spot.rotation.x = 0.55;
      }
      if (pattern === 'mosaic') for (let i = 0; i < 10; i++) {
        const tile = orb(marks, i % 3 === 0 ? materialAccent : skinDark, side * 0.69, 0.67 + (i % 2) * 0.24, 0.42 - Math.floor(i / 2) * 0.27, 0.035, 0.11, 0.10);
        tile.rotation.x = Math.PI / 4;
      }
      if (pattern === 'rippled') for (let i = 0; i < 5; i++) {
        const ripple = new THREE.Mesh(new THREE.TorusGeometry(0.13 + i * 0.007, 0.012, 5, 24, Math.PI * 1.25), skinDark);
        ripple.position.set(side * 0.71, 0.84, 0.42 - i * 0.26); ripple.rotation.set(0, Math.PI / 2, 0.3); marks.add(ripple);
      }
      if (pattern === 'saddle') for (let i = 0; i < 3; i++) orb(marks, skinDark, side * 0.36, 1.23, 0.40 - i * 0.42, 0.30, 0.045, 0.20);
      if (pattern === 'veined') for (let i = 0; i < 5; i++) {
        const vein = orb(marks, materialAccent, side * 0.70, 0.78 + (i % 2) * 0.12, 0.46 - i * 0.25, 0.022, 0.18, 0.026); vein.rotation.x = (i % 2 ? -1 : 1) * 0.55;
      }
    }
    if (traits.includes('armor:jade')) for (let i = 0; i < 5; i++) {
      const plate = new THREE.Mesh(new THREE.OctahedronGeometry(1, 0), materialAccent);
      plate.position.set(0, 1.34 - i * 0.055, 0.30 - i * 0.27); plate.scale.set(0.36 - i * 0.035, 0.10, 0.19); creature.add(plate);
    }
    if (traits.includes('skin:obsidian-fissures')) for (let i = 0; i < 4; i++) {
      const crack = orb(creature, pupil, 0.71, 0.63 + i * 0.11, 0.05 + (i % 2) * 0.10, 0.025, 0.09, 0.028); crack.rotation.x = (i % 2 ? 1 : -1) * 0.7;
    }
    if (traits.includes('mark:scar')) for (let i = 0; i < 3; i++) {
      const scar = orb(creature, amber, -0.47, 1.18 + i * 0.065, 1.19, 0.025, 0.02, 0.14); scar.rotation.x = -0.45;
    }
    if (traits.includes('crest:crown')) for (let i = -1; i <= 1; i++) {
      const horn = new THREE.Mesh(new THREE.ConeGeometry(0.09, 0.30, 6), amber);
      horn.position.set(i * 0.18, 1.75, 0.83); creature.add(horn);
    }
    if (traits.includes('tail:fan')) for (let i = -1; i <= 1; i++) orb(creature, skinDark, i * 0.16, 0.32, -2.55, 0.13, 0.08, 0.38);
  }
  return { scene, camera, creature };
}

export function disposeScene(scene: THREE.Scene) {
  const geometries = new Set<THREE.BufferGeometry>(), materials = new Set<THREE.Material>();
  scene.traverse(object => {
    if (object instanceof THREE.Mesh) {
      geometries.add(object.geometry);
      for (const material of Array.isArray(object.material) ? object.material : [object.material]) materials.add(material);
    }
  });
  geometries.forEach(geometry => geometry.dispose()); materials.forEach(material => material.dispose());
}
