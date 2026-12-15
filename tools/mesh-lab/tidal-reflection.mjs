import * as T from '../../mobile/node_modules/three/build/three.module.js';

// Reflect the eye and the camera's vertical axis together. The second flip
// preserves winding, so skinned faces still cull correctly from below.
export function tidalReflection(scene, water, ground, ripples, software) {
  const camera = new T.PerspectiveCamera();
  const flip = new T.Matrix4().makeScale(1, -1, 1);
  const target = software ? null : new T.WebGLRenderTarget(1, 1);
  const viewport = new T.Vector2();
  const clip = [new T.Plane(new T.Vector3(0, 1, 0), 0)];
  const excluded = [water, ground, ripples];
  camera.matrixAutoUpdate = camera.matrixWorldAutoUpdate = false;
  function update(eye) {
    camera.matrixWorld.copy(eye.matrixWorld).premultiply(flip).multiply(flip);
    camera.matrixWorldInverse.copy(camera.matrixWorld).invert();
    camera.position.setFromMatrixPosition(camera.matrixWorld);
    camera.projectionMatrix.copy(eye.projectionMatrix);
    camera.projectionMatrixInverse.copy(eye.projectionMatrixInverse);
    camera.near = eye.near;
    camera.far = eye.far;
  }
  if (target)
    water.material.onBeforeCompile = (shader) => {
      shader.uniforms.tidalImage = { value: target.texture };
      shader.uniforms.tidalViewport = { value: viewport };
      shader.vertexShader =
        'attribute vec3 reflectionWave; varying vec3 vWave;\n' +
        shader.vertexShader.replace(
          '#include <begin_vertex>',
          '#include <begin_vertex>\nvWave = reflectionWave;',
        );
      shader.fragmentShader =
        'uniform sampler2D tidalImage; uniform vec2 tidalViewport; varying vec3 vWave;\n' +
        shader.fragmentShader.replace(
          '#include <color_fragment>',
          `
        #include <color_fragment>
        vec2 screen = gl_FragCoord.xy / tidalViewport;
        float chop = texture2D(map, vMapUv).r - 0.33;
        vec2 offset = vWave.xy * (1.0 + chop) + vec2(0.004,0.022)*chop;
        vec3 reflected = texture2D(tidalImage, vec2(screen.x,1.0-screen.y) + offset).rgb;
        diffuseColor.rgb = mix(diffuseColor.rgb,reflected,vWave.z);
      `,
        );
    };
  function draw(renderer) {
    renderer.getDrawingBufferSize(viewport);
    const ratio = Math.min(0.5, 640 / Math.max(viewport.x, viewport.y));
    target.setSize(Math.max(1, Math.round(viewport.x * ratio)), Math.max(1, Math.round(viewport.y * ratio)));
    const oldTarget = renderer.getRenderTarget(),
      planes = renderer.clippingPlanes;
    const visibility = excluded.map((m) => m.visible);
    try {
      for (const m of excluded) m.visible = false;
      renderer.clippingPlanes = clip;
      renderer.setRenderTarget(target);
      renderer.render(scene, camera);
    } finally {
      renderer.setRenderTarget(oldTarget);
      renderer.clippingPlanes = planes;
      excluded.forEach((m, i) => (m.visible = visibility[i]));
    }
  }
  return { camera, update, draw, dispose: () => target?.dispose() };
}
