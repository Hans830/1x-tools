import type { SlipResult } from './api';

type Slip = SlipResult['slips'][number];

// Match display names are also the settlement keys. IDs may differ across saved sets.
export function slipEventKey(slip: Slip): string {
  return JSON.stringify(slip.events.map(e => JSON.stringify([e.match, e.event])).sort());
}

export function mergeIdenticalSlips(slips: Slip[]): { slips: Slip[]; merged: boolean } {
  const groups = new Map<string, Slip[]>();
  for (const slip of slips) {
    const key = slipEventKey(slip);
    const group = groups.get(key);
    if (group) group.push(slip); else groups.set(key, [slip]);
  }
  const merged = groups.size < slips.length;
  const result = [...groups.values()].map((group, index): Slip => {
    const first = group[0]!;
    if (group.length === 1) return { ...first, index };
    const stake = group.reduce((n, s) => n + s.stake, 0);
    const payout = group.reduce((n, s) => n + s.payout, 0);
    const multiplier = stake ? group.reduce((n,s) => n + s.stake * s.multiplier, 0) / stake : first.multiplier;
    // Convert recorded flow odds to effective odds, because the merged ticket
    // can represent different accumulator bonuses and quoted prices.
    const flowEntries = group.flatMap(s => s.flowEntries?.length
      ? s.flowEntries.map(e => ({ amount: e.amount, multiplier: e.multiplier * (s.accumulatorBonus ?? 1) }))
      : s.placed ? [{ amount: s.stake, multiplier: s.multiplier }] : []);
    return { ...first, index, stake, payout, multiplier,
      highlightColor: group.find(s => s.highlightColor)?.highlightColor,
      bonusSlip: group.some(s => s.bonusSlip), placed: group.every(s => s.placed),
      stakePlanId: undefined, accumulatorBonus: undefined, baseStake: undefined,
      basePayout: undefined, flowMultiplier: undefined,
      flowEntries: flowEntries.length ? flowEntries : undefined };
  });
  // A merged ticket may belong to multiple original policies. Never assign
  // its entire stake to one of them; require a new explicit editing policy.
  return { merged, slips: merged ? result.map(s => ({ ...s, stakePlanId: undefined })) : result };
}
