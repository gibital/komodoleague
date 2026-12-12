import * as THREE from 'three';

export function disposeModel(root: THREE.Object3D) {
 const geometries = new Set<THREE.BufferGeometry>(), materials = new Set<THREE.Material>(), textures = new Set<THREE.Texture>(), skeletons = new Set<THREE.Skeleton>();
 root.traverse(object => {
  if (!(object instanceof THREE.Mesh)) return;
  geometries.add(object.geometry);
  if (object instanceof THREE.SkinnedMesh) skeletons.add(object.skeleton);
  for (const material of Array.isArray(object.material) ? object.material : [object.material]) {
   materials.add(material);
   for (const value of Object.values(material)) if (value instanceof THREE.Texture) textures.add(value);
  }
 });
 for (const skeleton of skeletons) skeleton.dispose();
 for (const texture of textures) texture.dispose();
 for (const material of materials) material.dispose();
 for (const geometry of geometries) geometry.dispose();
}
