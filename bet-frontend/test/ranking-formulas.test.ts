import assert from 'node:assert/strict';
import { FormulaEvaluator, compileRanking, type RankingFormula } from '../src/formula/FormulaEvaluator';
import { BestSetFinder } from '../src/formula/BestSetFinder';
import { FormulaStore } from '../src/formula/FormulaStore';
import { generateSlipSet, SubsetFactory } from '../src/domain';
import { slipRequestHash, type SlipRequest, type MatchInput } from '../src/api';

let passed = 0;
async function test(name: string, run: () => void | Promise<void>): Promise<void> {
  await run();
  passed++;
  console.log('PASS:', name);
}
const input = { slips: [
  { stake: 40, payout: 160, multiplier: 4, events: [{}, {}, {}] },
  { stake: 20, payout: 100, multiplier: 5, events: [{}, {}, {}, {}] },
  { stake: 50, payout: 100, multiplier: 2, events: [{}] },
  { stake: 10, payout: 60, multiplier: 6, events: [{}, {}] },
] };
const score = (text: string) => new FormulaEvaluator(text).score(input);
const formula = (expression: string, direction: 'max' | 'min' = 'max'): RankingFormula =>
  ({ version: 1, direction, expression });

await test('arithmetic, return, parentheses and unary operators', () => {
  assert.equal(score('return (3 + 5) * 2 - -4 / 2'), 18);
  assert.equal(score('return 11 % 4'), 3);
});
await test('set attributes use the minimum payout, not the sum', () => {
  assert.equal(score('return set.totalStake'), 120);
  assert.equal(score('return set.totalPayout'), 60);
  assert.equal(score('return set.profit'), -60);
  assert.equal(score('return set.count'), 4);
  assert.equal(score('return set.slips.sum(payout)'), 420);
});
await test('filter, minBy, maxBy, assignments, qualified row references', () => {
  assert.equal(score('slip = set.slips.filter(events >= 3).minBy(stake)\nreturn slip.payout - set.totalStake'), -20);
  assert.equal(score('let selected = set.slips.filter(slip.events >= 1 && slip.events <= 2).minBy(multiplier); return selected.payout'), 100);
  assert.equal(score('return set.slips.maxBy(profit).stake'), 40);
});
await test('ranks, boundaries and stable ties', () => {
  assert.equal(score('return set.slips.nthLargest(multiplier, 2).stake'), 20);
  assert.equal(score('return set.slips.nthSmallest(events, 2).stake'), 10);
  assert.equal(score('return set.slips.nthLargest(payout, 2).stake'), 20);
  assert.equal(score('return set.slips.nthLargest(payout, 3).stake'), 50);
  assert.equal(score('return set.slips.nthLargest(stake, 5).stake'), null);
  assert.equal(score('return set.slips.nthSmallest(stake, 0).stake'), null);
});
await test('aggregations and short-circuit conditions', () => {
  assert.equal(score('small=set.slips.filter(events <= 2)\nlarge=set.slips.filter(events >= 3)\nreturn large.sum(payout)-small.sum(stake)'), 200);
  assert.equal(score('return set.slips.filter(events > 2).avg(stake)'), 30);
  assert.equal(score('return set.slips.filter(events > 2 || events == 1).count()'), 3);
  assert.equal(score('return set.slips.filter(!(events < 3)).count()'), 2);
  assert.equal(score('return set.slips.filter(events < 0 && 1/0 > 0).count()'), 0);
});
await test('no matching slip or invalid arithmetic affects only that candidate', () => {
  assert.equal(score('return set.slips.filter(events > 100).minBy(stake).payout'), null);
  assert.equal(score('return set.slips.filter(events > 100).avg(stake)'), null);
  assert.equal(score('return set.slips.filter(events > 100).sum(stake)'), 0);
  assert.equal(score('return set.totalStake / 0'), null);
  assert.equal(new FormulaEvaluator('return set.profit').score({ slips: [] }), null);
});
await test('reject malformed programs, unknown properties, unsafe methods and nonnumeric return', () => {
  for (const expression of [
    'return set.__proto__', 'return set.constructor', 'return set.slips.constructor(stake)',
    'return globalThis.fetch(1)', 'return set.slips.map(stake)', 'return set.slips',
    'return set.count > 1', 'return set.slips.filter(stake).count()',
    'return set.slips.nthLargest(stake)', 'return slip.payout', 'return 1; return 2',
    'x = x return x', 'x = 1 x = 2 return x', 'set = 1 return set',
    'return 2 +', 'return (3', 'return 3 @ 4', 'return set.slips.minBy(events).unknown',
  ]) assert.throws(() => new FormulaEvaluator(expression), { message: /.+/ });
  assert.throws(() => compileRanking({ ...formula('return 1'), version: 2 as 1 }));
});
await test('finder evaluates each candidate once, supports min/max, retains first tie', () => {
  const values = [{ id: 'a', n: 1 }, { id: 'b', n: 2 }, { id: 'c', n: 2 }, { id: 'd', n: null }];
  let calls = 0;
  const max = new BestSetFinder<(typeof values)[number]>('max', v => { calls++; return v.n; });
  values.forEach(v => max.consider(v));
  assert.equal(calls, 4); assert.equal(max.best?.candidate.id, 'b');
  const min = new BestSetFinder<(typeof values)[number]>('min', v => v.n);
  values.forEach(v => min.consider(v)); assert.equal(min.best?.candidate.id, 'a');
});
await test('saved formulas survive reload, update, delete and account switches', () => {
  const map = new Map<string, string>([['bet:active-account', 'a']]);
  const storage = { getItem: (k: string) => map.get(k) ?? null, setItem: (k: string, v: string) => { map.set(k, v); } };
  const store = new FormulaStore(storage);
  const a = store.save('First', formula('return set.totalStake'));
  assert.equal(new FormulaStore(storage).list()[0]?.name, 'First');
  assert.throws(() => store.save('Duplicate', formula('return set.totalStake')));
  assert.throws(() => store.save('Bad', formula('return set.nonexistent')));
  assert.equal(store.save('Renamed', formula('return set.profit', 'min'), a.id).id, a.id);
  map.set('bet:active-account', 'b'); assert.deepEqual(store.list(), []);
  store.save('Other account', formula('return set.count'));
  map.set('bet:active-account', 'a'); assert.equal(store.list().length, 1);
  assert.equal(store.list()[0]?.direction, 'min');
  store.delete(a.id); assert.deepEqual(store.list(), []);
  map.delete('bet:active-account'); assert.throws(() => store.list());
});

function match(id: string, multipliers: number[], setAside = false): MatchInput {
  return { id, home: id + '-home', away: id + '-away', events: multipliers.map((multiplier, i) => ({ name: 'E' + i, multiplier })), setAside, startTime:setAside?'2026-03-02T10:00':'2026-03-01T22:00' };
}
const matches = [match('A', [2.4, 3.2]), match('B', [1.5, 2.2]), match('C', [2.1, 2.9]), match('D', [1.8, 2.5], true)];
const request: SlipRequest = { matches, amount: 100, summarize: false, numberOfEventPerSlip: 2, method: 'Bonus', minimumMultiplier: 1.01 };
await test('custom winner matches brute-force scoring of fully prepared subsets, all stake modes', () => {
  for (const summarize of [false, true]) {
    for (const method of ['Bonus', 'Total', 'payout'] as const) {
      for (const direction of ['max', 'min'] as const) {
        const rule = formula('slip = set.slips.minBy(stake)\nreturn slip.payout - set.totalStake', direction);
        const evaluator = compileRanking(rule);
        const req = { ...request, summarize, method };
        const candidates = SubsetFactory.orderedSubsetsOfSize(matches.filter(m => !m.setAside), 2)
          .map(subset => generateSlipSet({ ...req, matches: [...subset, ...matches.filter(m => m.setAside)] }, 'single'));
        const scores = candidates.map(item => evaluator.score(item)!);
        const expected = direction === 'max' ? Math.max(...scores) : Math.min(...scores);
        const result = generateSlipSet({ ...req, rankingFormula: rule }, 'whole');
        assert.equal(evaluator.score(result), expected);
      }
    }
  }
});
await test('custom generation includes appended bonus events and rejects impossible filters', () => {
  const rule = formula('return set.slips.filter(events == 3).maxBy(payout).payout');
  const result = generateSlipSet({ ...request, rankingFormula: rule }, 'bonus-event');
  assert.ok(result.slips.some(s => s.events.length === 3 && s.events.some(e => e.bonusMatch)));
  assert.throws(() => generateSlipSet({ ...request, rankingFormula: formula('return set.slips.filter(events > 99).minBy(stake).payout') }, 'no'), /No generated set/);
});
await test('unscorable summarized subset is skipped while eligible subsets still run', () => {
  const result = generateSlipSet({ ...request, matches: [match('low',[1.1,1.2]),match('high',[2,3]),match('higher',[2.5,4])],
    minimumMultiplier: 1.6, summarize: true, rankingFormula: formula('return set.count') }, 'skip');
  assert.ok(result.slips.length > 0);
  assert.ok(result.slips.every(s => s.events.every(e => !e.match.includes('low-home'))));
});
await test('cache key captures expression, direction, version, leaves absent default unchanged', async () => {
  const base = await slipRequestHash(request);
  assert.equal(await slipRequestHash({ ...request, rankingFormula: undefined }), base);
  const a = await slipRequestHash({ ...request, rankingFormula: formula('return set.count') });
  const b = await slipRequestHash({ ...request, rankingFormula: formula('return set.count', 'min') });
  const c = await slipRequestHash({ ...request, rankingFormula: formula('return set.totalStake') });
  assert.equal(new Set([base, a, b, c]).size, 4);
});
console.log(`${passed} test groups passed.`);

await test('nested event and match predicates, strings and legacy counts', () => {
  const sample = { matches: [{id:'m1', home:'Leipzig', away:'Dortmund', sport:'Football', events:[]}], slips: [{stake:10,payout:30,multiplier:3,events:[{match:'Leipzig vs Dortmund',matchId:'m1',event:'Home win',multiplier:3}]}] };
  assert.equal(new FormulaEvaluator('return set.slips.filter(slip.selections.any(event.name == "Home win" && match.home == "Leipzig" && event.multiplier > 2 && !event.bonusMatch)).count()').score(sample),1);
  assert.equal(new FormulaEvaluator('return set.slips.sum(slip.matches.filter(match.sport == "Football" && match.away.lower().contains("dort")).count())').score(sample),1);
  assert.equal(new FormulaEvaluator('return set.slips.filter(slip.selections.none(event.name == "Draw") && slip.events == 1).count()').score(sample),1);
});

await test('parameter fields in nested filters and numeric expressions', () => {
  const params = { method: 'Bonus' as const, amount: 25, minimumMultiplier: 4, numberOfEventPerSlip: 3, summarize: true };
  const evaluator = new FormulaEvaluator('return set.slips.filter(multiplier >= params.minimumMultiplier && events >= params.numberOfEventPerSlip && params.method == "Bonus" && params.summarize).sum(stake) + params.amount');
  assert.equal(evaluator.score({ ...input, params }), 85);
  assert.equal(evaluator.score({ ...input, params: { ...params, minimumMultiplier: 5 } }), 45);
  assert.equal(evaluator.score(input), null);
  assert.throws(() => new FormulaEvaluator('return params.unknown'));
  assert.equal(new FormulaEvaluator('return set.bonusStake').score({ slips: [{ ...input.slips[0]!, bonusSlip: true }] }), 40);
});
