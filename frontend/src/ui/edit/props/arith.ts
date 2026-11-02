export function evalArithmetic(text: string): number | null {
  const src = text.replace(/\s+/g, '').replace(/(px|deg|db|%|s)$/i, '').replace(/,/g, '.').replace(/[x×]/gi, '*').replace(/÷/g, '/');
  if (!src || !/^[0-9.+\-*/()]+$/.test(src)) return null;
  let i = 0;
  const peek = (): string => src[i] ?? '';
  const number = (): number => {
    const start = i;
    while (/[0-9.]/.test(peek())) i++;
    const raw = src.slice(start, i);
    if (!raw || raw.split('.').length > 2) throw new Error('number');
    return Number(raw);
  };
  const factor = (): number => {
    const c = peek();
    if (c === '-') {
      i++;
      return -factor();
    }
    if (c === '+') {
      i++;
      return factor();
    }
    if (c === '(') {
      i++;
      const v = sum();
      if (peek() !== ')') throw new Error('paren');
      i++;
      return v;
    }
    return number();
  };
  const product = (): number => {
    let v = factor();
    for (;;) {
      const c = peek();
      if (c === '*') {
        i++;
        v *= factor();
      } else if (c === '/') {
        i++;
        const d = factor();
        if (d === 0) throw new Error('zero');
        v /= d;
      } else return v;
    }
  };
  const sum = (): number => {
    let v = product();
    for (;;) {
      const c = peek();
      if (c === '+') {
        i++;
        v += product();
      } else if (c === '-') {
        i++;
        v -= product();
      } else return v;
    }
  };
  try {
    const v = sum();
    return i === src.length && Number.isFinite(v) ? v : null;
  } catch {
    return null;
  }
}
