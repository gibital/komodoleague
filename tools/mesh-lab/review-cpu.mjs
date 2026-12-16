// Canvas 2D only presents the finished pixels. Positions come from the actual
// morph targets and bone matrices, including when dragging or walking.
import { Matrix4, Mesh, Vector3 } from '../../mobile/node_modules/three/build/three.module.js';

function readTexture(mesh) {
  const source = mesh.material.map.image;
  const canvas = document.createElement('canvas');
  canvas.width = source.width;
  canvas.height = source.height;
  const context = canvas.getContext('2d', {willReadFrequently:true});
  if (!context) throw Error('Cannot read the skin texture in Canvas 2D.');
  context.drawImage(source, 0, 0);
  return context.getImageData(0, 0, canvas.width, canvas.height);
}

const stride = 7;
function project(mesh, camera, width, height, vertices) {
  const {normal, uv, skinWeight, skinIndex} = mesh.geometry.attributes;
  mesh.skeleton.update();
  const bones = mesh.skeleton.boneMatrices;
  const view = new Matrix4().multiplyMatrices(camera.matrixWorldInverse, mesh.matrixWorld)
    .multiply(mesh.bindMatrixInverse);
  const focal = camera.projectionMatrix.elements[5] * height / 2;
  const cx = (1-camera.projectionMatrix.elements[8])*width/2;
  const cy = (1+camera.projectionMatrix.elements[9])*height/2;
  const portrait = camera.userData.portrait;
  const point = new Vector3(), n = new Vector3();
  for (let i=0, k=0; i<normal.count; i++,k+=stride) {
    // Apply morph targets once, then skin positions and normals together
    // using the same cached palette Three.js supplies to the GPU.
    Mesh.prototype.getVertexPosition.call(mesh,i,point).applyMatrix4(mesh.bindMatrix);
    const px=point.x, py=point.y, pz=point.z;
    point.set(0,0,0);
    const x = normal.getX(i), y = normal.getY(i), z = normal.getZ(i);
    n.set(0,0,0);
    for (let j=0; j<4; j++) {
      const w = skinWeight.getComponent(i,j);
      if (!w) continue;
      const b = 16*skinIndex.getComponent(i,j);
      point.x += w*(bones[b]*px + bones[b+4]*py + bones[b+8]*pz + bones[b+12]);
      point.y += w*(bones[b+1]*px + bones[b+5]*py + bones[b+9]*pz + bones[b+13]);
      point.z += w*(bones[b+2]*px + bones[b+6]*py + bones[b+10]*pz + bones[b+14]);
      n.x += w*(bones[b]*x + bones[b+4]*y + bones[b+8]*z);
      n.y += w*(bones[b+1]*x + bones[b+5]*y + bones[b+9]*z);
      n.z += w*(bones[b+2]*x + bones[b+6]*y + bones[b+10]*z);
    }
    point.applyMatrix4(view);
    const reciprocal = -1 / point.z;
    vertices[k] = cx + point.x * focal * reciprocal;
    vertices[k+1] = cy - point.y * focal * reciprocal;
    vertices[k+2] = reciprocal;
    vertices[k+3] = uv.getX(i)*reciprocal;
    vertices[k+4] = uv.getY(i)*reciprocal;

    n.normalize();
    const sun = Math.max(0, .54*n.x + .75*n.y + .4*n.z);
    const rim = Math.max(0, -.37*n.x + .46*n.y - .8*n.z);
    const facing = Math.abs(n.transformDirection(view).z);
    if (portrait) {
      // A broad softbox above the muzzle and a second, grazing light
      // behind the neck. The portrait's sky determines its colour.
      const key = Math.max(0, .37*n.x + .76*n.y + .53*n.z);
      const edge = Math.max(0, -.75*n.x + .65*n.y);
      vertices[k+5] = .56 + .8*key + .08*facing;
      vertices[k+6] = 165*edge*edge*(1-facing) + 32*key**12 + 14*facing**3;
      continue;
    }
    vertices[k+5] = .56 + .68*sun + .12*facing;
    vertices[k+6] = rim * (1-facing) * 85 + (camera.userData.rim ?? 0) * (1-facing)**2 * (24 + 72*sun);
  }
}

export function rasterize(mesh, camera, texture, image, depth, vertices, preserve = false) {
  const {width, height, data} = image;
  const {width:tw, height:th, data:skin} = texture;
  const ix = mesh.geometry.index.array, v = vertices;
  const tint = mesh.material.vertexColors && mesh.geometry.attributes.color?.array;
  const sky = camera.userData.portrait ?? [.55,.86,1];
  project(mesh, camera, width, height, v);
  if (!preserve) {data.fill(0);depth.fill(0);}
  for (let i=0; i<ix.length; i+=3) {
    const a = stride*ix[i], b = stride*ix[i+1], c = stride*ix[i+2];
    const ax=v[a], ay=v[a+1], bx=v[b], by=v[b+1], cx=v[c], cy=v[c+1];
    const area = (bx-ax)*(cy-ay) - (by-ay)*(cx-ax);
    if (!area || v[a+2]<=0 || v[b+2]<=0 || v[c+2]<=0) continue;
    const left = Math.max(0, Math.floor(Math.min(ax,bx,cx)));
    const right = Math.min(width-1, Math.floor(Math.max(ax,bx,cx)));
    const top = Math.max(0, Math.floor(Math.min(ay,by,cy)));
    const bottom = Math.min(height-1, Math.floor(Math.max(ay,by,cy)));
    for (let y=top; y<=bottom; y++) {
      for (let x=left; x<=right; x++) {
        const dx=x+.5-ax, dy=y+.5-ay;
        const B = (dx*(cy-ay)-dy*(cx-ax))/area;
        const C = (dy*(bx-ax)-dx*(by-ay))/area;
        const A = 1-B-C;
        if (A<0 || B<0 || C<0) continue;
        const z = A*v[a+2]+B*v[b+2]+C*v[c+2], p=y*width+x;
        if (depth[p]>=z) continue;
        depth[p]=z;
        const u = (A*v[a+3]+B*v[b+3]+C*v[c+3])/z;
        const t = (A*v[a+4]+B*v[b+4]+C*v[c+4])/z;
        const texel = 4*(Math.floor((t-Math.floor(t))*th)*tw + Math.floor((u-Math.floor(u))*tw));
        const light=A*v[a+5]+B*v[b+5]+C*v[c+5], rim=A*v[a+6]+B*v[b+6]+C*v[c+6];
        data[4*p]   = skin[texel]*light*1.04 + sky[0]*rim;
        data[4*p+1] = skin[texel+1]*light + sky[1]*rim;
        data[4*p+2] = skin[texel+2]*light*.96 + sky[2]*rim;
        if (tint) for (let k=0;k<3;k++) {
          const gain=A*tint[3*ix[i]+k]+B*tint[3*ix[i+1]+k]+C*tint[3*ix[i+2]+k];
          data[4*p+k]*=Math.sqrt(gain);
        }
        data[4*p+3] = 255;
      }
    }
  }
}

// Independent depth buffers avoid z-fighting between neighboring ages.
// Coverage is binary within each layer. Blend in premultiplied alpha.
export function blendLayers(a, b, weight) {
  for (let i=0; i<a.length; i+=4) {
    if (a[i+3] && b[i+3]) {
      for (let k=i; k<i+3; k++) a[k] += weight*(b[k]-a[k]);
    } else if (b[i+3]) {
      a[i]=b[i]; a[i+1]=b[i+1]; a[i+2]=b[i+2]; a[i+3]=255*weight;
    } else if (a[i+3]) a[i+3]=255*(1-weight);
  }
}

export function cpuStudio(canvas) {
  const context = canvas.getContext('2d');
  if (!context) throw Error('Canvas 2D is unavailable.');
  const textures = new WeakMap();
  let images, depth, vertices = new Float32Array(0);
  return {
    resize(width,height) {
      canvas.width=width;
      canvas.height=height;
      depth = new Float32Array(width*height);
      images = [context.createImageData(width,height),context.createImageData(width,height)];
    },
    draw(i,rig,camera) {
      const {mesh,scene} = rig;
      scene.updateMatrixWorld(true);
      if (!textures.has(mesh)) textures.set(mesh,readTexture(mesh));
      const length = stride*mesh.geometry.attributes.position.count;
      if (vertices.length<length) vertices = new Float32Array(length);
      rasterize(mesh,camera,textures.get(mesh),images[i],depth,vertices);
    },
    finish(blend) {
      if (blend) blendLayers(images[0].data,images[1].data,blend);
      context.putImageData(images[0],0,0);
    },
  };
}
