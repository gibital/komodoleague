// Sample the actual textured surface in profile. Store triangle weights,
// not object-space offsets, so the two lids follow the changing skull.
import * as T from '../../mobile/node_modules/three/build/three.module.js';
import { scanFace, jawLine } from './stage-face.mjs';
const V = T.Vector3;
const { sin, cos, PI } = Math;
export function faceLandmarks(mesh, adult, texture) {
  const { position: p, uv } = mesh.geometry.attributes,
    ix = mesh.geometry.index.array;
  const rest = new Float32Array(15 * p.count);
  for (let i = 0; i < p.count; i++) {
    const k = i * 15;
    rest[k] = p.getX(i);
    rest[k + 1] = p.getY(i);
    rest[k + 2] = p.getZ(i);
    rest[k + 10] = uv.getX(i);
    rest[k + 11] = uv.getY(i);
  }
  const views = scanFace({ rest, model: { scene: adult.scene, baseColor: () => texture.data } });
  if (views.some((v) => !v.eye || v.eye.score < 25)) throw Error('Could not locate both eyes on this skin.');
  const mouthY = views.reduce((a, v) => a + 0.5 * (v.y0 - jawLine(v)[328] * 0.001), 0);
  const tipX = views[0].x0 + 0.34;
  const faceTriangles = [];
  for (let k = 0; k < ix.length; k += 3) if (p.getX(ix[k]) > tipX - 0.26) faceTriangles.push(k);
  const tmp = new V(),
    positions = new Map();
  function vertex(i) {
    let point = positions.get(i);
    if (!point) {
      point = new V();
      positions.set(i, point);
    }
    return point;
  }
  function anchor(x, y, sign) {
    let closest = -Infinity,
      hit;
    for (const k of faceTriangles) {
      const i = ix[k],
        j = ix[k + 1],
        l = ix[k + 2];
      const ax = p.getX(i),
        ay = p.getY(i),
        bx = p.getX(j),
        by = p.getY(j),
        cx = p.getX(l),
        cy = p.getY(l);
      if (
        x < Math.min(ax, bx, cx) ||
        x > Math.max(ax, bx, cx) ||
        y < Math.min(ay, by, cy) ||
        y > Math.max(ay, by, cy)
      )
        continue;
      const det = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
      if (Math.abs(det) < 1e-12) continue;
      const b = ((x - ax) * (cy - ay) - (y - ay) * (cx - ax)) / det,
        c = ((y - ay) * (bx - ax) - (x - ax) * (by - ay)) / det,
        a = 1 - b - c;
      const z = sign * (a * p.getZ(i) + b * p.getZ(j) + c * p.getZ(l));
      if (Math.min(a, b, c) < -1e-6 || z < closest) continue;
      closest = z;
      hit = { i, j, l, a, b, c };
    }
    if (!hit) throw Error('Face anchor outside the skull.');
    const { i, j, l, a, b, c } = hit;
    const va = vertex(i),
      vb = vertex(j),
      vc = vertex(l),
      result = new V();
    return () => result.copy(va).multiplyScalar(a).addScaledVector(vb, b).addScaledVector(vc, c);
  }
  function track() {
    for (const [i, v] of positions) mesh.getVertexPosition(i, v);
  }
  return { views, mouthY, tipX, tmp, anchor, track };
}

export function expressions({ mesh, scene }, adult, texture) {
  const { views, mouthY, tipX, tmp, anchor, track } = faceLandmarks(mesh, adult, texture);
  const surfaces = [];
  function surface(rows, cols, color) {
    const g = new T.PlaneGeometry(1, 1, cols - 1, rows - 1);
    const pixels = new T.BufferAttribute(new Float32Array(rows * cols * 3), 3);
    g.setAttribute('color', pixels);
    const mat = new T.MeshStandardMaterial({ vertexColors: true, side: T.DoubleSide, roughness: 0.57 });
    const obj = new T.Mesh(g, mat);
    obj.frustumCulled = false;
    for (let i = 0; i < rows * cols; i++) {
      const tone = new T.Color(color(Math.floor(i / cols), i % cols));
      pixels.setXYZ(i, tone.r, tone.g, tone.b);
    }
    scene.add(obj);
    surfaces.push(obj);
    return (amount, fn) => {
      obj.visible = amount > 0.018;
      if (!obj.visible) return;
      const attr = g.attributes.position;
      for (let i = 0; i < attr.count; i++) {
        const point = fn(Math.floor(i / cols), i % cols);
        attr.setXYZ(i, point.x, point.y, point.z);
      }
      attr.needsUpdate = true;
      g.computeVertexNormals();
    };
  }
  const lids = views.map(({ eye, x0, y0, side }) => {
    const cx = x0 + eye.x * 0.001,
      cy = y0 - eye.y * 0.001;
    const samples = Array.from({ length: 21 }, (_, u) => {
      const x = u / 10 - 1,
        yRadius = 0.0155 * Math.sqrt(Math.max(0.005, 1 - x * x));
      return Array.from({ length: 17 }, (_, v) => anchor(cx + 0.02 * x, cy + (v / 8 - 1) * yRadius, side));
    });
    const center = samples[10][8];
    const along = new V(),
      normal = new V();
    const halves = [1, -1].map((dir) => {
      const draw = surface(9, 21, (row, u) => {
        const k = 0.73 + 0.31 * cos(1.5 * u + row * 2) ** 2 + 0.12 * dir - (0.29 * row) / 8;
        return row === 8 ? 0x211b16 : new T.Color(0x886b4d).multiplyScalar(k);
      });
      return (amount) =>
        draw(amount, (row, u) => {
          const t = 8 + dir * (8 - row * amount);
          const k = Math.min(15, Math.floor(t));
          return tmp
            .lerpVectors(samples[u][k](), samples[u][k + 1](), t - k)
            .addScaledVector(normal, 0.0007 + 0.00065 * sin((row * PI) / 8));
        });
    });
    return {
      center,
      draw(amount) {
        normal
          .subVectors(samples[17][8](), samples[3][8]())
          .cross(along.subVectors(samples[10][14](), samples[10][2]()))
          .normalize()
          .multiplyScalar(side);
        halves.forEach((fn) => fn(amount));
      },
    };
  });
  const midline = (x) => {
    const a = anchor(x, mouthY, -1),
      b = anchor(x, mouthY, 1);
    return () => new V().lerpVectors(a(), b(), 0.5);
  };
  const lip = midline(tipX - 0.015),
    base = midline(tipX - 0.085);
  const tubes = [0, -1, 1].map((side) => {
    const draw = surface(16, 9, (i, j) => (j < 5 ? 0xc48e9d : 0x8b5465));
    return (f, origin, forward, across, up) => {
      const span = 0.208 * f.scent;
      draw(f.scent, (i, j) => {
        const t = side ? 0.64 + (0.36 * i) / 15 : (0.65 * i) / 15;
        const flare = side * (i / 15) ** 1.2;
        const r = (side ? 0.0034 * (1 - i / 16) : 0.007 - 0.0028 * t) * Math.min(1, 3 * f.scent);
        const a = (j * PI) / 4;
        return tmp
          .copy(origin)
          .addScaledVector(forward, t * span)
          .addScaledVector(across, r * cos(a) + f.scent * (flare * 0.032 + 0.012 * t * t * sin(f.time * 19)))
          .addScaledVector(
            up,
            r * sin(a) * 0.74 + flare * 0.009 + f.scent * t * (0.022 * sin(f.time * 25 - 4 * t) - 0.027 * t),
          );
      });
    };
  });
  function update(f) {
    track();
    for (const lid of lids) lid.draw(f.blink);
    const origin = lip(),
      forward = origin.clone().sub(base()).normalize();
    const across = new V().subVectors(lids[1].center(), lids[0].center()).normalize();
    const up = new V().crossVectors(across, forward).normalize();
    for (const draw of tubes) draw(f, origin, forward, across, up);
    return new V().lerpVectors(lids[0].center(), lids[1].center(), 0.5);
  }
  return { update, surfaces };
}
