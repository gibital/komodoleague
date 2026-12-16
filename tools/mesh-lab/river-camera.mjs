// Travel parallel to the banks, with the same compass bearing on every screen.
// Span is the vertical field in world units at the centre of the shot.
const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
export const flightPitch = 0.53;
export function overviewSpan(aspect) {
  return Math.max(70 / aspect, 30);
}
export function riverCamera(stage, controls, follow, signal, redraw) {
  const view = { x: 0, z: 0, zoom: 1, overview: false };
  const all = controls.querySelector('[data-camera=all]');
  const aspect = () => stage.clientWidth / stage.clientHeight;
  let previousView = null,
    pointer = null,
    fingers = null,
    dragged = false;
  const tracking = () => previousView !== null;

  function update() {
    follow.textContent = tracking() ? 'Back' : 'Follow';
    all.textContent = view.overview ? 'Explore' : 'View all';
    redraw(tracking());
  }
  function reset(overview) {
    previousView = null;
    Object.assign(view, { x: 0, z: 0, zoom: 1, overview });
    update();
  }
  function zoom(factor) {
    const min = 17 / overviewSpan(aspect());
    if (view.overview) view.zoom = min;
    view.zoom = clamp(view.zoom * factor, tracking() ? 0.45 : min, tracking() ? 2.2 : 5);
    view.overview = !tracking() && view.zoom === min;
    if (view.overview) view.x = view.z = 0;
    update();
  }
  function fly(dx, dy) {
    // In Follow, move relative to the animal without changing the heading.
    if (view.overview) {
      view.zoom = 17 / overviewSpan(aspect());
      view.overview = false;
    }
    const span = tracking() ? Math.max(2.8, 4.9 / aspect()) : 17;
    const units = span / (stage.clientHeight * view.zoom);
    view.x = clamp(view.x - dx * units, -28, 28);
    view.z = clamp(view.z - (dy * units) / Math.sin(tracking() ? 0.34 : flightPitch), -12, 12);
    update();
  }
  const listen = (target, type, fn, options) => target.addEventListener(type, fn, { signal, ...options });
  listen(follow, 'click', () => {
    if (tracking()) {
      Object.assign(view, previousView);
      previousView = null;
    } else {
      previousView = { ...view };
      Object.assign(view, { x: 0, z: 0, zoom: 1, overview: false });
    }
    update();
  });
  listen(controls, 'click', (e) => {
    const action = e.target.closest('button')?.dataset.camera;
    if (action === 'all') reset(!view.overview);
    if (action === 'in' || action === 'out') zoom(action === 'in' ? 1.32 : 1 / 1.32);
  });
  listen(stage, 'pointerdown', (e) => {
    if (e.pointerType === 'touch' || e.button !== 0) return;
    dragged = false;
    pointer = { id: e.pointerId, x: e.clientX, y: e.clientY };
    if (e.target === stage || e.target.classList.contains('arena-targets'))
      stage.focus({ preventScroll: true });
  });
  listen(stage, 'pointermove', (e) => {
    if (pointer?.id !== e.pointerId) return;
    const dx = e.clientX - pointer.x,
      dy = e.clientY - pointer.y;
    if (!dragged && Math.hypot(dx, dy) < 5) return;
    dragged = true;
    stage.setPointerCapture(e.pointerId);
    pointer.x = e.clientX;
    pointer.y = e.clientY;
    fly(dx, dy);
  });
  for (const event of ['pointerup', 'pointercancel', 'pointerleave', 'lostpointercapture']) {
    listen(stage, event, (e) => {
      if (pointer?.id === e.pointerId) pointer = null;
    });
  }

  // Leave the wheel, trackpad and single-finger scrolling entirely to the page.
  function gesture(e) {
    if (e.touches.length !== 2 || !e.cancelable) {
      fingers = null;
      return;
    }
    e.preventDefault();
    dragged = true;
    const [a, b] = e.touches;
    const next = {
      x: (a.clientX + b.clientX) / 2,
      y: (a.clientY + b.clientY) / 2,
      gap: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY),
    };
    if (fingers) {
      const dx = next.x - fingers.x,
        dy = next.y - fingers.y;
      if (dx || dy) fly(dx, dy);
      if (fingers.gap > 5 && next.gap !== fingers.gap) zoom(next.gap / fingers.gap);
    }
    fingers = next;
  }
  listen(
    stage,
    'touchstart',
    (e) => {
      dragged = false;
      gesture(e);
    },
    { passive: false },
  );
  listen(stage, 'touchmove', gesture, { passive: false });
  for (const type of ['touchend', 'touchcancel'])
    listen(stage, type, () => {
      fingers = null;
    });
  listen(
    stage,
    'click',
    (e) => {
      if (dragged && e.detail) e.stopPropagation();
      dragged = false;
    },
    { capture: true },
  );
  listen(stage, 'keydown', (e) => {
    if (e.target !== stage || e.ctrlKey || e.metaKey || e.altKey) return;
    const keys = { ArrowRight: [-52, 0], ArrowLeft: [52, 0], ArrowUp: [0, 52], ArrowDown: [0, -52] };
    if (keys[e.key]) fly(...keys[e.key]);
    else if (['+', '=', '-'].includes(e.key)) zoom(e.key === '-' ? 0.8 : 1.25);
    else if (e.key === 'Home') reset(true);
    else return;
    e.preventDefault();
  });
  follow.textContent = 'Follow';
  all.textContent = 'View all';
  return {
    view,
    get busy() {
      return !!(pointer || fingers);
    },
  };
}
