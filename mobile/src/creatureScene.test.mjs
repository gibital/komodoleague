import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import * as THREE from 'three';
import { createCreatureScene, disposeScene } from './creatureScene.ts';
test('egg and hatchling scenes have bounded visible geometry', () => {
 for (const hatched of [false, true]) {
  const { scene, camera, creature } = createCreatureScene(hatched);
  assert.ok(scene instanceof THREE.Scene);
  assert.ok(camera instanceof THREE.PerspectiveCamera);
  assert.ok(creature.children.length >= 20 && creature.children.length < 80);
  assert.ok(new THREE.Box3().setFromObject(creature).isEmpty() === false);
  disposeScene(scene);
 }
});
test('unlocked features add geometry to the hatchling scene', () => {
 const base = createCreatureScene(true);
 const evolved = createCreatureScene(true, ['palette:teal', 'pattern:banded', 'crest:crown', 'tail:fan']);
 assert.ok(evolved.creature.children.length > base.creature.children.length);
 disposeScene(base.scene); disposeScene(evolved.scene);
});
test('each token pattern produces a distinct, bounded arrangement of visible marks', () => {
 const patterns = ['marbled', 'speckled', 'banded', 'mosaic', 'rippled', 'flecked', 'saddle', 'veined'];
 const signatures = new Set();
 for (const pattern of patterns) {
  const { scene, creature } = createCreatureScene(true, [`pattern:${pattern}`]);
  const group = creature.getObjectByName(`pattern:${pattern}`);
  assert.ok(group && group.children.length >= 6 && group.children.length <= 36);
  signatures.add(JSON.stringify(group.children.map(item => [item.geometry.type, ...item.scale.toArray(), item.rotation.x, item.position.y])));
  let meshes = 0, triangles = 0;
  creature.traverse(item => { if (item instanceof THREE.Mesh) { meshes++; triangles += item.geometry.index ? item.geometry.index.count / 3 : item.geometry.attributes.position.count / 3; } });
  assert.ok(meshes < 100 && triangles < 45000);
  disposeScene(scene);
 }
 assert.equal(signatures.size, patterns.length);
});
test('common spheres share geometry but the egg has its own tapered geometry', () => {
 const { scene, creature } = createCreatureScene(false);
 assert.notEqual(creature.children[0].geometry, creature.children[1].geometry);
 assert.equal(creature.children[1].geometry, creature.children[2].geometry);
 disposeScene(scene);
});
