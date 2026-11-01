const DEGREES = 180 / Math.PI;

export const toDegrees = (radians: number): number => radians * DEGREES;
export const toRadians = (degrees: number): number => degrees / DEGREES;

export function acceptsText(text: string, decimals: number): boolean {
  const m = /^-?(\d{0,7})(\.(\d*))?$/.exec(text);
  return m !== null && (m[3] ?? '').length <= decimals;
}

export function readNumber(text: string): number | null {
  return /^-?(\d+\.?\d*|\.\d+)$/.test(text) ? Number(text) : null;
}

export function showNumber(value: number, decimals: number): string {
  const text = value.toFixed(decimals);
  return /^-0(\.0*)?$/.test(text) ? text.slice(1) : text;
}

export function trimmed(value: number, decimals = 6): number {
  return Number(value.toFixed(decimals));
}
