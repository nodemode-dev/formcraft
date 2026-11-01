export const TEXT_BASE_W = 200;
export const TEXT_BASE_H = 60;
export const TEXT_FONT_AT_BASE = 24;
export const TEXT_LEADING = 1.25;
export const TEXT_PAD = 6;
export const TEXT_DEFAULT = 'Note';
export const TEXT_FAMILY = "'Inter', system-ui, sans-serif";

let probe: CanvasRenderingContext2D | null = null;

function measurer(): CanvasRenderingContext2D | null {
  if (probe) return probe;
  probe = document.createElement('canvas').getContext('2d');
  return probe;
}

export const fontSizeFor = (width: number): number => Math.max(1, (width / TEXT_BASE_W) * TEXT_FONT_AT_BASE);

export function wrapLines(text: string, fontPx: number, maxWidth: number): string[] {
  const ctx = measurer();
  const lines: string[] = [];
  if (!ctx) return text.split('\n');
  ctx.font = `${fontPx}px ${TEXT_FAMILY}`;
  for (const raw of text.split('\n')) {
    if (raw === '') {
      lines.push('');
      continue;
    }
    let line = '';
    for (const word of raw.split(/(\s+)/)) {
      const tryLine = line + word;
      if (line && ctx.measureText(tryLine.trimEnd()).width > maxWidth) {
        lines.push(line.trimEnd());
        line = word.trimStart();
      } else {
        line = tryLine;
      }
      while (ctx.measureText(line).width > maxWidth && line.length > 1) {
        let cut = line.length - 1;
        while (cut > 1 && ctx.measureText(line.slice(0, cut)).width > maxWidth) cut--;
        lines.push(line.slice(0, cut));
        line = line.slice(cut);
      }
    }
    lines.push(line.trimEnd());
  }
  return lines;
}

export function fitHeight(text: string, width: number, minHeight = 0): number {
  const fs = fontSizeFor(width);
  const lines = wrapLines(text, fs, Math.max(1, width - TEXT_PAD * 2 * (width / TEXT_BASE_W)));
  const pad = TEXT_PAD * (width / TEXT_BASE_W);
  return Math.max(minHeight, Math.ceil(lines.length * fs * TEXT_LEADING + pad * 2));
}
