export type FormFactor = 'desktop' | 'tablet' | 'phone';

interface FormPlatform { os?: unknown; form?: unknown }
interface AndroidBridge {
  termuxProbe(token: string): void;
  termuxAllow(token: string): void;
  termuxStart(token: string, id: string): void;
  save(token: string, path: string, name: string, mime: string): void;
  saveFolder(token: string, path: string): void;
}

const platform = (): FormPlatform | null => {
  const given = (window as unknown as { __FORM_PLATFORM__?: FormPlatform }).__FORM_PLATFORM__;
  return given && typeof given === 'object' ? given : null;
};

export const onAndroid = (): boolean => platform()?.os === 'android';

export function formFactor(): FormFactor {
  const form = platform()?.form;
  return form === 'tablet' || form === 'phone' ? form : 'desktop';
}

export function bridge(): AndroidBridge | null {
  const b = (window as unknown as { FormcraftAndroid?: AndroidBridge }).FormcraftAndroid;
  return onAndroid() && b ? b : null;
}

const waiting = new Map<string, (value: string) => void>();
let next = 0;

export function ask(send: (token: string) => void): Promise<string> {
  const token = `t${Date.now().toString(36)}${(next++).toString(36)}`;
  return new Promise((done) => {
    waiting.set(token, done);
    send(token);
  });
}

function paint(): void {
  const root = document.documentElement;
  const want = onAndroid() ? formFactor() : null;
  if (root.getAttribute('data-form') !== want) {
    if (want) root.setAttribute('data-form', want);
    else root.removeAttribute('data-form');
  }
}

export function startAndroid(open: (paths: readonly string[]) => void): void {
  if (!onAndroid()) return;
  const holder = window as unknown as { __formcraftAndroidDone?: (token: string, value: string) => void; __formcraftOpen?: (paths: unknown) => void };
  holder.__formcraftAndroidDone = (token, value) => {
    const done = waiting.get(token);
    waiting.delete(token);
    done?.(value);
  };
  holder.__formcraftOpen = (paths) => {
    if (Array.isArray(paths)) open(paths.filter((p): p is string => typeof p === 'string'));
  };
  window.addEventListener('form-platform', paint);
  paint();
}
