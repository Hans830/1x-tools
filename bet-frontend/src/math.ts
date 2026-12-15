/** Evaluate a deliberately small arithmetic grammar without JavaScript eval. */
export function evaluateMathExpression(source: string): number | null {
  if (!source.trim() || source.length > 256) return null;
  source = source.replace(/(\d),(\d)/g, '$1.$2');
  let position = 0;
  const skipSpace = (): void => { while (/\s/.test(source[position] ?? '')) position += 1; };
  const expression = (depth: number): number => {
    let value = term(depth);
    while (true) {
      skipSpace();
      const operator = source[position];
      if (operator !== '+' && operator !== '-') return value;
      position += 1;
      const right = term(depth);
      value = operator === '+' ? value + right : value - right;
    }
  };
  const term = (depth: number): number => {
    let value = unary(depth);
    while (true) {
      skipSpace();
      const operator = source[position];
      if (operator !== '*' && operator !== '/') return value;
      position += 1;
      const right = unary(depth);
      if (operator === '/' && right === 0) throw new Error('Division by zero');
      value = operator === '*' ? value * right : value / right;
    }
  };
  const unary = (depth: number): number => {
    skipSpace();
    if (source[position] === '+') { position += 1; return unary(depth); }
    if (source[position] === '-') { position += 1; return -unary(depth); }
    return primary(depth);
  };
  const primary = (depth: number): number => {
    if (depth > 32) throw new Error('Expression is too deeply nested');
    skipSpace();
    if (source[position] === '(') {
      position += 1;
      const value = expression(depth + 1);
      skipSpace();
      if (source[position] !== ')') throw new Error('Missing closing parenthesis');
      position += 1;
      return value;
    }
    const match = /^(?:\d+(?:\.\d*)?|\.\d+)/.exec(source.slice(position));
    if (!match) throw new Error('Expected a number');
    position += match[0].length;
    return Number(match[0]);
  };
  try {
    const value = expression(0);
    skipSpace();
    return position === source.length && Number.isFinite(value) ? value : null;
  } catch { return null; }
}

/** Parse multiple entered amounts; whitespace or semicolons separate expressions. */
export function evaluateAmountList(source: string): number[] | null {
  if (!source.trim()) return [];
  const expressions: string[] = [];
  let current = '';
  let depth = 0;
  const flush = (): void => { if (current.trim()) expressions.push(current.trim()); current = ''; };
  for (let i = 0; i < source.length; i += 1) {
    const char = source[i]!;
    if (char === '(') depth += 1;
    if (char === ')') depth -= 1;
    if (depth < 0) return null;
    if (depth === 0 && (char === ';' || char === '\n')) { flush(); continue; }
    if (depth === 0 && /\s/.test(char)) {
      let next = i + 1;
      while (next < source.length && /\s/.test(source[next]!)) next += 1;
      const before = current.trimEnd().at(-1) ?? '';
      const after = source[next] ?? '';
      if ((/\d|\)/.test(before)) && (/\d|\.|\(/.test(after))) flush();
      else if (current && !current.endsWith(' ')) current += ' ';
      i = next - 1;
      continue;
    }
    current += char;
  }
  if (depth !== 0) return null;
  flush();
  if (!expressions.length) return null;
  const values = expressions.map(evaluateMathExpression);
  return values.some((value) => value === null) ? null : values as number[];
}

export function formatExpressionValue(value: number): string {
  return Number(value.toFixed(12)).toString();
}
