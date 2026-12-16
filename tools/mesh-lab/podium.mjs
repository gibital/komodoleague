import * as T from '../../mobile/node_modules/three/build/three.module.js';

export function ceremonyLights(scene) {
  const key = new T.DirectionalLight(0xffebc9, 3.4);
  key.position.set(-2, 5, 6);
  const rim = new T.DirectionalLight(0xffb637, 6);
  rim.position.set(1, 3, -5);
  scene.add(key, rim, new T.HemisphereLight(0xfff7db, 0xd4b5a5, 2.55));
}

// Low sun catching the edges of the scales. The upward bias keeps the
// underside and contact points in shadow, even on very dark skins.
export function gildScales(material, rank) {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.sunEdge = { value: rank === 1 ? 0.86 : 0.52 };
    shader.fragmentShader = 'uniform float sunEdge;\n' + shader.fragmentShader.replace(
      '#include <opaque_fragment>',
      `float edge = pow(1. - clamp(dot(normal, normalize(vViewPosition)), 0., 1.), 3.);
       outgoingLight += vec3(1., .51, .13) * edge * sunEdge * smoothstep(-.35, .8, normal.y);
       #include <opaque_fragment>`,
    );
  };
}

// Orthographic units are CSS pixels. Anchor each rig to the centre of
// the corresponding stone top, with the camera matching its ellipse.
export function podiumLayout(camera, w, h) {
  const mobile = h > w * 0.8;
  const pitch = mobile ? 0.17 : 0.135;
  Object.assign(camera, { left: -w / 2, right: w / 2, top: h / 2, bottom: -h / 2, near: 1, far: 7000 });
  camera.position.set(0, Math.sin(pitch), Math.cos(pitch)).multiplyScalar(3000);
  camera.lookAt(0, 0, 0);
  camera.updateProjectionMatrix();
  camera.updateMatrixWorld();
  return [2, 1, 3].map((rank) => {
    const first = rank === 1;
    const x = w * (0.5 + (first ? 0 : rank === 2 ? -1 : 1) * (mobile ? 0.24 : 0.318));
    const y = h * (first ? (mobile ? 0.475 : 0.66) : mobile ? 0.81 : rank === 2 ? 0.746 : 0.768);
    const width = w * (first ? (mobile ? 0.55 : 0.36) : mobile ? 0.44 : 0.285);
    const height = width * (first ? 0.39 : !mobile && rank === 2 ? 0.35 : 0.31);
    return {
      x, y, width, height,
      rise: width * 0.44,
      drop: height * 0.82,
      yaw: rank === 3 ? Math.PI + 0.57 : first ? -0.74 : -0.57,
      size: width * (first ? 1.14 : 1.03),
      origin: new T.Vector3(x - w / 2, (h / 2 - y) / Math.cos(pitch), 0),
    };
  });
}

// Reuse the arena animation clock, visibility handling and reduced-motion
// preference. Each ember fades before wrapping back to the braziers.
export function embers(canvas) {
  const ctx = canvas.getContext('2d');
  return (time) => {
    const { width, height } = canvas;
    ctx.clearRect(0, 0, width, height);
    ctx.fillStyle = '#ffe392';
    for (let i = 0; i < 128; i++) {
      const t = (i * 0.618 + time / (4 + i % 7)) % 1;
      const x = (i % 2 ? 1 : 0) + (i % 2 ? -1 : 1) * (0.012 + (i % 19) / 64 + 0.095 * t);
      const y = 0.88 - t * 0.85;
      const r = Math.max(0.8, width / 1050) * (0.45 + (i % 4) * 0.24);
      ctx.globalAlpha = Math.sin(Math.PI * t) * 0.87;
      ctx.beginPath();
      ctx.arc((x + 0.019 * Math.sin(t * 8 + i)) * width, y * height, r, 0, Math.PI * 2);
      ctx.fill();
    }
  };
}
