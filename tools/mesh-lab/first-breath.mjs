import * as T from '../../mobile/node_modules/three/build/three.module.js';
import { random, shell } from './clearing-world.mjs';
import { behaviour } from './habitat-motion.mjs';

const ease = (time, a, b) => T.MathUtils.smoothstep(time, a, b);
const up = new T.Vector3(0, 1, 0);
export const duration = 6;

// Partition the actual auction shell. Every triangle belongs to exactly one
// piece, so the intact shell has the same silhouette, normals and markings.
export function fracture(geometry, seed) {
  const rng = random(seed);
  const { position } = geometry.attributes;
  const groups = Array.from({length: 23}, (_, i) => ({
    axis: new T.Vector3().setFromSphericalCoords(1, Math.acos(1 - (i + .5) * 2 / 23), i * 2.4 + .4 * rng()),
    indices: [],
  }));
  const center = new T.Vector3(), v = new T.Vector3(), ix = geometry.index.array;
  for (let i = 0; i < ix.length; i += 3) {
    center.setScalar(0);
    for (let j = 0; j < 3; j++) center.add(v.fromBufferAttribute(position, ix[i+j]));
    center.normalize();
    const best = groups.reduce((a,b) => a.axis.dot(center) > b.axis.dot(center) ? a : b);
    best.indices.push(ix[i], ix[i+1], ix[i+2]);
  }
  return groups;
}

export function firstBreath(scene, track, texture, birth) {
  const rng = random(birth.name);
  const base = track.route(0);
  const origin = new T.Vector3(base.x, base.y + .068, base.z);
  const group = new T.Group();
  scene.add(group);
  const rx = .059 + rng() * .008, ry = .078 + rng() * .009;
  const egg = shell({ ...base, rx, ry, id: birth.id, name: birth.name,
    lean: (rng() - .5) * .65, twist: rng() * .5 - .25 }, texture, false);
  const material = egg.material;
  material.side = T.DoubleSide;
  material.bumpScale = .00065;
  const pieces = fracture(egg.geometry, birth.name).map(({indices, axis}) => {
    const geometry = new T.BufferGeometry();
    for (const [name, attr] of Object.entries(egg.geometry.attributes)) geometry.setAttribute(name, attr);
    geometry.setIndex(indices);
    const part = new T.Mesh(geometry, material);
    part.castShadow = part.receiveShadow = true;
    group.add(part);
    const dir = axis.applyQuaternion(egg.quaternion);
    const spin = new T.Vector3(rng() - .5, rng() - .5, rng() - .5).normalize();
    const end = origin.clone().addScaledVector(dir, .12 + .14 * rng());
    end.y = track.bed(end.x, end.z) + .004;
    return { part, dir, spin, end, speed: .44 + .3 * rng(), delay: rng() * .1 };
  });
  const heart = new T.Mesh(new T.SphereGeometry(1,32,24), new T.MeshBasicMaterial({color:0xffe499}));
  heart.position.copy(origin);
  heart.quaternion.copy(egg.quaternion);
  heart.scale.set(rx * .84, ry * .88, rx * .84);
  group.add(heart);
  const colors = birth.colors.map(c => new T.Color(c));
  const light = new T.PointLight(0xffb348, 0, .62);
  light.position.copy(origin).y += .04;
  group.add(light);
  const count = 110, dust = new T.BufferGeometry();
  const pos = new T.BufferAttribute(new Float32Array(count * 3), 3);
  const rgb = new T.BufferAttribute(new Float32Array(count * 3), 3);
  const seeds = Array.from({length:count}, (_,i) => {
    const c = colors[i % colors.length].clone().lerp(new T.Color(0xffdc91),.48);
    rgb.setXYZ(i,c.r,c.g,c.b);
    return [rng() - .5, rng(), rng() - .5];
  });
  dust.setAttribute('position',pos);
  dust.setAttribute('color',rgb);
  const motes = new T.Points(dust,new T.PointsMaterial({
    size:.003, vertexColors:true, transparent:true, blending:T.AdditiveBlending, depthWrite:false,
  }));
  motes.frustumCulled = false;
  group.add(motes);
  const motion = behaviour(track, () => .35);
  let scented = false;
  const turn = new T.Quaternion();
  return {
    pose(time, dt, scale) {
      const pose = motion.tick(time < 2.05 ? 0 : dt, scale);
      pose.rest = 1 - ease(time,2.08,2.92);
      pose.low = (1 - pose.rest) * (1 - ease(time,2.92,3.66));
      pose.blink = Math.max(1 - ease(time,2.6,3.16), ease(time,3.34,3.42)*(1-ease(time,3.5,3.65)));
      if (time > 3.65 && !scented) { motion.choose('Scent'); scented = true; }
      return pose;
    },
    motion,
    draw(t, camera, actor) {
      const breakAt = 1.94, burst = ease(t,1.92,2.36);
      const wobble = Math.sin(t*33) * (.013 + .067 * ease(t,.52,1.8)) * (1-burst);
      const pulse = [.23,.43,1.04,1.22,1.76].reduce((n,k)=>n+Math.exp(-((t-k)**2)/.004),0);
      const crack = ease(t,.68,1.86);
      actor.visible = t >= 2.06;
      // The first glimpse is a curled animal rising through the broken shell.
      if (actor.visible && t < 2.46) {
        actor.position.y -= .062 * (1-ease(t,2.06,2.46));
        actor.updateMatrixWorld(true);
      }
      heart.visible = t < 2.08;
      heart.material.color.set(0xffdc86).lerp(colors[Math.min(colors.length-1,Math.floor(t*1.6))],.56);
      group.visible = t < 4.55;
      light.intensity = .012 * pulse + .025 * crack * (1-burst) + .24 * Math.exp(-((t-2.07)**2)/.024);
      material.emissive.set(0xedac4c).multiplyScalar(.035*pulse + .025*crack);
      for (const { part, dir, spin, end, speed, delay } of pieces) {
        const f = T.MathUtils.clamp((t-breakAt-delay)/speed,0,1);
        part.position.copy(origin).lerp(end,f);
        part.position.y += f*(1-f)*speed*speed*.72;
        part.position.addScaledVector(dir,(1-f)*(.0004*pulse + crack*.003));
        part.quaternion.copy(egg.quaternion).premultiply(turn.setFromAxisAngle(up,wobble))
          .premultiply(turn.setFromAxisAngle(spin, f*4));
        part.scale.setScalar(1 - .87*f - .13*ease(t,3.45,4.5));
      }
      const a = Math.max(0,t-1.94);
      for(let i=0;i<count;i++) {
        const [x,y,z] = seeds[i];
        pos.setXYZ(i,origin.x+x*(.1+a*.34),origin.y + y*(.08+.44*a) - .055*a*a,origin.z+z*(.1+a*.34));
      }
      pos.needsUpdate = true;
      motes.material.opacity = ease(t,1.9,2.12)*(1-ease(t,2.55,4.42));
      const close = 1 - .48*ease(t,1.42,2.25) - .52*ease(t,2.26,4.85);
      if (close > 0) {
        const distance = Math.max(.458, .41/camera.aspect);
        const eye = new T.Vector3(.56,.27,.78).multiplyScalar(distance).add(origin);
        const q = new T.Quaternion().setFromRotationMatrix(new T.Matrix4().lookAt(eye,origin,up));
        camera.position.lerp(eye,close);
        camera.quaternion.slerp(q,close);
        camera.updateMatrixWorld();
      }
      birth.frame(t);
    },
    dispose() {
      group.removeFromParent();
      for (const {part} of pieces) part.geometry.dispose();
      egg.geometry.dispose();
      material.dispose();
      texture.dispose();
      heart.geometry.dispose();
      heart.material.dispose();
      motes.material.dispose();
      dust.dispose();
      light.dispose();
    },
  };
}
