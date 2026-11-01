export type Disposer = () => void;

export const isMac = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);

export function el<T extends HTMLElement = HTMLElement>(html: string): T {
  const t = document.createElement('template');
  t.innerHTML = html.trim();
  return document.adoptNode(t.content.firstElementChild as T);
}

export function q<T extends Element = HTMLElement>(root: ParentNode, sel: string): T {
  const n = root.querySelector(sel);
  if (!n) throw new Error(`missing element: ${sel}`);
  return n as T;
}

export function setText(node: Element | null, text: string): void {
  if (node && node.textContent !== text) node.textContent = text;
}

export function setClass(node: Element | null, cls: string, on: boolean): void {
  if (node && node.classList.contains(cls) !== on) node.classList.toggle(cls, on);
}

export function setHidden(node: HTMLElement, hidden: boolean): void {
  if (node.hidden !== hidden) node.hidden = hidden;
}

export function setTitle(node: HTMLElement, title: string): void {
  if (node.title !== title) node.title = title;
}

export function setStyleVar(node: HTMLElement, name: string, value: string): void {
  if (node.style.getPropertyValue(name) !== value) node.style.setProperty(name, value);
}

export function setDisabled(node: HTMLButtonElement | HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement, disabled: boolean): void {
  if (node.disabled !== disabled) node.disabled = disabled;
}

export function setValue(node: HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement, value: string): void {
  if (node.value !== value && document.activeElement !== node) node.value = value;
}

export function setChecked(node: HTMLInputElement, on: boolean): void {
  if (node.checked !== on) node.checked = on;
}

export function setAttr(node: Element, name: string, value: string | null): void {
  if (value === null) {
    if (node.hasAttribute(name)) node.removeAttribute(name);
  } else if (node.getAttribute(name) !== value) {
    node.setAttribute(name, value);
  }
}

export function setHtml(node: Element, html: string, key: string): void {
  const n = node as HTMLElement;
  if (n.dataset.htmlKey === key) return;
  n.dataset.htmlKey = key;
  const t = document.createElement('template');
  t.innerHTML = html;
  n.replaceChildren(t.content);
}

export function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] ?? c);
}

export function reserve(node: HTMLElement, box: { width?: number; height?: number; minHeight?: number; aspect?: string }): void {
  if (box.width !== undefined) setStyleVar(node, 'width', `${box.width}px`);
  if (box.height !== undefined) setStyleVar(node, 'height', `${box.height}px`);
  if (box.minHeight !== undefined) setStyleVar(node, 'min-height', `${box.minHeight}px`);
  if (box.aspect) setStyleVar(node, 'aspect-ratio', box.aspect);
}

export function mountOnce(host: HTMLElement, html: string): void {
  if (host.childElementCount > 0) throw new Error('mountOnce: host already rendered; patch in place instead of rebuilding');
  host.innerHTML = html;
}

export function delayedIndicator(show: () => void, hide: () => void, delay = 300, minVisible = 250): Disposer {
  let shownAt = 0;
  let done = false;
  const timer = window.setTimeout(() => {
    if (done) return;
    shownAt = performance.now();
    show();
  }, delay);
  return () => {
    if (done) return;
    done = true;
    if (shownAt === 0) {
      window.clearTimeout(timer);
      return;
    }
    const remaining = Math.max(0, minVisible - (performance.now() - shownAt));
    window.setTimeout(hide, remaining);
  };
}

export function pendingClass(node: HTMLElement, cls = 'is-pending', opts: { delay?: number; min?: number } = {}): Disposer {
  return delayedIndicator(() => node.classList.add(cls), () => node.classList.remove(cls), opts.delay ?? 300, opts.min ?? 250);
}

export interface PatchListOptions<T> {
  key: (item: T) => string;
  create: (item: T) => HTMLElement;
  update: (node: HTMLElement, item: T) => void;
}

export function patchList<T>(container: HTMLElement, items: readonly T[], opts: PatchListOptions<T>): void {
  const keys = items.map((item) => opts.key(item));
  const wanted = new Set(keys);
  const byKey = new Map<string, HTMLElement>();
  for (const child of Array.from(container.children) as HTMLElement[]) {
    const k = child.dataset.key;
    if (k === undefined) continue;
    if (wanted.has(k)) byKey.set(k, child);
    else child.remove();
  }
  let cursor: Element | null = container.firstElementChild;
  items.forEach((item, i) => {
    const k = keys[i];
    let node = byKey.get(k);
    if (node) {
      opts.update(node, item);
    } else {
      node = opts.create(item);
      node.dataset.key = k;
    }
    if (node !== cursor) container.insertBefore(node, cursor);
    else cursor = cursor.nextElementSibling;
  });
}

export function swapMedia(img: HTMLImageElement, nextSrc: string): Promise<void> {
  if (img.getAttribute('src') === nextSrc) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const probe = new Image();
    probe.decoding = 'async';
    const swap = (): void => {
      img.src = nextSrc;
      resolve();
    };
    probe.onload = () => {
      if (typeof probe.decode === 'function') probe.decode().catch(() => undefined).then(swap);
      else swap();
    };
    probe.onerror = () => reject(new Error(`media load failed: ${nextSrc}`));
    probe.src = nextSrc;
  });
}

export function revealApp(): void {
  if (document.body.classList.contains('app-ready')) return;
  requestAnimationFrame(() =>
    requestAnimationFrame(() => {
      document.body.classList.add('app-ready');
      if ('__TAURI_INTERNALS__' in window) {
        requestAnimationFrame(() => {
          void import('@tauri-apps/api/core').then((m) => m.invoke('app_ready')).catch(() => undefined);
        });
      }
    }),
  );
}
