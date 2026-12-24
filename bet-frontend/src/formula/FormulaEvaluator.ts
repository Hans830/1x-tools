import type { MatchInput, SlipRequest } from '../api';
import { FormulaParser, type Expr } from './FormulaParser';

export type Direction = 'max' | 'min';
/** The full versioned scoring definition is a snapshot in each generation request. */
export interface RankingFormula { version: 1; direction: Direction; expression: string; name?: string; }
export type FormulaParams = Pick<SlipRequest, 'method' | 'amount' | 'minimumMultiplier' | 'numberOfEventPerSlip' | 'summarize'>;
export interface ScoreInput {
  readonly params?: FormulaParams;
  readonly matches?: readonly MatchInput[];
  readonly slips: readonly {
    readonly bonusSlip?: boolean;
    readonly stake: number;
    readonly payout: number;
    readonly multiplier: number;
    readonly events: readonly unknown[];
  }[];
}

type MatchRow = { name: string; home: string; away: string; id: string; sport: string; startTime: string; setAside: boolean; events: EventRow[] };
type EventRow = { name: string; multiplier: number; bonusMatch: boolean; match: MatchRow };
type Slip = { position: number; bonusSlip: boolean; selections: EventRow[]; matches: MatchRow[]; stake: number; payout: number; multiplier: number; events: number; profit: number };
type SetValue = { bonusStake: number; slips: Slip[]; totalStake: number; totalPayout: number; payout: number; profit: number; count: number };
type Kind = 'params' | 'number' | 'string' | 'boolean' | 'slip' | 'list' | 'set' | 'event' | 'match' | 'eventList' | 'matchList';
type Value = FormulaParams | number | string | boolean | Slip | Slip[] | SetValue | EventRow | MatchRow | (Slip | EventRow | MatchRow)[];
interface Context { params?: FormulaParams; set: SetValue; bindings: Map<string, Value>; row?: Slip; event?: EventRow; match?: MatchRow }
interface Compiled { type: Kind; run: (context: Context) => Value }

const slipFields = ['stake', 'payout', 'multiplier', 'events', 'profit'] as const;
const setFields = ['totalStake', 'totalPayout', 'payout', 'profit', 'count', 'bonusStake'] as const;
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
function rowContext(context: Context, row: Slip | EventRow | MatchRow, kind: Kind): Context {
  if (kind === 'slip') return { ...context, row: row as Slip };
  if (kind === 'event') return { ...context, event: row as EventRow, match: (row as EventRow).match };
  return { ...context, match: row as MatchRow };
}
const paramFields: Record<string, Kind> = { method: 'string', amount: 'number', minimumMultiplier: 'number', numberOfEventPerSlip: 'number', summarize: 'boolean' };
const eventFields: Record<string, Kind> = { name: 'string', multiplier: 'number', bonusMatch: 'boolean', match: 'match' };
const matchFields: Record<string, Kind> = { name: 'string', home: 'string', away: 'string', id: 'string', sport: 'string', startTime: 'string', setAside: 'boolean', events: 'eventList' };
function property(object: Compiled, fields: Record<string, Kind>, name: string): Compiled | undefined {
  if (!Object.hasOwn(fields, name)) return undefined;
  return { type: fields[name]!, run: c => (object.run(c) as unknown as Record<string, Value>)[name]! };
}
function selections(raw: readonly unknown[], configured: readonly MatchInput[]): { selections: EventRow[]; matches: MatchRow[] } {
  const matches = new Map<string, MatchRow>();
  const events = raw.map(value => {
    const e = (value ?? {}) as { match?: string; event?: string; multiplier?: number; bonusMatch?: boolean; matchId?: string };
    const name = e.match ?? '';
    const config = configured.find(m => e.matchId ? m.id === e.matchId : `${m.home} vs ${m.away}` === name);
    const key = e.matchId || config?.id || name;
    let match = matches.get(key);
    if (!match) {
      const [home = '', away = ''] = name.split(' vs ');
      match = { name, home: config?.home ?? home, away: config?.away ?? away, id: config?.id ?? e.matchId ?? '', sport: config?.sport ?? '', startTime: config?.startTime ?? '', setAside: config?.setAside ?? false, events: [] };
      matches.set(key, match);
    }
    const event = { name: e.event ?? '', multiplier: e.multiplier ?? 0, bonusMatch: e.bonusMatch ?? false, match };
    match.events.push(event);
    return event;
  });
  return { selections: events, matches: [...matches.values()] };
}

/** Compile and type-check once. A missing selection makes only that candidate unscorable. */
export class FormulaEvaluator {
  private readonly bindings: { name: string; expression: Compiled }[] = [];
  private readonly result?: Compiled;
  private readonly marks: {target: Compiled; color: string}[] = [];
  get visualOnly(): boolean { return !this.result; }
  get hasHighlights(): boolean { return this.marks.length > 0; }

  constructor(source: string) {
    const program = new FormulaParser().parse(source);
    const types = new Map<string, Kind>();
    let next = 0;
    for (let i = 0; i <= program.bindings.length; i++) {
      while (program.highlights[next]?.after === i) {
        const mark = program.highlights[next++]!;
        const target = this.compile(mark.target, types, []);
        if (target.type !== 'slip' && target.type !== 'list')
          throw new Error('highlight expects a slip or a collection of slips.');
        this.marks.push({target, color: mark.color});
      }
      const binding = program.bindings[i];
      if (!binding) break;
      const expression = this.compile(binding.expression, types, []);
      types.set(binding.name, expression.type);
      this.bindings.push({ name: binding.name, expression });
    }
    if (!program.result) return;
    this.result = this.compile(program.result, types, []);
    requireType(this.result, 'number', 'The return expression must produce a number.');
  }

  score(input: ScoreInput): number | null {
    return this.run(input);
  }

  evaluate(input: ScoreInput) {
    const colors = new Map<number, string>();
    const score = this.run(input, colors);
    return {score, colors};
  }

  private run(input: ScoreInput, colors?: Map<number, string>): number | null {
    try {
      if (!input.slips.length) return null;
      let totalStake = 0;
      let payout = Infinity;
      const slips = input.slips.map((s, position) => {
        if (s.stake < 0 || s.payout < 0 || s.multiplier <= 0) throw new Unavailable('Candidate has invalid or unassigned values');
        const stake = finite(s.stake), possiblePayout = finite(s.payout);
        totalStake += stake;
        payout = Math.min(payout, possiblePayout);
        return { position, bonusSlip: s.bonusSlip === true, stake, payout: possiblePayout, multiplier: finite(s.multiplier),
          ...selections(s.events, input.matches ?? []), events: s.events.length, profit: finite(possiblePayout - stake) };
      });
      const set: SetValue = { bonusStake: finite(slips.reduce((sum, slip) => sum + (slip.bonusSlip ? slip.stake : 0), 0)), slips, totalStake: finite(totalStake), totalPayout: payout,
        payout, profit: finite(payout - totalStake), count: slips.length };
      const context: Context = { params: input.params, set, bindings: new Map() };
      for (const binding of this.bindings) {
        try {
          context.bindings.set(binding.name, binding.expression.run(context));
        } catch (error) {
          // A missing visual selection must not discard a valid numeric score.
          // A score that actually uses the missing variable still fails below.
          if (!this.hasHighlights || !(error instanceof Unavailable)) throw error;
        }
      }
      // Only decorate the displayed result, never every ranking candidate.
      if (colors) for (const {target, color} of this.marks) {
        try {
          const selected = target.run(context) as Slip | Slip[];
          for (const slip of Array.isArray(selected) ? selected : [selected])
            colors.set(slip.position, color);
        } catch (error) {
          if (!(error instanceof Unavailable)) throw error;
        }
      }
      return this.result ? asNumber(this.result.run(context)) : null;
    } catch (error) {
      if (error instanceof Unavailable) return null;
      throw error;
    }
  }

  private compile(expr: Expr, types: Map<string, Kind>, scope: Kind[]): Compiled {
    switch (expr.kind) {
      case 'string': return { type: 'string', run: () => expr.value };
      case 'number': return { type: 'number', run: () => expr.value };
      case 'name': {
        if (expr.name === 'params' && !types.has('params')) return { type: 'params', run: c => { if (!c.params) throw new Unavailable('Parameter set unavailable'); return c.params; } };
        if (expr.name === 'set') return { type: 'set', run: c => c.set };
        if (expr.name === 'true' || expr.name === 'false') return { type: 'boolean', run: () => expr.name === 'true' };
        if (scope.includes('event') && expr.name === 'event') return { type: 'event', run: c => c.event! };
        if ((scope.includes('match') || scope.includes('event')) && expr.name === 'match') return { type: 'match', run: c => c.match! };
        if (scope.includes('slip') && expr.name === 'slip') return { type: 'slip', run: c => c.row! };
        if (scope.includes('slip') && isSlipField(expr.name)) {
          const field = expr.name;
          return { type: 'number', run: c => c.row![field] };
        }
        const type = types.get(expr.name);
        if (!type) throw new Error(`Unknown name "${expr.name}".`);
        return { type, run: c => {
          const value = c.bindings.get(expr.name);
          if (value === undefined) throw new Unavailable('Selection unavailable');
          return value;
        } };
      }
      case 'member': {
        const object = this.compile(expr.object, types, scope);
        if (object.type === 'params') {
          const field = property(object, paramFields, expr.name);
          if (field) return field;
        }
        if (object.type === 'slip' && expr.name === 'bonusSlip') return { type: 'boolean', run: c => (object.run(c) as Slip).bonusSlip };
        if (object.type === 'set') {
          if (expr.name === 'slips') return { type: 'list', run: c => (object.run(c) as SetValue).slips };
          if (isSetField(expr.name)) {
            const field = expr.name;
            return { type: 'number', run: c => (object.run(c) as SetValue)[field] };
          }
        }
        if (object.type === 'slip' && ['selections', 'eventList', 'matches', 'eventCount'].includes(expr.name)) {
          const key = expr.name === 'eventList' ? 'selections' : expr.name === 'eventCount' ? 'events' : expr.name;
          return { type: key === 'matches' ? 'matchList' : key === 'events' ? 'number' : 'eventList', run: c => (object.run(c) as Slip)[key as 'matches' | 'events' | 'selections'] };
        }
        const fieldValue = object.type === 'event' ? property(object, eventFields, expr.name) : object.type === 'match' ? property(object, matchFields, expr.name) : undefined;
        if (fieldValue) return fieldValue;
        if (object.type === 'slip' && isSlipField(expr.name)) {
          const field = expr.name;
          return { type: 'number', run: c => (object.run(c) as Slip)[field] };
        }
        throw new Error(`Unknown property "${expr.name}" on ${object.type}.`);
      }
      case 'unary': {
        const operand = this.compile(expr.operand, types, scope);
        if (expr.op === '!') {
          requireType(operand, 'boolean', '! requires a condition.');
          return { type: 'boolean', run: c => !operand.run(c) };
        }
        requireType(operand, 'number', 'Unary + and - require a number.');
        return { type: 'number', run: c => finite(expr.op === '-' ? -asNumber(operand.run(c)) : asNumber(operand.run(c))) };
      }
      case 'binary': {
        const left = this.compile(expr.left, types, scope);
        const right = this.compile(expr.right, types, scope);
        if (expr.op === '&&' || expr.op === '||') {
          requireType(left, 'boolean', 'Logical operators require conditions.');
          requireType(right, 'boolean', 'Logical operators require conditions.');
          return { type: 'boolean', run: c => expr.op === '&&'
            ? Boolean(left.run(c)) && Boolean(right.run(c))
            : Boolean(left.run(c)) || Boolean(right.run(c)) };
        }
        if (['==', '!='].includes(expr.op) && left.type === right.type && ['string', 'boolean'].includes(left.type)) return { type: 'boolean', run: c => expr.op === '==' ? left.run(c) === right.run(c) : left.run(c) !== right.run(c) };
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
        const target = expr.object.kind === 'member' && expr.object.name === 'events'
          && this.compile(expr.object.object, types, scope).type === 'slip'
          ? { ...expr.object, name: 'selections' } : expr.object;
        const list = this.compile(target, types, scope);
        if (list.type === 'string') {
          if (!['contains', 'startsWith', 'endsWith', 'lower', 'upper'].includes(expr.name)) throw new Error('Unknown string function.');
          const unary = ['lower', 'upper'].includes(expr.name);
          if (expr.args.length !== (unary ? 0 : 1)) throw new Error('Wrong string argument count.');
          const arg = unary ? undefined : this.compile(expr.args[0]!, types, scope);
          if (arg) requireType(arg, 'string', 'Expected a string.');
          return { type: unary ? 'string' : 'boolean', run: c => {
            const value = list.run(c) as string, text = arg?.run(c) as string;
            switch (expr.name) { case 'lower': return value.toLowerCase(); case 'upper': return value.toUpperCase(); case 'contains': return value.includes(text); case 'startsWith': return value.startsWith(text); default: return value.endsWith(text); }
          } };
        }
        const rowKind = list.type === 'list' ? 'slip' : list.type === 'eventList' ? 'event' : list.type === 'matchList' ? 'match' : undefined;
        if (!rowKind) throw new Error('Collection functions require a collection.');
        const method = expr.name;
        const methods = ['filter', 'minBy', 'maxBy', 'nthLargest', 'nthSmallest', 'sum', 'avg', 'count', 'any', 'all', 'none'];
        if (!methods.includes(method)) throw new Error(`Unknown collection function "${method}".`);
        const ranked = method === 'nthLargest' || method === 'nthSmallest';
        const expected = method === 'count' ? 0 : ranked ? 2 : 1;
        if (expr.args.length !== expected) throw new Error(`${method} requires ${expected} argument(s).`);
        if (method === 'count') return { type: 'number', run: c => (list.run(c) as (Slip | EventRow | MatchRow)[]).length };
        const selection = this.compile(expr.args[0]!, types, [...scope, rowKind]);
        const predicate = ['filter', 'any', 'all', 'none'].includes(method);
        requireType(selection, predicate ? 'boolean' : 'number',
          method === 'filter' ? 'filter requires a condition.' : `${method} requires a numeric attribute.`);
        const rank = ranked ? this.compile(expr.args[1]!, types, scope) : undefined;
        if (rank) requireType(rank, 'number', 'Rank must be a positive whole number.');
        const type: Kind = method === 'filter' ? list.type : predicate ? 'boolean' : ['sum', 'avg'].includes(method) ? 'number' : rowKind;
        return { type, run: c => {
          const rows = list.run(c) as (Slip | EventRow | MatchRow)[];
          if (method === 'filter') return rows.filter(s => selection.run(rowContext(c, s, rowKind)) as boolean);
          if (method === 'any') return rows.some(s => Boolean(selection.run(rowContext(c, s, rowKind))));
          if (method === 'all') return rows.every(s => Boolean(selection.run(rowContext(c, s, rowKind))));
          if (method === 'none') return !rows.some(s => Boolean(selection.run(rowContext(c, s, rowKind))));
          const attribute = (s: Slip | EventRow | MatchRow): number => asNumber(selection.run(rowContext(c, s, rowKind)));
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
