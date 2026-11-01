const QUIET_MS = 350;
const SLICE_MS = 12;
const IDLE_MS = 800;
const INPUT = ['wheel', 'scroll', 'pointerdown', 'keydown', 'touchmove'];

let last = 0;
let armed = false;

const stamp = (): void => {
  last = performance.now();
};

function arm(): void {
  if (armed) return;
  armed = true;
  for (const name of INPUT) window.addEventListener(name, stamp, { capture: true, passive: true });
  window.addEventListener('pointermove', (e) => (e.buttons ? stamp() : undefined), { capture: true, passive: true });
}

export function calm(): Promise<void> {
  arm();
  return new Promise((resolve) => {
    const check = (): void => {
      const rest = last + QUIET_MS - performance.now();
      if (rest > 0) {
        window.setTimeout(check, rest);
        return;
      }
      if (typeof window.requestIdleCallback !== 'function') {
        window.setTimeout(resolve, SLICE_MS);
        return;
      }
      window.requestIdleCallback((d) => (d.didTimeout || d.timeRemaining() >= SLICE_MS ? resolve() : check()), { timeout: IDLE_MS });
    };
    check();
  });
}
