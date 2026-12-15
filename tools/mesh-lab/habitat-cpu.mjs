import * as T from '../../mobile/node_modules/three/build/three.module.js';
import { raster } from './clearing-cpu.mjs';
import { rasterize } from './review-cpu.mjs';
import { growthAt } from './review-growth.mjs';

// One reciprocal-depth buffer for the habitat, the skinned animal, its eyes
// and tongue. Even in software a ledge can occlude an animal behind it.
export function habitatPixels(world, shared, actor, skin, maps) {
  const { camera, scene, ground } = world;
  if (world.water) {
    maps.swell = [world.water.image];
    // Limit shimmer as the ocean recedes into the distance.
    for (let i = 1; i < 5; i++) {
      const previous = maps.swell[i - 1],
        width = previous.width / 2,
        data = new Uint8ClampedArray(4 * width * width);
      for (let y = 0; y < width; y++)
        for (let x = 0; x < width; x++) {
          const k = 4 * (x + width * y),
            j = 8 * (x + 2 * width * y),
            step = 8 * width;
          const d = previous.data;
          data[k] = data[k + 1] = data[k + 2] = (d[j] + d[j + 4] + d[j + step] + d[j + step + 4]) / 4;
          data[k + 3] = 255;
        }
      maps.swell.push({ data, width, height: width });
    }
  }
  const meshes = scene.children.filter((m) => m.isMesh && m.material.blending !== T.AdditiveBlending);
  const rays = scene.children.filter((m) => m.isMesh && m.material.blending === T.AdditiveBlending);
  const scratch = new Float32Array(
    8 * Math.max(...meshes.concat(rays).map((m) => m.geometry.attributes.position.count)),
  );
  const skinned = new Float32Array(7 * shared.mesh.geometry.attributes.position.count);
  let depth, reflected;
  function renderScene(eye, image, z, mirror) {
    z.fill(0);
    image.data.fill(0);
    for (const m of meshes)
      if (m.visible && m !== world.shallows && !(mirror && m === ground))
        raster(m, eye, image, z, maps[m.material.map?.name], scratch, null, mirror && m !== world.dome);
    rasterize(shared.mesh, eye, skin, image, z, skinned, true);
    if (mirror)
      for (const m of rays) if (m.visible && m.userData.reflect) raster(m, eye, image, z, null, scratch);
    for (const m of actor.face.surfaces) if (m.visible) raster(m, eye, image, z, null, scratch);
  }
  const p = ground.geometry.attributes.position,
    c = ground.geometry.attributes.color,
    base = c.array.slice();
  const P = new T.Vector3();
  return (image, frame, age) => {
    const { width, height, data } = image;
    if (depth?.length !== width * height) depth = new Float32Array(width * height);

    const scale = growthAt(age).scale;
    const a = Math.cos(frame.angle),
      b = Math.sin(frame.angle);
    // Bake a small soft occlusion patch into the terrain under the body.
    for (let i = 0; i < c.count; i++) {
      const dx = (p.getX(i) - frame.x) / scale,
        dz = (p.getZ(i) - frame.z) / scale;
      const x = dx * a + dz * b - 0.16,
        z = dz * a - dx * b - 0.055;
      const intensity = Math.min(
        0.93,
        0.86 * Math.exp(-5 * x * x - 23 * z * z - (frame.jumpHeight / scale) * 5) +
          0.34 * Math.exp(-18 * (x + 0.74) ** 2 - 91 * (z + 0.09) ** 2),
      );
      for (let j = 0; j < 3; j++) c.array[3 * i + j] = base[3 * i + j] * (1 - intensity);
    }
    renderScene(camera, image, depth, false);
    if (world.reflection) {
      const w = Math.ceil(width / 2),
        h = Math.ceil(height / 2);
      if (reflected?.width !== w || reflected.height !== h)
        reflected = {
          width: w,
          height: h,
          data: new Uint8ClampedArray(w * h * 4),
          depth: new Float32Array(w * h),
        };
      renderScene(world.reflection.camera, reflected, reflected.depth, true);
      raster(world.shallows, camera, image, depth, maps.swell, scratch, reflected);
    }
    for (const m of rays) if (m.visible) raster(m, camera, image, depth, null, scratch);
    const spray = world.mist?.geometry.attributes.position;
    if (!spray) return;
    for (let i = 0; i < spray.count; i++) {
      P.fromBufferAttribute(spray, i).applyMatrix4(camera.matrixWorldInverse);
      if (P.z >= 0) continue;
      const reciprocal = -1 / P.z;
      P.applyMatrix4(camera.projectionMatrix);
      const x = Math.floor((width * (1 + P.x)) / 2),
        y = Math.floor((height * (1 - P.y)) / 2);
      if (x < 0 || x >= width || y < 0 || y >= height) continue;
      const k = x + y * width;
      if (depth[k] >= reciprocal) continue;
      for (let j = 0; j < 3; j++)
        data[4 * k + j] = 0.36 * data[4 * k + j] + 153 * (world.mist.userData.tint?.[j] ?? 1);
    }
  };
}
