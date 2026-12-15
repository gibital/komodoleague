import * as T from '../../mobile/node_modules/three/build/three.module.js';

// The same tip displacement runs in the visible and shadow passes. Only
// the remote tree line gets the full gust, leaving the egg sight lines clear.
const breeze = `
  float gust = windTime * 1.3 - dot(position.xz, east) * .73;
  float flutter = sin(gust * 1.75 + position.z * 1.3);
  float farBank = smoothstep(5.5, 10., -dot(position.xz, vec2(-east.y, east.x)));
  float bend = flex * (.049 + .057 * farBank);
  transformed.xz += east * bend * (sin(gust) + .34 * flutter);
  transformed.y += bend * .28 * flutter;
`;
const uniforms = `
  uniform float windTime;
  uniform vec2 east;
  uniform vec2 raySlope;
`;

// Project a broken overhead canopy along the light ray. With the same
// coordinates on all surfaces, patches of light cross leaves, eggs and dirt.
const sunlight = `
  vec2 p = vSunPatch;
  float branches = sin(p.x * 1.34 + sin(p.y * 1.83)) + cos(p.y * 1.63 + sin(p.x * 1.45));
  float gaps = sin(dot(p, vec2(4.1, 3.3))) * cos(dot(p, vec2(-2.2, 5.5)));
  float beam = smoothstep(-.64, 1.04, branches + .85 * gaps);
  reflectedLight.directDiffuse *= .19 + .95 * beam;
  reflectedLight.directSpecular *= .19 + .95 * beam;
`;

export function morning(world) {
  const windTime = { value: 0 };
  const east = { value: new T.Vector2() };
  const raySlope = { value: new T.Vector2() };
  function shaderFor(plant, depth) {
    return (shader) => {
      Object.assign(shader.uniforms, { windTime, east, raySlope });
      shader.vertexShader =
        uniforms +
        (plant ? 'attribute float flex;\n' : '') +
        shader.vertexShader.replace(
          '#include <begin_vertex>',
          '#include <begin_vertex>\n' + (plant ? breeze : ''),
        );
      if (depth) return;
      const varying = 'varying vec2 vSunPatch;\n';
      shader.vertexShader =
        varying +
        shader.vertexShader.replace(
          '#include <project_vertex>',
          `
        #include <project_vertex>
        vec3 at = (modelMatrix * vec4(transformed, 1.)).xyz;
        vSunPatch = at.xz - at.y * raySlope - east * (.35 * sin(windTime * .49) + .13 * sin(windTime * 1.07 + at.z));
      `,
        );
      shader.fragmentShader =
        varying +
        shader.fragmentShader.replace(
          '#include <lights_fragment_end>',
          '#include <lights_fragment_end>\n' + sunlight,
        );
      // Thin leaves transmit some backlight. Use the shadowed light colour,
      // so a frond under another leaf doesn't glow through it.
      if (plant)
        shader.fragmentShader = shader.fragmentShader.replace(
          '#include <lights_lambert_pars_fragment>',
          T.ShaderChunk.lights_lambert_pars_fragment.replace(
            'vec3 irradiance = dotNL * directLight.color;',
            `
          float through = max(0., -dot(geometryNormal, directLight.direction));
          vec3 irradiance = (vec3(dotNL) + through * vec3(.94, .72, .28)) * directLight.color;
        `,
          ),
        );
    };
  }
  for (const mesh of world.scene.children) {
    if (!mesh.isMesh) continue;
    const plant = mesh === world.foliage || mesh === world.leaves;
    if (plant) {
      mesh.customDepthMaterial = new T.MeshDepthMaterial({ depthPacking: T.RGBADepthPacking });
      mesh.customDepthMaterial.onBeforeCompile = shaderFor(true, true);
    }
    mesh.material.onBeforeCompile = shaderFor(plant, false);
    mesh.material.customProgramCacheKey = () => (plant ? 'breeze' : 'sun');
  }
  return {
    windTime,
    align(camera) {
      // The mobile camera faces along X. Anchor the sunrise to the upper
      // left of the picture even when the viewing direction changes.
      const right = new T.Vector3(1, 0, 0).applyQuaternion(camera.quaternion);
      east.value.set(right.x, right.z);
      const { x, y } = east.value;
      const sun = world.sun;
      sun.position.set(-12 * x + 7 * y, 9, -12 * y - 7 * x);
      raySlope.value.set(sun.position.x, sun.position.z).divideScalar(sun.position.y);
    },
  };
}
