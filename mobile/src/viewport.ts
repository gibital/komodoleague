// Window coordinates avoid depending on where a preview sits in nested cards.
export function intersectsWindow(y: number, height: number, windowHeight: number): boolean {
  return [y, height, windowHeight].every(Number.isFinite) && height > 0 && windowHeight > 0 && y < windowHeight && y + height > 0;
}

// Avoid creating an expensive native drawing surface for a thin sliver at an
// edge of the screen. Smaller views can still become visible in full.
export function substantiallyIntersectsWindow(y:number,height:number,windowHeight:number):boolean {
  if(!intersectsWindow(y,height,windowHeight))return false;
  const overlap=Math.min(y+height,windowHeight)-Math.max(y,0);
  return overlap>=Math.min(80,height/2,windowHeight/2);
}

export function createScrollSignal() {
  const listeners = new Set<() => void>();
  return {
    subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; },
    notify() { for (const listener of listeners) listener(); },
  };
}
