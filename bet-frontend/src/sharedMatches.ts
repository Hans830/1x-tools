import type { MatchInput, SlipRequest } from './api';

const normalized = (s: string) => s.trim().toLowerCase();
export function matchKey(m: MatchInput): string {
    return m.home.trim() && m.away.trim()
        ? JSON.stringify([normalized(m.home), normalized(m.away), ...(m.startTime ? [m.startTime] : [])]) : `id:${m.id}`;
}
export function uniqueMatches(matches: MatchInput[]): MatchInput[] {
    return [...new Map(matches.map(m => [matchKey(m), m])).values()];
}
export type SharedOdds = Record<string, Pick<MatchInput, 'events' | 'outcomeNames' | 'multiplierText'>>;
export function applySharedOdds(m: MatchInput, odds: SharedOdds): MatchInput {
    const shared = odds[matchKey(m)];
    return shared ? {...m, ...shared} : m;
}
// Keep each constituent's selection and set-aside flags, and its selected outcomes.
export function refreshRequest(request: SlipRequest, odds: SharedOdds): SlipRequest {
    return {...request, matches: request.matches.filter(m => m.selectedForSlip !== false).map(m => {
        const current = applySharedOdds(m, odds);
        const names = new Set(m.events.map(e => e.name));
        return {...current, events: current.events.filter(e => names.has(e.name)), multiplierText: undefined};
    })};
}
