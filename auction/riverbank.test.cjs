const test = require('node:test');
const assert = require('node:assert/strict');
const { PerspectiveCamera, Vector3, Scene } = require('../mobile/node_modules/three');
const { frameBank, ground, patrol, riverbank, territories } = require('../tools/mesh-lab/riverbank.mjs');
const { growthAt, maxPercent } = require('../tools/mesh-lab/review-growth.mjs');

const sites = territories(30);
test('riverbank paths remain on dry land, facing along the walk, from hatch to maximum growth', () => {
  assert.deepEqual(territories(3), sites.slice(0, 3));
  for (const growth of [0, 50, 100, maxPercent]) {
    const { scale } = growthAt(growth);
    for (let t = 0; t < 90; t += 2) {
      const paths = sites.map((site) => patrol(site, t, scale));
      for (const [i, p] of paths.entries()) {
        const next = patrol(sites[i], t + 0.01, scale);
        assert.ok(p.y > 0 && Math.abs(ground(p.x, p.z) - p.y) < 0.04);
        assert.ok((next.x - p.x) * Math.cos(p.yaw) - (next.z - p.z) * Math.sin(p.yaw) > 0);
        assert.ok(next.step > p.step && p.walking >= 0 && p.walking <= 1);
        for (const q of paths.slice(i + 1)) assert.ok(Math.hypot(p.x - q.x, p.z - q.z) > 1.3);
      }
    }
  }
});

test('overview keeps every moving target on screen and zoom tracks the chosen animal', () => {
  const camera = new PerspectiveCamera(30, 1, 0.1, 180);
  for (const aspect of [0.43, 0.54, 0.69, 0.8, 0.95, 1.25, 1.5, 1.7]) {
    frameBank(camera, aspect);
    for (let t = 0; t < 75; t += 3)
      for (const site of sites) {
        const path = patrol(site, t, growthAt(maxPercent).scale);
        const p = new Vector3(path.x, path.y + 0.23 * path.scale, path.z).project(camera);
        assert.ok(Math.abs(p.x) < 0.97 && Math.abs(p.y) < 0.94 && Math.abs(p.z) < 1);
      }
    const target = patrol(sites[0], 3, growthAt(0).scale);
    frameBank(camera, aspect, target);
    const center = new Vector3(target.x, target.y + 0.24 * target.scale, target.z).project(camera);
    assert.ok(Math.hypot(center.x, center.y) < 0.08);
  }
});

test('moving shadows leave no trails on the riverbank in software rendering', () => {
  const scene = new Scene();
  const paint = riverbank(scene, sites, { soil: null, understory: null }, true);
  const floor = scene.children.find((m) => m.material?.isMeshStandardMaterial);
  const colors = floor.geometry.attributes.color.array;
  const original = colors.slice();
  paint(
    null,
    sites.map((site) => patrol(site, 0, 1)),
    0,
  );
  assert.ok(colors.some((v, i) => v < original[i]));
  paint(null, [], 1);
  assert.deepEqual(colors, original);
});

test('zoom culls terrain and returns every triangle when switching back to overview', () => {
  const scene = new Scene();
  const camera = new PerspectiveCamera(30, 1, 0.1, 180);
  const draw = riverbank(scene, sites, { soil: null, understory: null }, false);
  const paths = sites.map((site) => patrol(site, 0, 1));
  const meshes = scene.children.filter((m) => m.isMesh);
  const triangles = ({ geometry: g }) => {
    const indices = g.index.array;
    const keys = [];
    for (let i = 0; i < indices.length; i += 3)
      keys.push(indices[i] + ',' + indices[i + 1] + ',' + indices[i + 2]);
    return keys.sort();
  };
  const all = meshes.map(triangles);
  for (const aspect of [0.55, 1.33]) {
    frameBank(camera, aspect, paths[7]);
    draw(camera, paths, 1, true);
    const count = (m) => Math.min(m.geometry.drawRange.count, m.geometry.index.count);
    assert.ok(meshes.some((m) => count(m) > 0 && count(m) < m.geometry.index.count));
    frameBank(camera, aspect);
    draw(camera, paths, 2);
    for (const [i, m] of meshes.entries()) {
      assert.equal(count(m), m.geometry.index.count);
      assert.deepEqual(triangles(m), all[i]);
    }
  }
});

test('cameras stay low over the riverbank and lower again to follow an animal', () => {
  const camera = new PerspectiveCamera(30, 1, 0.1, 180);
  const elevation = () => Math.asin(-camera.getWorldDirection(new Vector3()).y) * 180 / Math.PI;
  for (const aspect of [0.54, 1.33]) {
    frameBank(camera, aspect);
    const overview = elevation();
    assert.ok(overview >= 30 && overview <= (aspect < 1 ? 45 : 35));
    frameBank(camera, aspect, patrol(sites[0], 3, growthAt(100).scale));
    assert.ok(elevation() > 15 && elevation() < 25);
  }
});
