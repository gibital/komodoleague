// Presentation-only frame scheduling for the authored creature. Profile
// changes can arrive every animation frame, so redraw requests must coalesce
// without restarting the idle-animation clock.
export function createCreatureRenderLoop(options: {
 requestFrame: (callback: (time: number) => void) => number;
 cancelFrame: (id: number) => void;
 canRender: () => boolean;
 reducedMotion: () => boolean;
 draw: (deltaSeconds: number) => void;
}) {
 let frame: number | null = null, last: number | null = null, disposed = false;
 const tick = (time: number) => {
  frame = null;
  if (disposed || !options.canRender()) { last = null; return; }
  const reduced = options.reducedMotion();
  const delta = reduced || last === null ? 0 : Math.min(0.1, Math.max(0, (time - last) / 1000));
  last = time;
  options.draw(delta);
  if (!disposed && options.canRender() && !options.reducedMotion() && frame === null) frame = options.requestFrame(tick);
 };
 return {
  requestDraw() {
   if (disposed) return;
   if (!options.canRender()) {
    if (frame !== null) options.cancelFrame(frame);
    frame = null; last = null;
   } else if (frame === null) frame = options.requestFrame(tick);
  },
  resetClock() { last = null; },
  dispose() { if (disposed) return; disposed = true; if (frame !== null) options.cancelFrame(frame); frame = null; last = null; },
 };
}
