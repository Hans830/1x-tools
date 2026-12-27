import { cacheGet, cacheSet, sha256Hex } from './cache';
import type { RankingFormula, FormulaParams } from './formula/FormulaEvaluator';

export type Method = 'Bonus' | 'Total' | 'payout';
/** Outcome labels are user-defined; the first three defaults are home win, draw, and away win. */
export type EventName = string;

export interface MatchInput {
  id: string;
  home: string;
  away: string;
  events: { name: EventName; multiplier: number }[];
  outcomeNames?: string[];
  multiplierText?: string;
  sport?: string;
  homeSport?: string;
  awaySport?: string;
  startTime?: string;
  fixtureDay?: string;
  setAside?: boolean;
  selectedForSlip?: boolean;
}

export interface SlipRequest {
  summarize: boolean;
  method: Method;
  amount: number;
  minimumMultiplier: number;
  numberOfEventPerSlip: number;
  matches: MatchInput[];
  rankingFormula?: RankingFormula;
}

/** Original stake-setting policy; one per generated parameter set. */
export interface StakePlan {
  id: string;
  method: Method;
  amount: number;
  minimumMultiplier: number;
}

export interface SlipResult {
  id: string;
  viewKey: string;
  requestHash: string;
  cached: boolean;
  createdAt: string;
  payout: number;
  totalStake: number;
  totalNonBonusStake: number;
  profit: number;
  profitability: number;
  /** Profit divided by stake before accumulator bonus, expressed as percent. */
  profitPercent: number;
  /** (total stake including bonus - payout) / total stake, expressed as percent. Can be negative on a net gain. */
  lossPercent: number;
  /** Number and nominal amount of Bonus-mode parameter sets with a positive amount. */
  bonusParameterCount?: number;
  totalBonusAmount?: number;
  /** Number of parent sets represented by this union; absent for a standalone set. */
  combinedFromCount?: number;
  constituentRequests?: SlipRequest[];
  locked?: boolean;
  stakePlans?: StakePlan[];
  originalStakePolicy?: Pick<StakePlan, 'method' | 'amount' | 'minimumMultiplier'>;
  manuallyEdited?: boolean;

  /** Full configured match outcomes used later to settle every generated slip. */
  matches?: MatchInput[];
  /** The outcome selected as having occurred for each match name. */
  settledEvents?: Record<string, string>;
  slips: {
    index: number;
    multiplier: number;
    stake: number;
    payout: number;
    placed?: boolean;
    highlightColor?: string;
    /** A bonus ticket never receives the accumulator bonus, even without an aside event. */
    bonusSlip?: boolean;
    stakePlanId?: string;
    accumulatorBonus?: number;
    baseStake?: number;
    basePayout?: number;
    /** Last multiplier selected while tracking this slip's payout flow. */
    flowMultiplier?: number;
    /** Each entry is the amount physically staked at that multiplier. */
    flowEntries?: { multiplier: number; amount: number; placedAt?: number }[];
    events: { match: string; matchId?: string; event: string; multiplier: number; bonusMatch?: boolean }[];
  }[];
    filterOutput?: {
        name: string;
        amount: number | null;
        visualOnly?: boolean;
        formula?: RankingFormula;
        params?: FormulaParams;
    };
}

function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (typeof value === 'object' && value !== null) {
    const object = value as Record<string, unknown>;
    return `{${Object.keys(object).filter((key) => object[key] !== undefined).sort()
      .map((key) => `${JSON.stringify(key)}:${canonical(object[key])}`).join(',')}}`;
  }
  return JSON.stringify(value) ?? 'null';
}

export async function slipRequestHash(request: SlipRequest, nonce?: string): Promise<string> {
  return sha256Hex(canonical({ generationVersion: 3, request, nonce }));
}

export async function findCachedSlipSet(hash: string): Promise<{ result: SlipResult | null; storedOnServer: boolean }> {
  const cacheKey = `${localStorage.getItem('bet:active-account') ?? 'anonymous'}:slipgen:${hash}`;
  const local = (): SlipResult | null => {
    const value = cacheGet(cacheKey);
    return value === null ? null : { ...(JSON.parse(value) as SlipResult), cached: true };
  };
  try {
    const response = await fetch(`/api/slip-cache/${encodeURIComponent(hash)}`);
    if (response.status === 404) return { result: local(), storedOnServer: false };
    if (!response.ok) throw new Error((await response.text()) || `Cache lookup failed (${response.status})`);
    const result = await response.json() as SlipResult;
    cacheSet(cacheKey, JSON.stringify(result));
    return { result: { ...result, cached: true }, storedOnServer: true };
  } catch (error) {
    const fallback = local();
    if (fallback !== null) return { result: fallback, storedOnServer: false };
    throw error;
  }
}

export function cacheSlipSet(hash: string, result: SlipResult): void {
  cacheSet(`${localStorage.getItem('bet:active-account') ?? 'anonymous'}:slipgen:${hash}`, JSON.stringify(result));
}
