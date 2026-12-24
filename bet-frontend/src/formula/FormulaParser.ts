import { highlightColor } from './highlightColor';
/** A small, read-only expression language. It never executes JavaScript. */
export type Expr =
  | { kind: 'number'; value: number }
  | { kind: 'string'; value: string }
  | { kind: 'name'; name: string }
  | { kind: 'member'; object: Expr; name: string }
  | { kind: 'call'; object: Expr; name: string; args: Expr[] }
  | { kind: 'binary'; op: string; left: Expr; right: Expr }
  | { kind: 'unary'; op: string; operand: Expr };

export interface Program {
  bindings: { name: string; expression: Expr }[];
  highlights: { target: Expr; color: string; after: number }[];
  result?: Expr;
}

interface Token { text: string; offset: number }
const precedence: Record<string, number> = {
  '||': 1, '&&': 2, '==': 3, '!=': 3,
  '<': 4, '<=': 4, '>': 4, '>=': 4,
  '+': 5, '-': 5, '*': 6, '/': 6, '%': 6,
};
const identifier = /^[A-Za-z_][A-Za-z0-9_]*$/;
const numberLiteral = /^(?:\d+(?:\.\d+)?|\.\d+)$/;
const reserved = new Set(['set', 'return', 'let', 'stake', 'payout', 'multiplier', 'events', 'profit']);

export class FormulaParser {
  private tokens: Token[] = [];
  private index = 0;

  parse(source: string): Program {
    if (source.length > 4096) throw new Error('Formula is too long (maximum 4096 characters).');
    this.tokens = [];
    this.index = 0;
    const pattern = /"(?:[^"\\\r\n]|\\.)*"|\s+|\d+(?:\.\d+)?|\.\d+|[A-Za-z_][A-Za-z0-9_]*|&&|\|\||==|!=|<=|>=|[()+*/%.,;=<>!-]/y;
    while (pattern.lastIndex < source.length) {
      const offset = pattern.lastIndex;
      const match = pattern.exec(source);
      if (!match) throw new Error(`Unexpected character at position ${offset + 1}.`);
      if (!/^\s+$/.test(match[0])) this.tokens.push({ text: match[0], offset });
      if (this.tokens.length > 512) throw new Error('Formula is too complex (maximum 512 tokens).');
    }
    this.tokens.push({ text: '', offset: source.length });
    const bindings: Program['bindings'] = [];
    const highlights: Program['highlights'] = [];
    const names = new Set<string>();
    while (this.peek() !== 'return') {
      if (!this.peek()) {
        if (highlights.length) return { bindings, highlights };
        this.fail('Expected return expression');
      }
      if (this.peek() === 'highlight' && this.tokens[this.index + 1]?.text === '(') {
        this.take();
        this.expect('(');
        const target = this.expression(1);
        let color = '#2563eb';
        if (this.accept(',')) {
          if (this.accept('rgb')) {
            this.expect('(');
            const red = this.take(); this.expect(',');
            const green = this.take(); this.expect(',');
            const blue = this.take(); this.expect(')');
            color = highlightColor('rgb(' + [red, green, blue].join(',') + ')');
          } else {
            const literal = this.take();
            if (!literal.startsWith('"')) this.fail('Expected a color string or rgb(r, g, b)');
            color = highlightColor(JSON.parse(literal) as string);
          }
        }
        this.expect(')');
        this.accept(';');
        highlights.push({ target, color, after: bindings.length });
        continue;
      }
      this.accept('let');
      const name = this.readName();
      if (reserved.has(name) || names.has(name)) this.fail(`Invalid or repeated variable "${name}"`);
      names.add(name);
      this.expect('=');
      bindings.push({ name, expression: this.expression(1) });
      this.accept(';');
    }
    this.expect('return');
    const result = this.expression(1);
    this.accept(';');
    if (this.peek()) this.fail('Unexpected text after return expression');
    return { bindings, highlights, result };
  }

  private peek(): string { return this.tokens[this.index]!.text; }
  private take(): string { const t = this.peek(); if (!t) this.fail('Unexpected end of formula'); this.index++; return t; }
  private accept(t: string): boolean { if (this.peek() !== t) return false; this.index++; return true; }
  private expect(t: string): void { if (!this.accept(t)) this.fail(`Expected "${t}"`); }
  private readName(): string { const t = this.peek(); if (!identifier.test(t)) this.fail('Expected a name'); return this.take(); }
  private fail(message: string): never { throw new Error(`${message} at position ${this.tokens[this.index]!.offset + 1}.`); }

  private expression(min: number): Expr {
    let left = this.prefix();
    while (true) {
      const op = this.peek();
      // Own-property check prevents identifiers such as "constructor" being interpreted as operators.
      const level = Object.hasOwn(precedence, op) ? precedence[op]! : 0;
      if (level < min) break;
      this.take();
      left = { kind: 'binary', op, left, right: this.expression(level + 1) };
    }
    return left;
  }
  private prefix(): Expr {
    if (['+', '-', '!'].includes(this.peek())) return { kind: 'unary', op: this.take(), operand: this.prefix() };
    let value: Expr;
    if (this.accept('(')) {
      value = this.expression(1); this.expect(')');
    } else {
      const token = this.take();
      if (token.startsWith('"')) {
        value = { kind: 'string', value: JSON.parse(token) as string };
      } else if (numberLiteral.test(token)) {
        const n = Number(token);
        if (!Number.isFinite(n)) this.fail('Number is too large');
        value = { kind: 'number', value: n };
      } else if (identifier.test(token)) value = { kind: 'name', name: token };
      else this.fail(`Unexpected token "${token}"`);
    }
    while (this.accept('.')) {
      const name = this.readName();
      if (!this.accept('(')) { value = { kind: 'member', object: value, name }; continue; }
      const args: Expr[] = [];
      if (this.peek() !== ')') {
        do { args.push(this.expression(1)); } while (this.accept(','));
      }
      this.expect(')');
      value = { kind: 'call', object: value, name, args };
    }
    return value;
  }
}
