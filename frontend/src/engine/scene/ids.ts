let counter = 0;

export const ID_PATTERN = /^[A-Za-z0-9_.:-]{1,80}$/;

export function validId(value: unknown): value is string {
  return typeof value === 'string' && ID_PATTERN.test(value);
}

function nativeUuid(): string | null {
  try {
    const c = (globalThis as { crypto?: { randomUUID?: () => string } }).crypto;
    return c && typeof c.randomUUID === 'function' ? c.randomUUID() : null;
  } catch {
    return null;
  }
}

export function newId(): string {
  const native = nativeUuid();
  if (native) return native;
  counter += 1;
  const part = (): string => Math.floor(Math.random() * 0x100000000).toString(16).padStart(8, '0');
  return `${part()}-${part().slice(0, 4)}-${Date.now().toString(16)}-${counter.toString(16)}`;
}
