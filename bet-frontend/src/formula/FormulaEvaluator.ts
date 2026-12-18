import { FormulaParser, type Expr } from './FormulaParser.ts';

export type Direction = 'max' | 'min';
/** The full versioned scoring definition is a snapshot in each generation request. */
export interface RankingFormula { version: 1; direction: Direction; expression: string }
export interface ScoreInput {
  readonly slips: readonly {
    readonly stake: number;
    readonly payout: number;
    readonly multiplier: number;
    readonly events: readonly unknown[];
  }[];
}

type Slip = { stake: number; payout: number; multiplier: number; events: number; profit: number };
type SetValue = { slips: Slip[]; totalStake: number; totalPayout: number; payout: number; profit: number; count: number };
type Kind = 'number' | 'boolean' | 'slip' | 'list' | 'set';
type Value = number | boolean | Slip | Slip[] | SetValue;
interface Context { set: SetValue; bindings: Map<string, Value>; row?: Slip }
interface Compiled { type: Kind; run: (context: Context) => Value }

const slipFields = ['stake', 'payout', 'multiplier', 'events', 'profit'] as const;
const setFields = ['totalStake', 'totalPayout', 'payout', 'profit', 'count'] as const;
type SlipField = typeof slipFields[number];
type SetField = typeof setFields[number];
function isSlipField(name: string): name is SlipField { return (slipFields as readonly string[]).includes(name); }
function isSetField(name: string): name is SetField { return (setFields as readonly string[]).includes(name); }
class Unavailable extends Error {}
function finite(value: number): number {
  if (!Number.isFinite(value)) throw new Unavailable('Non-finite score');
  return value;
}
function asNumber(value: Value): number { return finite(value as number); }
function requireType(value: Compiled, type: Kind, message: string): void {
  if (value.type !== type) throw new Error(message);
}
function rowContext(context: Context, row: Slip): Context { return { ...context, row }; }

/** Compile and type-check once. A missing selection makes only that candidate unscorable. */
export class FormulaEvaluator {
  private readonly bindings: { name: string; expression: Compiled }[] = [];
  private readonly result: Compiled;

  constructor(source: string) {
    const program = new FormulaParser().parse(source);
    const types = new Map<string, Kind>();
    for (const binding of program.bindings) {
      const expression = this.compile(binding.expression, types, false);
      types.set(binding.name, expression.type);
      this.bindings.push({ name: binding.name, expression });
    }
    this.result = this.compile(program.result, types, false);
    requireType(this.result, 'number', 'The return expression must produce a number.');
  }

  score(input: ScoreInput): number | null {
    try {
      if (!input.slips.length) return null;
      let totalStake = 0;
      let payout = Infinity;
      const slips = input.slips.map(s => {
        if (s.stake < 0 || s.payout < 0 || s.multiplier <= 0) throw new Unavailable('Candidate has invalid or unassigned values');
        const stake = finite(s.stake), possiblePayout = finite(s.payout);
        totalStake += stake;
        payout = Math.min(payout, possiblePayout);
        return { stake, payout: possiblePayout, multiplier: finite(s.multiplier),
          events: s.events.length, profit: finite(possiblePayout - stake) };
      });
      const set: SetValue = { slips, totalStake: finite(totalStake), totalPayout: payout,
        payout, profit: finite(payout - totalStake), count: slips.length };
      const context: Context = { set, bindings: new Map() };
      for (const binding of this.bindings) context.bindings.set(binding.name, binding.expression.run(context));
      return asNumber(this.result.run(context));
    } catch (error) {
      if (error instanceof Unavailable) return null;
      throw error;
    }
  }

  private compile(expr: Expr, types: Map<string, Kind>, inRow: boolean): Compiled {
    switch (expr.kind) {
      case 'number': return { type: 'number', run: () => expr.value };
      case 'name': {
        if (expr.name === 'set') return { type: 'set', run: c => c.set };
        if (inRow && expr.name === 'slip') return { type: 'slip', run: c => c.row! };
        if (inRow && isSlipField(expr.name)) {
          const field = expr.name;
          return { type: 'number', run: c => c.row![field] };
        }
        const type = types.get(expr.name);
        if (!type) throw new Error(`Unknown name "${expr.name}".`);
        return { type, run: c => c.bindings.get(expr.name)! };
      }
      case 'member': {
        const object = this.compile(expr.object, types, inRow);
        if (object.type === 'set') {
          if (expr.name === 'slips') return { type: 'list', run: c => (object.run(c) as SetValue).slips };
          if (isSetField(expr.name)) {
            const field = expr.name;
            return { type: 'number', run: c => (object.run(c) as SetValue)[field] };
          }
        }
        if (object.type === 'slip' && isSlipField(expr.name)) {
          const field = expr.name;
          return { type: 'number', run: c => (object.run(c) as Slip)[field] };
        }
        throw new Error(`Unknown property "${expr.name}" on ${object.type}.`);
      }
      case 'unary': {
        const operand = this.compile(expr.operand, types, inRow);
        if (expr.op === '!') {
          requireType(operand, 'boolean', '! requires a condition.');
          return { type: 'boolean', run: c => !operand.run(c) };
        }
        requireType(operand, 'number', 'Unary + and - require a number.');
        return { type: 'number', run: c => finite(expr.op === '-' ? -asNumber(operand.run(c)) : asNumber(operand.run(c))) };
      }
      case 'binary': {
        const left = this.compile(expr.left, types, inRow);
        const right = this.compile(expr.right, types, inRow);
        if (expr.op === '&&' || expr.op === '||') {
          requireType(left, 'boolean', 'Logical operators require conditions.');
          requireType(right, 'boolean', 'Logical operators require conditions.');
          return { type: 'boolean', run: c => expr.op === '&&'
            ? Boolean(left.run(c)) && Boolean(right.run(c))
            : Boolean(left.run(c)) || Boolean(right.run(c)) };
        }
        requireType(left, 'number', 'Arithmetic and comparisons require numbers.');
        requireType(right, 'number', 'Arithmetic and comparisons require numbers.');
        const compare = ['==', '!=', '<', '<=', '>', '>='].includes(expr.op);
        return { type: compare ? 'boolean' : 'number', run: c => {
          const a = asNumber(left.run(c)), b = asNumber(right.run(c));
          switch (expr.op) {
            case '+': return finite(a + b); case '-': return finite(a - b);
            case '*': return finite(a * b); case '/': return finite(a / b);
            case '%': return finite(a % b);
            case '==': return a === b; case '!=': return a !== b;
            case '<': return a < b; case '<=': return a <= b;
            case '>': return a > b; case '>=': return a >= b;
            default: throw new Error('Unknown operator.');
          }
        } };
      }
      case 'call': {
        const list = this.compile(expr.object, types, inRow);
        requireType(list, 'list', 'Collection functions require a slip collection.');
        const method = expr.name;
        const methods = ['filter', 'minBy', 'maxBy', 'nthLargest', 'nthSmallest', 'sum', 'avg', 'count'];
        if (!methods.includes(method)) throw new Error(`Unknown collection function "${method}".`);
        const ranked = method === 'nthLargest' || method === 'nthSmallest';
        const expected = method === 'count' ? 0 : ranked ? 2 : 1;
        if (expr.args.length !== expected) throw new Error(`${method} requires ${expected} argument(s).`);
        if (method === 'count') return { type: 'number', run: c => (list.run(c) as Slip[]).length };
        const selection = this.compile(expr.args[0]!, types, true);
        requireType(selection, method === 'filter' ? 'boolean' : 'number',
          method === 'filter' ? 'filter requires a condition.' : `${method} requires a numeric attribute.`);
        const rank = ranked ? this.compile(expr.args[1]!, types, inRow) : undefined;
        if (rank) requireType(rank, 'number', 'Rank must be a positive whole number.');
        const type: Kind = method === 'filter' ? 'list' : ['sum', 'avg'].includes(method) ? 'number' : 'slip';
        return { type, run: c => {
          const rows = list.run(c) as Slip[];
          if (method === 'filter') return rows.filter(s => selection.run(rowContext(c, s)) as boolean);
          const attribute = (s: Slip): number => asNumber(selection.run(rowContext(c, s)));
          if (method === 'sum' || method === 'avg') {
            if (method === 'avg' && !rows.length) throw new Unavailable('Empty average');
            const total = rows.reduce((sum, s) => finite(sum + attribute(s)), 0);
            return finite(method === 'avg' ? total / rows.length : total);
          }
          if (!rows.length) throw new Unavailable('No matching slip');
          if (rank) {
            const n = asNumber(rank.run(c));
            if (!Number.isInteger(n) || n < 1 || n > rows.length) throw new Unavailable('Rank unavailable');
            // Decorate once, sort a copy and retain original order for ties.
            const order = method === 'nthLargest' ? -1 : 1;
            return rows.map((s, i) => ({ s, i, value: attribute(s) }))
              .sort((a, b) => order * (a.value - b.value) || a.i - b.i)[n - 1]!.s;
          }
          let best = rows[0]!, bestValue = attribute(best);
          for (let i = 1; i < rows.length; i++) {
            const row = rows[i]!, value = attribute(row);
            if (method === 'minBy' ? value < bestValue : value > bestValue) { best = row; bestValue = value; }
          }
          return best;
        } };
      }
    }
  }
}

export function compileRanking(formula: RankingFormula): FormulaEvaluator {
  if (formula.version !== 1 || !['max', 'min'].includes(formula.direction) || typeof formula.expression !== 'string')
    throw new Error('Unsupported or invalid ranking formula.');
  return new FormulaEvaluator(formula.expression);
}
