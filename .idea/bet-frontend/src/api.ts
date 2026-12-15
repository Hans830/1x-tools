import { cacheGet, cacheSet, sha256Hex } from './cache';
import { validateMatchInputs } from './domain';

export type Method = 'Bonus' | 'Total' | 'payout';

export interface MatchInput {
  id: string;
  home: string;
  away: string;
  events: { name: 'HOME_WIN' | 'DRAW' | 'AWAY_WIN' | 'DUMMY'; multiplier: number }[];
  startTime?: string;
  setAside?: boolean;
}

export interface SlipRequest {
  summarize: boolean;
  method: Method;
  amount: number;
  minimumMultiplier: number;
  numberOfEventPerSlip: number;
  matches: MatchInput[];
}

export interface SlipResult {
  id: string;
  viewKey: string;
  requestHash: string;
  cached: boolean;
  payout: number;
  totalStake: number;
  totalNonBonusStake: number;
  profit: number;
  profitability: number;
  slips: {
    index: number;
    multiplier: number;
    stake: number;
    payout: number;
    events: { match: string; event: string; multiplier: number }[];
  }[];
}

export async function createSlips(request: SlipRequest): Promise<SlipResult> {
  const typedMatches = validateMatchInputs(request.matches);
  if (request.numberOfEventPerSlip < 1 || request.numberOfEventPerSlip > typedMatches.filter((match) => !match.setAside).length) {
    throw new Error('Matches per slip must be between 1 and the number of regular matches.');
  }
  const cacheKey = `slipgen:${await sha256Hex(JSON.stringify(request))}`;
  const localHit = cacheGet(cacheKey);
  if (localHit !== null) {
    const result = JSON.parse(localHit) as SlipResult;
    return { ...result, cached: true };
  }
  const compressed = await new Response(new Blob([JSON.stringify(request)]).stream().pipeThrough(new CompressionStream('gzip'))).blob();
  const response = await fetch('/api/slips/generate', {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'Content-Encoding': 'gzip' }, body: compressed,
  });
  if (!response.ok) throw new Error((await response.text()) || `Slip generation failed (${response.status})`);
  const result = await response.json() as SlipResult;
  cacheSet(cacheKey, JSON.stringify(result));
  return result;
}

