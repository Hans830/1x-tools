import type { SlipResult, SlipRequest, StakePlan, MatchInput } from './api';
import { summarizeEventRows } from './summarize';
import { compileRanking, type FormulaEvaluator } from './formula/FormulaEvaluator';

type Slip = SlipResult['slips'][number];
export type SlipEvent = Slip['events'][number];
type Policy = Pick<SlipRequest, 'method' | 'amount' | 'minimumMultiplier'>;
const floor3 = (n: number) => Math.floor(n * 1000 + 1e-8) / 1000;
export const canEditSlip = (s: Slip) => !s.placed && !s.flowEntries?.length;
const product = (events: SlipEvent[]) => [...events].sort((a,b) => a.match.localeCompare(b.match) || a.event.localeCompare(b.event)).reduce((n, e) => floor3(n * e.multiplier), 1);
const ordinaryEvents = (slip: Slip) => slip.events.filter(e => !e.bonusMatch);
const stakeOdds = (slip: Slip) => floor3(product(ordinaryEvents(slip)) *
    (ordinaryEvents(slip).length >= 3 && !slip.bonusSlip ? 1.03 : 1));

export function priceSlip(slip: Slip, stake: number): Slip {
  const ordinary = ordinaryEvents(slip);
  const accumulator = ordinary.length >= 3 && !slip.bonusSlip ? 1.03 : 1;
  const aside = slip.events.filter(e => e.bonusMatch).reduce((n, e) => n * e.multiplier, 1);
  const multiplier = floor3(stakeOdds(slip) * aside);
  return { ...slip, multiplier, stake, payout: stake * multiplier,
    accumulatorBonus: accumulator > 1 ? accumulator : undefined,
    baseStake: accumulator > 1 ? stake / accumulator : undefined,
    basePayout: accumulator > 1 ? stake * product(ordinary) * aside : undefined,
    flowMultiplier: undefined };
}

function checkPolicy(policy: Policy): void {
  if (!['Bonus','Total','payout'].includes(policy.method) || !Number.isFinite(policy.amount) || policy.amount <= 0 ||
      !Number.isFinite(policy.minimumMultiplier) || policy.minimumMultiplier <= 1) throw new Error('Choose a valid stake mode, positive amount and minimum odds above 1.');
}

function lowestEligible(slips: Slip[], minimum: number): Slip | undefined {
  return slips.filter(s => ordinaryEvents(s).length && ordinaryEvents(s).every(e => e.multiplier >= minimum))
    .sort((a,b) => product(ordinaryEvents(a)) - product(ordinaryEvents(b)) || a.index - b.index)[0];
}

/** Old single-parameter records can be recovered using the original request.
 * Old combined records cannot be decomposed reliably; require an explicit policy.
 */
export function attachLegacyPlan(result: SlipResult, request?: Partial<Policy>, explicit = false): SlipResult {
  if (result.stakePlans?.length) return result;
  if (!request || (!explicit && (result.combinedFromCount ?? 1) > 1)) return result;
  try { checkPolicy(request as Policy); } catch { return result; }
  const plan: StakePlan = { id: 'legacy', method: request.method!, amount: request.amount!, minimumMultiplier: request.minimumMultiplier! };
  const anchor = plan.method === 'Bonus' ? result.slips.find(s => s.bonusSlip || s.events.some(e => e.bonusMatch))
    ?? result.slips.find(s => Math.abs(s.stake - plan.amount) < .011 && ordinaryEvents(s).every(e => e.multiplier >= plan.minimumMultiplier))
    ?? lowestEligible(result.slips, plan.minimumMultiplier) : undefined;
  if (plan.method === 'Bonus' && !anchor) return result;
  return { ...result, stakePlans: [plan], slips: result.slips.map(s => ({ ...s, stakePlanId: plan.id, bonusSlip: s === anchor })) };
}

function assertEditable(result: SlipResult): StakePlan[] {
  if (result.locked) throw new Error('This set is locked.');
  if (!result.stakePlans?.length) throw new Error('Choose the original stake-setting policy before editing.');
  return result.stakePlans;
}

function byIndex(result: SlipResult, index: number): Slip {
  const slip = result.slips.find(s => s.index === index);
  if (!slip) throw new Error('Slip no longer exists.');
  if (!canEditSlip(slip)) throw new Error('A placed slip or a slip with recorded stakes cannot be changed.');
  return slip;
}

function planFor(plans: StakePlan[], slip: Slip): StakePlan {
  const plan = plans.find(p => p.id === slip.stakePlanId);
  if (!plan) throw new Error('This slip has no known stake-setting policy.');
  return plan;
}

function restakeGroup(slips: Slip[], plan: StakePlan, indices: Set<number>): Slip[] {
  checkPolicy(plan);
  const group = slips.filter(s => s.stakePlanId === plan.id);
  const mutable = group.filter(s => indices.has(s.index));
  if (!mutable.length) return slips;
  if (mutable.some(s => !canEditSlip(s))) throw new Error('Placed slips and recorded stakes must remain unchanged.');
  const fixed = group.filter(s => !indices.has(s.index));
  let target: number;
  const anchor = group.find(s => s.bonusSlip);
  if (plan.method === 'Bonus') {
    if (!anchor) throw new Error('Choose a bonus slip first.');
    const anchorStake = indices.has(anchor.index) ? plan.amount : anchor.stake;
    target = stakeOdds(anchor) * anchorStake;
  } else if (plan.method === 'Total') {
    const budget = plan.amount - fixed.reduce((sum,s) => sum + s.stake,0);
    if (budget <= 0) throw new Error('No remaining stake budget after the unchanged slips.');
    target = budget / mutable.reduce((sum,s) => sum + 1 / stakeOdds(s),0);
  } else target = plan.amount;
  const repriced = new Map(mutable.map(s => [s.index, priceSlip(s,
    plan.method === 'Bonus' && s === anchor ? plan.amount : target / stakeOdds(s))]));
  return slips.map(s => repriced.get(s.index) ?? s);
}

export function refreshEditedTotals(result: SlipResult, slips: Slip[], matches = result.matches): SlipResult {
  return summarizeStakes({...result, matches, manuallyEdited:true, cached:false},slips);
}

type Entries = NonNullable<Slip['flowEntries']>;
export function flowStake(entries:Entries){
  return entries.reduce((sum,e)=>sum+Math.round(e.amount*100),0)/100;
}
export function flowPayout(entries:Entries,bonus:number){
  // Each flow settles separately, including rounding to hundredths.
  return entries.reduce((sum,e)=>{
    const cents=e.amount*e.multiplier*bonus*100;
    return sum+Math.round(cents+Number.EPSILON*cents*2);
  },0)/100;
}
export function effectiveSlip(slip:Slip):Slip{
  const entries=slip.flowEntries;
  if(!entries?.length)return slip;
  const stake=flowStake(entries);
  const payout=flowPayout(entries,Math.max(1,slip.accumulatorBonus||1));
  return {...slip,stake,payout,multiplier:stake?payout/stake:slip.multiplier};
}

// Never overwrite the original target used by the remaining-payout calculator.
export function liveSummary(result:SlipResult):SlipResult{
  if(!result.slips.some(s=>s.flowEntries?.length||s.placed))return result;
  return summarizeStakes(result,result.slips.map(effectiveSlip));
}

function summarizeStakes(result:SlipResult,slips:Slip[]):SlipResult{
  const totalStake = slips.reduce((n,s) => n + s.stake,0);
  const plans = result.stakePlans ?? [];
  const bonusPlans = plans.filter(p => p.method === 'Bonus');
  const totalBonusAmount = !plans.length ? ((result.totalBonusAmount??0)>0 && slips.some(s=>s.bonusSlip) ? slips.reduce((n,s)=>n+(s.bonusSlip?s.stake:0),0) : result.totalBonusAmount??0) : bonusPlans.reduce((n,p) => n + (slips.find(s => s.stakePlanId === p.id && s.bonusSlip)?.stake ?? 0), 0);
  const totalNonBonusStake = totalStake - totalBonusAmount;
  // Same conservative minimum-ticket payout convention as generation, per original parameter group.
  const payout = !plans.length ? (slips.length?Math.min(...slips.map(s=>s.payout)):0) : plans.reduce((n,p) => {
    const group = slips.filter(s => s.stakePlanId === p.id);
    return n + (group.length ? Math.min(...group.map(s => s.payout)) : 0);
  },0);
  const profit = payout - totalNonBonusStake;
  return refreshFilterOutput({ ...result, slips,
    totalStake, totalNonBonusStake, payout, profit,
    profitability: totalStake ? payout / totalStake : 0,
    profitPercent: totalNonBonusStake ? profit / totalNonBonusStake * 100 : 0,
    lossPercent: totalStake ? (totalStake - payout) / totalStake * 100 : 0,
    bonusParameterCount: plans.length?bonusPlans.length:result.bonusParameterCount, totalBonusAmount }
  );
}

function columnsFor(matches: MatchInput[] | undefined) {
  // A missing/unpriced configured outcome must not be treated as covered.
  return (matches ?? []).map(m => ({
    match: `${m.home} vs ${m.away}`, outcomes: m.outcomeNames?.length ? m.outcomeNames : m.events.map(e => e.name),
    gain: m.events.length ? 1 / m.events.reduce((n,e) => n + 1 / e.multiplier,0) - 1 : 0
  })).sort((a,b) => a.gain - b.gain);
}

export function summarizeSelected(result: SlipResult, selected: readonly number[]): SlipResult {
  const plans = assertEditable(result);
  const chosen = [...new Set(selected)].map(i => byIndex(result,i));
  if (chosen.length < 2) throw new Error('Select at least two unplaced slips.');
  if (chosen.some(s => s.bonusSlip)) throw new Error('The bonus slip is protected. Select ordinary slips for summarization.');
  let slips = [...result.slips];
  let nextIndex = Math.max(-1,...slips.map(s => s.index)) + 1;
  let merged = false;
  for (const plan of plans) {
    const group = chosen.filter(s => s.stakePlanId === plan.id);
    if (group.length < 2) continue;
    const rows = summarizeEventRows(group.map(s => s.events), columnsFor(result.matches));
    if (rows.length >= group.length) continue;
    merged = true;
    const removed = new Set(group.map(s => s.index));
    const replacements = rows.map(events => ({ index: nextIndex++, events, stakePlanId: plan.id, bonusSlip: false,
      multiplier: 1, stake: 0, payout: 0 } satisfies Slip));
    slips = [...slips.filter(s => !removed.has(s.index)), ...replacements];
    slips = restakeGroup(slips, plan, new Set(replacements.map(s => s.index)));
  }
  if (!merged) throw new Error('No complete set of mutually exclusive outcomes can be summarized within the selection.');
  return refreshEditedTotals(result, slips);
}

export function markBonusSlip(result: SlipResult, index: number): SlipResult {
  const plans = assertEditable(result);
  const selected = byIndex(result,index);
  const plan = planFor(plans,selected);
  if (selected.bonusSlip && plan.method === 'Bonus') throw new Error('Bonus mode requires a bonus slip; select a different slip instead.');
  const previous = result.slips.find(s => s.stakePlanId === plan.id && s.bonusSlip && s !== selected);
  if (previous && !canEditSlip(previous)) throw new Error('The previous bonus slip has already been placed or has recorded stakes.');
  const aside = previous?.events.filter(e => e.bonusMatch) ?? [];
  if (aside.some(e => selected.events.some(other => other.match === e.match))) throw new Error('Remove the conflicting match from the new bonus slip first.');
  const mark = !selected.bonusSlip;
  let slips = result.slips.map(s => s === selected ? { ...s, bonusSlip: mark, events: [...s.events,...aside] } :
    s === previous ? { ...s, bonusSlip: false, events: s.events.filter(e => !e.bonusMatch) } : s);
  if (slips.some(s => !s.events.length)) throw new Error('A slip must contain at least one match event.');
  // The Bonus anchor changes the target for every editable slip in this parameter group.
  const affected = new Set(slips.filter(s => s.stakePlanId === plan.id && canEditSlip(s) &&
    (plan.method === 'Bonus' || s.index === index || s.index === previous?.index)).map(s => s.index));
  slips = restakeGroup(slips,plan,affected);
  return refreshEditedTotals(result,slips);
}

export function changeSlipEvent(result: SlipResult, index: number, event: SlipEvent, operation: 'add' | 'remove'): SlipResult {
  const plans = assertEditable(result);
  const slip = byIndex(result,index);
  const plan = planFor(plans,slip);
  let events: SlipEvent[];
  if (operation === 'add') {
    if (!event.match.trim() || !event.event.trim() || !Number.isFinite(event.multiplier) || event.multiplier <= 1) throw new Error('Enter a match, outcome and valid odds above 1.');
    if (slip.events.some(e => e.match.trim().toLocaleLowerCase() === event.match.trim().toLocaleLowerCase())) throw new Error('A slip can contain only one outcome per match.');
    events = [...slip.events,{match:event.match.trim(),event:event.event.trim(),multiplier:event.multiplier}];
  } else {
    events = slip.events.filter(e => e.match !== event.match || e.event !== event.event);
    if (events.length === slip.events.length) throw new Error('Event no longer exists.');
  }
  if (!events.length || !events.some(e => !e.bonusMatch)) throw new Error('A slip needs at least one ordinary match event.');
  let slips = result.slips.map(s => s === slip ? {...s, events} : s);
  const affected = new Set(slips.filter(s => s.stakePlanId === plan.id && canEditSlip(s) &&
    (s.index === index || (plan.method === 'Bonus' && slip.bonusSlip))).map(s => s.index));
  slips = restakeGroup(slips,plan,affected);
  return refreshEditedTotals(result,slips);
}

export function refreshFilterOutput(result: SlipResult, compiled?: FormulaEvaluator): SlipResult {
  const output = result.filterOutput;
  if (!output?.formula) return result;
  const evaluator = compiled ?? compileRanking(output.formula);
  const {score, colors} = evaluator.evaluate({
    slips: result.slips, matches: result.matches, params: output.params
  });
  return {
    ...result,
    slips: evaluator.hasHighlights ? result.slips.map((slip, position) => ({
      ...slip, highlightColor: colors.get(position)
    })) : result.slips,
    filterOutput: {...output, amount: score, visualOnly: evaluator.visualOnly || undefined}
  };
}

export function applyFormula(result: SlipResult, request: SlipRequest, compiled?: FormulaEvaluator): SlipResult {
  const {rankingFormula: formula, amount, method, minimumMultiplier, numberOfEventPerSlip, summarize} = request;
  if (!formula) return result;
  return refreshFilterOutput({
    ...result,
    filterOutput: {
      name: formula.name ?? 'Custom formula', formula, amount: null,
      params: {amount, method, minimumMultiplier, numberOfEventPerSlip, summarize}
    }
  }, compiled);
}
