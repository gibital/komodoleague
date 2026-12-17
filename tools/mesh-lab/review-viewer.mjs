import { behaviour } from './habitat-motion.mjs';
import {actionBar,habitatEngine,habitats} from './habitat-viewer.mjs';
import { atmosphere } from './clearing-sky.mjs';
export { mountArena } from './arena.mjs';
import { sharedSurface } from './shared-surface.mjs';
import { cpuStudio } from './review-cpu.mjs';
import * as T from '../../mobile/node_modules/three/build/three.module.js';
import { GLTFLoader } from '../../mobile/node_modules/three/examples/jsm/loaders/GLTFLoader.js';
import { applyLayer, drawAtScale, frameGrowth, growthAt, maxPercent, shareMotion } from './review-growth.mjs';

const landmarks = [[0, 'Hatchling'], [50, 'Juvenile'], [100, 'Adult'], [maxPercent, 'Limit']];
const poses = ['Still', 'Idle', 'Walk'];

async function loadRigs(name, current, room) {
  const script = document.createElement('script');
  const assets = await new Promise((resolve, reject) => {
    script.src = room ? '/models/' + name.toLowerCase() + '.js?room=' + encodeURIComponent(room)
      : 'build/' + name.toLowerCase() + '.js';
    script.onload = () => script.rigs ? resolve(script.rigs) : reject(Error('Missing rig data'));
    script.onerror = () => reject(Error('Missing local preview build'));
    document.head.append(script);
  }).finally(() => script.remove());
  const loader = new GLTFLoader();
  const rigs = [];
  for (const encoded of assets) {
    if (!current()) break;
    const raw = atob(encoded);
    const bytes = new Uint8Array(raw.length);
    for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
    const { scene, animations } = await loader.parseAsync(bytes.buffer, '');
    const mesh = scene.getObjectByProperty('isSkinnedMesh', true);
    mesh.frustumCulled = false;
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.material.normalScale.setScalar(.78);
    mesh.material.metalness = 0;
    if (mesh.material.map) mesh.material.map.anisotropy = 4;
    const mixer = new T.AnimationMixer(scene);
    const actions = animations.map(clip => mixer.clipAction(clip));
    rigs.push({scene,mesh,mixer,actions,animations});
  }
  if (script.surface && current()) {
    const bytes = Uint8Array.from(atob(script.surface),c=>c.charCodeAt(0));
    rigs.shared = sharedSurface(rigs,new Float32Array(bytes.buffer));
  }
  return rigs;
}

function webglStudio(canvas) {
  const renderer = new T.WebGLRenderer({canvas, alpha:true, antialias:true});
  renderer.debug.onShaderError = (gl,program,vertex,fragment) => {
    throw Error(gl.getProgramInfoLog(program) || gl.getShaderInfoLog(vertex) ||
      gl.getShaderInfoLog(fragment) || 'Shader compilation failed.');
  };
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = T.PCFSoftShadowMap;
  const scene = new T.Scene();
  const sun = new T.DirectionalLight(0xffe5ba, 3.3);
  sun.position.set(2.2, 3, 1.65);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024,1024);
  Object.assign(sun.shadow.camera, {left:-2.25,right:2.25,top:2.25,bottom:-2.25,near:.1,far:8});
  sun.shadow.camera.updateProjectionMatrix();
  sun.shadow.normalBias = .003;
  sun.shadow.bias = -.0002;
  const edge = new T.DirectionalLight(0xadeafa, 3.2);
  edge.position.set(-1, 1.2, -2.1);
  const fill = new T.DirectionalLight(0xffedd7, .7);
  const floor = new T.Mesh(new T.PlaneGeometry(16,16), new T.ShadowMaterial({opacity:.5}));
  floor.rotation.x = -Math.PI/2;
  floor.position.y = -.002;
  floor.receiveShadow = true;
  scene.add(floor, sun, edge, fill, new T.HemisphereLight(0xfff8ed, 0xbfb9af, 1.25));


  // Render each warped surface with its own depth buffer. Mixing opaque
  // meshes in one pass causes flicker when their triangles intersect.
  const targets = [0,1].map(() => new T.WebGLRenderTarget(1,1, {samples:2}));
  const output = new T.Scene();
  const ortho = new T.OrthographicCamera(-1,1,1,-1,0,2);
  const uniforms = {
    a:{value:targets[0].texture}, b:{value:targets[1].texture}, weight:{value:0},
  };
  const composite = new T.ShaderMaterial({
    uniforms, depthTest:false, depthWrite:false,
    vertexShader:`
      varying vec2 coords;
      void main(){ coords=uv; gl_Position=vec4(position.xy,0.,1.); }
    `,
    fragmentShader:`
      uniform sampler2D a,b;
      uniform float weight;
      varying vec2 coords;
      void main(){
        vec4 color=mix(texture2D(a,coords),texture2D(b,coords),weight);
        gl_FragColor=vec4(color.rgb/max(.001,color.a),color.a);
        #include <colorspace_fragment>
        gl_FragColor.rgb*=gl_FragColor.a;
      }
    `,
  });
  output.add(new T.Mesh(new T.PlaneGeometry(2,2), composite));
  let active;
  return {
    resize(width,height) {
      renderer.setSize(width,height,false);
      targets.forEach(target => target.setSize(width,height));
    },
    draw(i,rig,camera) {
      if (active !== rig.scene) {
        if (active) scene.remove(active);
        scene.add(active = rig.scene);
      }
      fill.position.copy(camera.position);
      renderer.setRenderTarget(targets[i]);
      renderer.render(scene,camera);
    },
    finish(blend) {
      uniforms.b.value = targets[blend ? 1 : 0].texture;
      uniforms.weight.value = blend;
      renderer.setRenderTarget(null);
      renderer.render(output,ortho);
    },
    lost() { return renderer.getContext().isContextLost(); },
    dispose() {
      targets.forEach(target => target.dispose());
      sun.shadow.dispose();
      floor.geometry.dispose();
      floor.material.dispose();
      output.children[0].geometry.dispose();
      composite.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
    },
  };
}

function studio(canvas, rigs, engine, software) {
  const camera = new T.PerspectiveCamera(27, 1, .05, 26);
  let mode, previousWidth, previousHeight;
  return (state) => {
    const {clientWidth:w,clientHeight:h} = canvas;
    if (!w || !h) return;
    const ratio = Math.min(devicePixelRatio || 1, 1.75, (software ? 960 : 1550) / w);
    const width = Math.round(w*ratio),height = Math.round(h*ratio);
    if (previousWidth !== width || previousHeight !== height) {
      engine.resize(width,height);
      previousWidth = width;
      previousHeight = height;
    }
    const growth = growthAt(state.percent);
    const {scale,blend,layers} = growth;
    const reference = frameGrowth(camera,growth,state,width,height);
    canvas.parentElement.style.setProperty('--reference', reference/width*100+'%');
    const draw = (i,rig) => drawAtScale(rig,scale,()=>engine.draw(i,rig,camera));
    if (mode !== state.mode) {
      mode = state.mode;
      for (const {mixer,actions} of rigs) {
        mixer.stopAllAction();
        if (mode !== 'Still') actions.find(action => action.getClip().name === mode).play();
      }
    }
    if (state.shared) {
      if (!rigs.shared) throw Error('Shared skin missing. Rebuild the review assets.');
      rigs.shared.pose(state.percent,state.mode,state.time);
      draw(0,rigs.shared);
      engine.finish(0);
      return;
    }
    for (const layer of layers) {
      const rig = rigs[layer.age];
      rig.mixer.setTime(state.time);
      applyLayer(rig.mesh,layer,mode);
    }
    const restore = layers.length === 2 && mode !== 'Still'
      ? shareMotion(rigs[layers[0].age].mesh,rigs[layers[1].age].mesh,layers[0].next)
      : null;
    try {
      layers.forEach((layer,i)=>draw(i,rigs[layer.age]));
      engine.finish(blend);
    } finally {
      restore?.();
    }
  };
}

// Keep only the last two offscreen previews warm. A long scroll through the
// catalog would otherwise keep dozens of decoded textures and GL contexts.
const offscreen = new Set();
export function mount(panel, live) {
  const name = panel.dataset.rig;
  const find = selector => panel.querySelector(selector);
  let canvas = find('canvas');
  const habitat = live && habitats.get(name);
  const sky = live && !habitat && find('.habitat-sky');
  if (habitat) {
    panel.dataset.habitat = habitat.folder;
    const label = find('.live-info .label');
    if (label) label.textContent = habitat.title + ' · ' + habitat.subtitle;
  }
  let weather, lastSky = -Infinity;
  function paintSky(now) {
    if (!sky || !sky.clientWidth || !sky.clientHeight) return;
    const width = sky.clientWidth, height = sky.clientHeight;
    if (sky.width !== width || sky.height !== height) {
      sky.width = width;
      sky.height = height;
      lastSky = -Infinity;
    }
    if (now - lastSky < 80) return;
    weather ??= atmosphere(sky);
    weather(state.mode === 'Still' ? 0 : now/1000, width, height / .4);
    lastSky = now;
  }
  const slider = find('input'), status = find('.rig-status');
  const play = find('.rig-play');
  const view = habitat?.view ?? {yaw:.64,pitch:.17,zoom:1};
  const state = {...view, percent:0,time:0,mode:matchMedia('(prefers-reduced-motion: reduce)').matches ? 'Still' : 'Idle'};
  const pilot = !!live || panel.dataset.surface === 'true';
  const method = find('.rig-method');
  state.shared = pilot;
  if (method) method.hidden = !pilot;
  for (const button of method?.querySelectorAll('button') ?? []) {
    button.onclick = () => {
      state.shared = button.dataset.method === 'shared';
      seek(state.percent);
    };
  }
  const marks = find('.rig-marks');
  if (!live) for (const [value,label] of landmarks) {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = label;
    button.title = value + '%';
    button.onclick = () => seek(value);
    marks.append(button);
  }
  if(habitat){
    if (live.preview) {
      state.motion=actionBar(find('fieldset'),state.mode==='Still',pause=>{
        state.mode=pause?'Still':'Idle';last=0;request();
      },habitat.track);
      find('.rig-hint').textContent='Drag to orbit '+habitat.title+'. Zoom in to follow the head. Scent triggers a tongue flick.';
    } else {
      state.motion = behaviour(habitat.track);
      if (state.mode === 'Still') state.motion.choose('Pause');
    }
    const portrait=document.createElement('button');
    portrait.type='button';
    portrait.textContent='Face';
    portrait.onclick=()=>{Object.assign(state,{zoom:3,yaw:.58,pitch:.12});request()};
    find('.rig-camera').prepend(portrait);
  } else if (!live) {
    const motion = find('.rig-motion');
    for (const mode of poses) motion.add(new Option(mode,mode));
    motion.value = state.mode;
    motion.onchange = () => {state.mode = motion.value;state.time = 0;request();};
  }
  let render, started = false, visible = false, pending = 0, last = 0, playing = false;
  function update() {
    if (live) {
      if(live.preview){
        slider.value=state.percent;
        for(const b of panel.querySelectorAll('[data-age]'))b.setAttribute('aria-pressed',String(+b.dataset.age===state.percent));
      }
      find('output').textContent = state.percent.toFixed(1)+'%';
      find('.rig-length').textContent = growthAt(state.percent).meters.toFixed(2)+' m';
      return;
    }
    slider.max = maxPercent;
    for (const b of method.querySelectorAll('button'))
      b.setAttribute('aria-pressed',String((b.dataset.method === 'shared') === state.shared));
    if (pilot) find('fieldset p').textContent = state.shared
      ? (state.percent>100&&rigs?.shared?.guard.gain===0
        ? 'Size continues to grow. Adult proportions are held to prevent distortion.'
        : 'One continuous skin. The camera pulls back as your Komodo grows.')
      : 'Original age meshes. Switch to Shared skin to compare at this angle and age.';
    slider.value = state.percent;
    const percent = Number(state.percent.toFixed(1))+'%';
    const label = landmarks.find(([v])=>v===state.percent)?.[1] ??
      (state.percent < 50 ? 'Growing to juvenile' : state.percent < 100 ? 'Growing to adult' : 'Beyond adult');
    const length = growthAt(state.percent).meters.toFixed(2)+' m';
    find('.rig-length').textContent = length;
    find('output').textContent = percent;
    find('.rig-age').textContent = label;
    slider.setAttribute('aria-valuetext',label+' · '+percent+' · '+length);
    [...marks.children].forEach((b,i)=>b.setAttribute('aria-pressed',String(landmarks[i][0]===state.percent)));
    play.textContent = playing ? 'Pause growth' : state.percent === Number(slider.max) ? 'Replay growth' : 'Play growth';
  }
  function seek(value) {
    playing = false;
    state.percent = value;
    update();
    request();
  }
  function request() {
    if (visible && render && !pending && !document.hidden) pending = requestAnimationFrame(frame);
  }
  function frame(now) {
    pending = 0;
    if (!visible || !render || document.hidden) return;
    if (software && last && now-last < 48 && state.mode !== 'Still') return request();
    const dt = last ? Math.min(.08, (now-last)/1000) : 0;
    last = now;
    state.dt=dt;
    state.time += dt;
    if (playing) {
      state.percent = Math.min(Number(slider.max),state.percent + dt * Number(slider.max) / 18);
      if (state.percent === Number(slider.max)) playing = false;
      update();
    }
    try {
      paintSky(now);
      render(state);
    } catch (error) {
      fail(error);
      return;
    }
    if (playing || opening || state.mode !== 'Still') request();
  }
  if (slider) slider.oninput = () => seek(slider.valueAsNumber);
  if (play) play.onclick = () => {
    if (state.percent === Number(slider.max)) state.percent = 0;
    playing = !playing;
    update();
    request();
  };
  find('.rig-reset').onclick = () => { Object.assign(state,view); request(); };
  for (const button of panel.querySelectorAll('[data-zoom]')) button.onclick = () => {
    state.zoom = T.MathUtils.clamp(state.zoom*Number(button.dataset.zoom),habitat ? .25 : .75,3);
    request();
  };
  let previousX, previousY;
  canvas.onpointerdown = e => {
    previousX = e.clientX;
    previousY = e.clientY;
    canvas.setPointerCapture(e.pointerId);
  };
  canvas.onpointermove = e => {
    if (!canvas.hasPointerCapture(e.pointerId)) return;
    state.yaw -= (e.clientX - previousX) * .009;
    state.pitch = T.MathUtils.clamp(state.pitch + (e.clientY - previousY) * .006,.025,1.2);
    previousX = e.clientX;
    previousY = e.clientY;
    request();
  };
  canvas.onkeydown = e => {
    const delta = {ArrowLeft:[-.1,0],ArrowRight:[.1,0],ArrowUp:[0,.05],ArrowDown:[0,-.05]}[e.key];
    if (!delta) return;
    e.preventDefault();
    state.yaw += delta[0];
    state.pitch = T.MathUtils.clamp(state.pitch+delta[1],.025,1.2);
    request();
  };
  const resize = new ResizeObserver(request);
  const notice = find('.rig-notice'), failure = find('.rig-failure'), info = find('.rig-info');
  const cpu = find('.rig-cpu'), retry = find('.rig-retry');
  const fieldset = find('fieldset'), controls = find('.rig-camera');
  let engine, rigs, software = false, diagnostic = '', phase;
  function showFailure(message) {
    const disabled = phase === 'WebGL 2 initialization' && /GL_RENDERER\s*=\s*Disabled/i.test(message);
    failure.textContent = disabled
      ? 'The browser has disabled graphics rendering. In Chrome, check graphics acceleration at chrome://settings/system and relaunch if you change it. See chrome://gpu for details.'
      : phase + ' failed. ' + message;
    const details = find('.rig-diagnostic');
    details.hidden = !disabled;
    details.querySelector('p').textContent = disabled ? message : '';
  }
  function fail(error) {
    stopIntro();
    console.error(name, phase, error);
    render = null;
    playing = false;
    if (fieldset) fieldset.disabled = true;
    controls.hidden = true;
    status.hidden = false;
    status.textContent = name + ' preview paused';
    notice.hidden = false;
    retry.disabled = cpu.disabled = false;
    cpu.hidden = phase === 'Rig loading';
    cpu.textContent = software ? 'Retry CPU renderer' : 'Use CPU renderer';
    retry.textContent = phase === 'Rig loading' ? 'Retry loading' : 'Retry WebGL 2';
    showFailure(diagnostic || error.message || String(error));
    info.textContent = phase === 'Rig loading' ? 'Check the local review build.' :
      software ? 'The software renderer could not draw this rig.' :
      'CPU rendering uses the same rigs with simpler lighting and slower playback.';
    update();
  }
  let generation = 0, opening = false;
  const birth = live?.birth;
  const finishIntro = state.finishIntro = () => {
    opening = false;
    birth?.finish();
  };
  function stopIntro() {
    engine?.stopIntro?.();
    finishIntro();
  }
  async function startIntro(current) {
    if (!birth || software || !habitat || opening) return;
    opening = true;
    birth.begin();
    try {
      const ready = await engine.startIntro(birth);
      if (current() && ready && opening) {
        Object.assign(state,view);
        last = 0;
        request();
      }
    } catch (error) {
      if (current()) { stopIntro(); birth.error(error); }
    }
  }
  if (birth) {
    birth.skip = () => { stopIntro(); request(); };
    birth.replay = () => {
      const current = generation;
      if (render && !software) startIntro(() => current === generation);
    };
  }
  function release() {
    stopIntro();
    generation++;
    started = false;
    render = null;
    resize.unobserve(canvas);
    engine?.dispose?.();
    engine = rigs = null;
    canvas.width = canvas.height = 1;
    if (fieldset) fieldset.disabled = true;
    controls.hidden = true;
    status.hidden = false;
    status.textContent = 'Preparing the 3D preview…';
  }
  async function load(useCPU) {
    const version = ++generation;
    const current = () => version === generation;
    started = true;
    software = useCPU;
    last = 0;
    render = null;
    diagnostic = '';
    if (fieldset) fieldset.disabled = true;
    controls.hidden = true;
    cpu.disabled = retry.disabled = true;
    status.hidden = false;
    status.textContent = 'Loading '+name+'…';
    phase = useCPU ? 'CPU rendering' : 'WebGL 2 initialization';
    try {
      resize.unobserve(canvas);
      if (engine) {
        engine.dispose?.();
        engine = null;
      }
      // A canvas can only use one context type. A fresh one also frees a
      // retry from listeners registered by a failed Three.js constructor.
      const fresh = canvas.cloneNode(false);
      for (const key of ['onpointerdown','onpointermove','onkeydown']) fresh[key] = canvas[key];
      canvas.replaceWith(fresh);
      canvas = fresh;
      resize.observe(canvas);
      if (!useCPU) {
        canvas.addEventListener('webglcontextcreationerror', event => {
          if (!current()) return;
          diagnostic = event.statusMessage || '';
          if (diagnostic && !notice.hidden) showFailure(diagnostic);
        });
        canvas.addEventListener('webglcontextlost', event => {
          if (!current()) return;
          phase = 'WebGL 2 rendering';
          fail(Error(event.statusMessage || 'Graphics context lost.'));
        });
      }
      engine = habitat ? habitatEngine(canvas,useCPU,live.room?'/':'../public/',habitat) : useCPU ? cpuStudio(canvas) : webglStudio(canvas);
      phase = 'Rig loading';
      const loaded = rigs ?? await loadRigs(name,current,live?.room);
      if (!current()) return;
      rigs = loaded;
      update();
      phase = useCPU ? 'CPU rendering' : 'WebGL 2 rendering';
      if (!useCPU && engine.lost()) throw Error('Graphics context lost while loading.');
      if(habitat){
        phase='Habitat loading';
        await engine.prepare(rigs,current);
        if(!current())return;
        phase=useCPU?'CPU rendering':'WebGL 2 rendering';
        state.dt=0;
      }
      if (birth && !birth.played && !useCPU && state.mode !== 'Still') {
        birth.played = true;
        await startIntro(current);
        if (!current()) return;
      }
      if (birth) birth.ready(!useCPU);
      render = habitat?engine.draw:studio(canvas,rigs,engine,useCPU);
      paintSky(performance.now());
      render(state);
      notice.hidden = !useCPU;
      if (useCPU) {
        info.textContent = 'CPU rendering active · Simpler lighting and slower playback.';
        cpu.hidden = true;
      }
      status.hidden = true;
      controls.hidden = false;
      if (fieldset) fieldset.disabled = false;
      retry.textContent = 'Retry WebGL 2';
      retry.disabled = false;
      request();
    } catch (error) {
      if (current()) fail(error);
    }
  }
  retry.onclick = () => load(phase === 'Rig loading' && software);
  cpu.onclick = () => load(true);
  const threshold = live && !live.preview ? .2 : 0;
  const observer = new IntersectionObserver(([entry])=>{
    visible = entry.isIntersecting && entry.intersectionRatio >= threshold;
    last = 0;
    if (visible) {
      offscreen.delete(release);
      if (!started) load(software);
      else request();
    } else if (started) {
      offscreen.add(release);
      if (offscreen.size > 2) {
        const oldest = offscreen.values().next().value;
        offscreen.delete(oldest);
        oldest();
      }
    }
  }, {threshold});
  observer.observe(threshold ? find('.rig-stage') : panel);
  document.addEventListener('visibilitychange',request);
  if(live?.preview) {
    slider.max=maxPercent;
    for(const b of panel.querySelectorAll('[data-age]'))b.onclick=()=>seek(Number(b.dataset.age));
  }
  seek(live?.growth ?? 0);
  return {
    grow(percent) {
      if (percent !== state.percent) seek(percent);
    },
    dispose() {
      visible = false;
      observer.disconnect();
      resize.disconnect();
      document.removeEventListener('visibilitychange',request);
      offscreen.delete(release);
      if (pending) cancelAnimationFrame(pending);
      release();
    },
  };
}
for (const panel of document.querySelectorAll('[data-rig]:not([data-live])')) mount(panel);

function habitatLink(name, label = name) {
  const link = document.createElement('a');
  link.href = name.toLowerCase() + '.html';
  link.title = habitats.get(name).subtitle;
  link.textContent = label;
  return link;
}
for (const nav of document.querySelectorAll('[data-habitat-links]')) {
  const regions = new Map();
  for (const [name, { title }] of habitats) {
    if (!regions.has(title)) {
      const row = document.createElement('div');
      const region = document.createElement('strong');
      region.textContent = title;
      row.append(region);
      nav.append(row);
      regions.set(title, row);
    }
    const link = habitatLink(name);
    if (link.pathname === location.pathname) link.setAttribute('aria-current', 'page');
    regions.get(title).append(link);
  }
}

for (const panel of document.querySelectorAll('[data-habitat-preview]')) {
  const slug = location.pathname.split('/').pop().split('.')[0];
  const [name, habitat] = [...habitats].find(([key]) => key.toLowerCase() === slug);
  panel.dataset.rig = name;
  const names = [...habitats.keys()];
  const i = names.indexOf(name);
  const prev = names.at(i - 1), next = names[(i + 1) % names.length];
  panel.querySelector('.habitat-tour').append(
    habitatLink(prev, '← ' + prev), (i + 1) + ' / ' + names.length, habitatLink(next, next + ' →'));
  panel.querySelector('.habitat-list summary').textContent = 'All ' + names.length + ' habitats';
  document.title = name + ' · ' + habitat.title + ' — Komodo League';
  panel.querySelector('h1').textContent = name;
  panel.querySelector('small').textContent = habitat.title + ' · ' + habitat.subtitle;
  panel.querySelector('canvas').setAttribute('aria-label', name + ' in ' + habitat.title + '. Drag or use the arrow keys to orbit the camera.');
  mount(panel, {preview:true, growth:100});
}
