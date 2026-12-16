import * as T from '../../mobile/node_modules/three/build/three.module.js';
import { growthAt } from './review-growth.mjs';
const { sin, cos } = Math;

// Actor, camera and terrain share a world-space height field and turn radius.
export function circuit(radius, bed) {
  return {
    radius,
    bed,
    route(distance) {
      const angle = distance / radius;
      const x = radius * sin(angle),
        z = radius * (1 - cos(angle));
      return { x, z, y: bed(x, z), angle };
    },
  };
}

export function layer(scene, material) {
  let pos = [],
    tone = [],
    uv = [],
    ix = [];
  function vert(x, y, z, u, v, r, g, b) {
    pos.push(x, y, z);
    uv.push(u, v);
    tone.push(r, g, b);
  }
  function grid(cols, rows, fn) {
    const start = pos.length / 3;
    for (let j = 0; j <= rows; j++)
      for (let i = 0; i <= cols; i++) {
        fn(i / cols, j / rows, vert, i, j);
        if (!i || !j) continue;
        const a = start + j * (cols + 1) + i,
          b = a - cols - 1;
        ix.push(b - 1, a - 1, b, b, a - 1, a);
      }
  }
  function finish() {
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new T.Float32BufferAttribute(tone, 3));
    g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
    g.setIndex(ix);
    g.computeVertexNormals();
    const mesh = new T.Mesh(g, material);
    scene.add(mesh);
    pos = tone = uv = ix = null;
    return mesh;
  }
  return { grid, finish };
}

export function follow({ camera, sun, dome, sunAxis, bed, clear }, f, percent, head, view, aspect) {
  const { scale, pullback } = growthAt(percent);
  const aim = new T.Vector3(f.x, f.y + 0.277 * scale, f.z);
  const zoom = view.zoom;
  // Move the target and camera together so the snout stays framed mid-zoom.
  const focus = T.MathUtils.clamp((1 - 1 / zoom) / (1 - 1 / 3), 0, 1);
  aim.lerp(head, focus * 0.93);
  // Rise over the verge on wide shots. Keep the original tracking angle
  // for portraits and when the player is already looking down.
  const wide = 1 - T.MathUtils.smoothstep(zoom, 0.25, 0.75);
  const yaw = view.yaw - f.angle,
    pitch = T.MathUtils.lerp(view.pitch, Math.max(view.pitch, 0.34), wide);
  const d = T.MathUtils.lerp(
    (Math.max(2.68, 4.72 / aspect) * (0.74 * scale + 0.26 * pullback)) / Math.min(zoom, 1),
    Math.max(0.91, 1.47 / aspect) * scale,
    focus,
  );
  camera.aspect = aspect;
  camera.position
    .set(sin(yaw) * cos(pitch), sin(pitch), cos(yaw) * cos(pitch))
    .multiplyScalar(d)
    .add(aim);
  camera.position.y = Math.max(camera.position.y, bed(camera.position.x, camera.position.z) + 0.12);
  clear(camera.position, aim, scale, wide);
  // On a narrow screen widening the lens indefinitely stretches the edges.
  camera.fov = Math.min(camera.fov, 79);
  camera.lookAt(aim);
  camera.updateProjectionMatrix();
  camera.updateMatrixWorld();
  dome.position.copy(camera.position);
  sun.position.copy(sunAxis).multiplyScalar(9).add(aim);
  sun.target.position.copy(aim);
  const extent = Math.max(0.84, 1.73 * scale);
  Object.assign(sun.shadow.camera, {
    left: -extent,
    right: extent,
    top: extent,
    bottom: -extent,
    near: 1,
    far: 18,
  });
  sun.shadow.camera.updateProjectionMatrix();
}
