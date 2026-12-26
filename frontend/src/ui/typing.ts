import { onAndroid } from './android';

const FIELD = 'input:not([type="checkbox"], [type="radio"], [type="range"], [type="button"], [type="color"], [type="file"]), textarea, select, [contenteditable="true"]';

export function typingIn(within: Node): HTMLElement | null {
  const at = document.activeElement;
  return at instanceof HTMLElement && at.matches(FIELD) && within.contains(at) ? at : null;
}

/** The keyboard changes only the height, so a menu or list goes back beside its button then and closes for any other resize. */
export function onWindowResize(close: () => void, place: () => void): () => void {
  let wide = window.innerWidth;
  const resized = (): void => {
    const same = window.innerWidth === wide;
    wide = window.innerWidth;
    if (same && onAndroid()) place();
    else close();
  };
  window.addEventListener('resize', resized);
  return () => window.removeEventListener('resize', resized);
}

const PLACED = '.fc-cv-textedit, .fc-bc-editor, .fc-pv-text';
const EDGE = 8;

function settled(run: () => void): () => void {
  if (!onAndroid()) return () => undefined;
  let frame = 0;
  const later = (): void => {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(run);
    });
  };
  window.addEventListener('resize', later);
  return () => {
    cancelAnimationFrame(frame);
    window.removeEventListener('resize', later);
  };
}

/** A field that lies on a canvas follows the canvas, so the canvas moves until the field shows. */
export function panToField(field: HTMLElement, host: HTMLElement, pan: (dy: number) => void): () => void {
  return settled(() => {
    if (document.activeElement !== field) return;
    const f = field.getBoundingClientRect();
    const h = host.getBoundingClientRect();
    const dy = Math.max(h.top + EDGE - f.top, Math.min(0, h.bottom - EDGE - f.bottom));
    if (dy < 0 || f.top < h.top + EDGE) pan(dy);
  });
}

export function startTyping(): void {
  settled(() => {
    const at = typingIn(document);
    if (at && !at.matches(PLACED)) at.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  });
}
