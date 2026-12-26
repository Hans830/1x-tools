import {Workspace,ResultArchive,type Section} from '../Workspace';
import {LedgerProvider,LedgerSet,PlacementControl,useTickets} from '../LedgerLink';
import {asideTiming} from '../asideTiming';
import {Kickoff,type Tracked} from '../Kickoff';
import {withFeed,fromFeed,fixtureLabel,forSet,keyFor,resultRecord,restoreResults} from '../matchResults';
import {stakeText, stakeCopy} from '../stakeDisplay';
import {useCallback, useEffect, useMemo, useRef, useState, type JSX, type KeyboardEvent} from 'react';
import {
    cacheSlipSet,
    findCachedSlipSet,
    slipRequestHash,
    type MatchInput,
    type Method,
    type SlipRequest,
    type SlipResult
} from '../api';
import {allRecords, deleteRecord, putRecord, type LocalRecord} from '../localStore';
import {startPeriodicSync, subscribeSync, syncNow, type SyncStatus} from '../sync';
import {generateSlipSet, validateMatchInputs, newViewKey} from '../domain';
import {applyFormula, attachLegacyPlan, canEditSlip, changeSlipEvent, markBonusSlip, summarizeSelected, type SlipEvent} from '../slipEdits';

import {evaluateMathExpression} from '../math';
import {applySharedOdds, matchKey, uniqueMatches, refreshRequest, type SharedOdds} from '../sharedMatches';
import {mergeIdenticalSlips} from '../combineSlips';
import { FormulaPicker } from '../formula/FormulaPicker';
import { type RankingFormula } from '../formula/FormulaEvaluator';

/* ==========================================================================
 * 1. Types & constants
 * ======================================================================== */

const DEFAULT_OUTCOMES = ['Home win', 'Draw', 'Away win'];
export type SportInfo = { name: string; events: string[] };
export const DEFAULT_SPORTS: SportInfo[] = [
    {name: 'Basketball', events: ['Home win', 'Away win']},
    {name: 'Football', events: [...DEFAULT_OUTCOMES]},
    {name: 'Tennis', events: ['Home win', 'Away win']},
    {name: 'Ice hockey', events: [...DEFAULT_OUTCOMES]},
    {name: 'Baseball', events: ['Home win', 'Away win']},
    {name: 'Volleyball', events: ['Home win', 'Away win']},
    {name: 'Other', events: [...DEFAULT_OUTCOMES]},
];

type TeamInfo = { name: string; sport: string };
type Slip = SlipResult['slips'][number];
type FlowEntry = NonNullable<Slip['flowEntries']>[number];

type SavedSlip = {
    result: SlipResult;
    request: SlipRequest;
    extraRequests?: SlipRequest[];
    combinedFromCount?: number;
    constituentRequests?: SlipRequest[];
};
type DraftPayload = {
    result?: SlipResult;
    request: SlipRequest;
    extraRequests?: SlipRequest[];
    replacesId?: string;
    combinedFromCount?: number;
    constituentRequests?: SlipRequest[];
};
type SetRecord = LocalRecord<SavedSlip | DraftPayload>;

type ParamSettings = {
    method: Method;
    amount: string;
    eventsPerSlip: string;
    minimum: string;
    summarize: boolean
};
type ExtraSettings = ParamSettings & { id: string };

const STAKE_MODES = ['Bonus', 'Total', 'payout'] as const;
const DEFAULT_PARAMS: ParamSettings = {
    method: 'Bonus',
    amount: '100',
    eventsPerSlip: '1',
    minimum: '1.01',
    summarize: false
};

const DAY_MS = 86_400_000;
const ARCHIVE_AFTER_DAYS = 30;
const DRAFT_TTL_DAYS = 30;

const NO_MATCH_SCORE = 99;

/* ==========================================================================
 * 2. Small generic helpers
 * ======================================================================== */

const nowIso = (): string => new Date().toISOString();

function localDate(date: Date): string {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
}

const errorMessage = (e: unknown): string => e instanceof Error ? e.message : String(e);
const isOlderThan = (iso: string, days: number): boolean => Date.now() - Date.parse(iso) >= days * DAY_MS;
const newDraftId = (): string => `draft-${crypto.randomUUID()}`;
const activeAccount = (): string => localStorage.getItem('bet:active-account') ?? 'anonymous';
const resultOf = (record: SetRecord): SlipResult | undefined => (record.payload as { result?: SlipResult }).result;

function money(value: number): string {
    return value.toLocaleString(undefined, {minimumFractionDigits: 2, maximumFractionDigits: 2});
}

function formatMultiplier(value: number): string {
    return value.toFixed(3).replace(/\.?0+$/, '');
}

function formatOutcome(name: string): string {
    return name.replaceAll('_', ' ').replace(/\b\w/g, (letter) => letter.toUpperCase());
}

/* ==========================================================================
 * 3. Match / multiplier helpers
 * ======================================================================== */

function outcomeNames(match: MatchInput): string[] {
    return match.outcomeNames?.length ? match.outcomeNames : match.events.map((event) => event.name);
}

function initialMultiplierText(match: MatchInput): string {
    if (typeof match.multiplierText === 'string') return match.multiplierText;
    return outcomeNames(match)
        .map((name) => String(match.events.find((event) => event.name === name)?.multiplier ?? ''))
        .join(',');
}

function parseMultipliers(text: string, names: string[]): MatchInput['events'] {
    const parsed: MatchInput['events'] = [];
    let position = 0;
    for (const group of text.split(',')) {
        if (!group.trim()) {
            position += 1;
            continue;
        }
        for (const token of group.trim().split(/\s+/)) {
            const name = names[position];
            const validNumber = /^\d+(?:\.\d{1,3})?$/.test(token);
            parsed.push({
                name: name ?? `Invalid extra position ${position + 1}`,
                multiplier: validNumber ? Number(token) : Number.NaN
            });
            position += 1;
        }
    }
    return parsed;
}

function quoteLabel(match: MatchInput, name: string): string {
    const event = match.events.find((item) => item.name === name);
    return event && event.multiplier > 1 ? formatMultiplier(event.multiplier) : '—';
}

/** Expected profit (in %) of backing every quoted outcome, or null if nothing is quoted. */
function expectedProfitPercent(events: MatchInput['events']): number | null {
    const quoted = events.filter((event) => Number.isFinite(event.multiplier) && event.multiplier > 1);
    const inverseSum = quoted.reduce((sum, event) => sum + 1 / event.multiplier, 0);
    return inverseSum > 0 ? (1 / inverseSum - 1) * 100 : null;
}

function newMatch(): MatchInput {
    return {
        id: crypto.randomUUID(),
        home: '',
        away: '',
        events: [],
        outcomeNames: [...DEFAULT_OUTCOMES],
        multiplierText: ',,',
        selectedForSlip: true
    };
}

/** Returns the updated match after picking a team, or null when the choice is not allowed. */
function applyTeamChoice(match: MatchInput, side: 'home' | 'away', team: TeamInfo, sports: SportInfo[]): MatchInput | null {
    const otherSide = side === 'home' ? 'away' : 'home';
    const otherTeamName = match[otherSide].trim();
    if (otherTeamName && otherTeamName.toLocaleLowerCase() === team.name.trim().toLocaleLowerCase()) return null;
    const otherTeamSport = (side === 'home' ? match.awaySport : match.homeSport) ?? (otherTeamName ? match.sport : undefined);
    if (otherTeamSport && otherTeamSport.toLocaleLowerCase() !== team.sport.toLocaleLowerCase()) return null;

    const next = {...match, [side]: team.name, [`${side}Sport`]: team.sport, sport: team.sport};
    const previousSport = match.sport ?? (side === 'home' ? match.homeSport : match.awaySport);
    if (!previousSport || previousSport.toLocaleLowerCase() !== team.sport.toLocaleLowerCase()) {
        const defaults = sports.find((sport) => sport.name === team.sport)?.events ?? DEFAULT_OUTCOMES;
        const currentOdds = new Map(
            parseMultipliers(initialMultiplierText(match), outcomeNames(match))
                .filter((event) => Number.isFinite(event.multiplier))
                .map((event) => [event.name, String(event.multiplier)])
        );
        next.outcomeNames = [...defaults];
        next.multiplierText = defaults.map((name) => currentOdds.get(name) ?? '').join(',');
        next.events = parseMultipliers(next.multiplierText, defaults);
    }
    return next;
}

/* ==========================================================================
 * 4. Match sharing tokens
 * ======================================================================== */

async function encodeMatchToken(matches: MatchInput[]): Promise<string> {
    const stream = new Blob([JSON.stringify(matches)]).stream().pipeThrough(new CompressionStream('gzip'));
    const bytes = new Uint8Array(await new Response(stream).arrayBuffer());
    let binary = '';
    bytes.forEach(byte => binary += String.fromCharCode(byte));
    return 'z.' + btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
}

async function decodeMatchToken(token: string): Promise<MatchInput[]> {
    const compressed = token.startsWith('z.');
    const normalized = (compressed ? token.slice(2) : token).replaceAll('-', '+').replaceAll('_', '/');
    const binary = atob(normalized + '='.repeat((4 - normalized.length % 4) % 4));
    const bytes = Uint8Array.from(binary, char => char.charCodeAt(0));
    const text = compressed ? await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).text() : new TextDecoder().decode(bytes);
    const parsed = JSON.parse(text);
    const invalid = !Array.isArray(parsed) || parsed.length > 100
        || parsed.some(m => !m || typeof m.home !== 'string' || typeof m.away !== 'string' || !Array.isArray(m.events));
    if (invalid) throw new Error('This match share token is invalid.');
    return parsed.map(m => ({...m, id: crypto.randomUUID()} as MatchInput));
}

/* ==========================================================================
 * 5. Slip / flow maths
 * ======================================================================== */

const eventId = (event: { match: string; event: string }): string => `${event.match}\u001f${event.event}`;

function accumulatorBonusOf(slip: Slip): number {
    return slip.accumulatorBonus && slip.accumulatorBonus > 1 ? slip.accumulatorBonus : 1;
}

function flowPayout(entries: FlowEntry[], bonus: number): number {
    return entries.reduce((sum, item) => sum + item.amount * item.multiplier * bonus, 0);
}

function flowStake(entries: FlowEntry[]): number {
    return entries.reduce((sum, item) => sum + item.amount, 0);
}

function amountToReach(payout: number, multiplier: number, bonus: number): string {
    const raw = payout / (multiplier * bonus);
    return String(Math.max(0, raw));
}

type SettlementStatus = 'WON' | 'LOST' | 'PENDING';

/** Outcome names are compared in a normalised form so "Home win", "Home Win" and "home_win" all match. */
const normalizeOutcome = (name: string): string => name.replaceAll('_', ' ').trim().toLocaleLowerCase();

function eventStatus(event: Slip['events'][number], settled: Record<string, string> | undefined): SettlementStatus {
    const winner = settled?.[event.match];
    if (!winner || (fromFeed(settled,event.match) && !['home win','draw','away win'].includes(normalizeOutcome(event.event)))) return 'PENDING';
    return normalizeOutcome(winner) === normalizeOutcome(event.event) ? 'WON' : 'LOST';
}

/** A slip is lost as soon as one event is lost, and won only once every event has won. */
function slipStatus(slip: Slip, settled: Record<string, string> | undefined): SettlementStatus {
    const statuses = slip.events.map((event) => eventStatus(event, settled));
    if (statuses.includes('LOST')) return 'LOST';
    return statuses.length > 0 && statuses.every((status) => status === 'WON') ? 'WON' : 'PENDING';
}

function replaceSlip(result: SlipResult, slipIndex: number, patch: Partial<Slip>): SlipResult {
    return {...result, slips: result.slips.map((item) => item.index === slipIndex ? {...item, ...patch} : item)};
}

function countMatchAppearances(slips: Slip[]): Map<string, number> {
    const appearances = new Map<string, number>();
    for (const slip of slips) {
        for (const match of new Set(slip.events.map((event) => event.match))) {
            appearances.set(match, (appearances.get(match) ?? 0) + 1);
        }
    }
    return appearances;
}

function orderSlips(result: SlipResult): { slip: Slip; position: number; events: Slip['events'] }[] {
    const appearances = countMatchAppearances(result.slips);
    return [...result.slips]
        .sort((a, b) => b.events.length - a.events.length || a.index - b.index)
        .map((slip, position) => ({
            slip,
            position,
            events: [...slip.events].sort((a, b) => (appearances.get(b.match) ?? 0) - (appearances.get(a.match) ?? 0))
        }));
}

/* ==========================================================================
 * 6. Slip-set merging
 * ======================================================================== */

function withSetMetadata(result: SlipResult, requests: SlipRequest[], combinedFromCount = result.combinedFromCount): SlipResult {
    const bonusRequests = requests.filter((request) => request.method === 'Bonus' && request.amount > 0);
    return {
        ...attachLegacyPlan(result, result.originalStakePolicy ?? (requests.length === 1 ? requests[0] : undefined)),
        bonusParameterCount: result.bonusParameterCount ?? bonusRequests.length,
        totalBonusAmount: result.totalBonusAmount ?? bonusRequests.reduce((sum, request) => sum + request.amount, 0),
        ...(combinedFromCount ? {combinedFromCount} : {})
    };
}

function uniteResults(results: SlipResult[], request: SlipRequest): SlipResult {
    const sum = (pick: (item: SlipResult) => number): number => results.reduce((total, item) => total + pick(item), 0);
    const totalStake = sum(item => item.totalStake);
    const totalNonBonusStake = sum(item => item.totalNonBonusStake);
    const payout = sum(item => item.payout);
    const profit = sum(item => item.profit);
    // Preserve distinct policies unless identical tickets are actually merged.
    const allPlansKnown = results.every(r => r.stakePlans?.length);
    const stakePlans = results.flatMap((r, i) => (r.stakePlans ?? []).map(p => ({...p, id: `${i}:${p.id}`})));
    const {slips, merged} = mergeIdenticalSlips(results.flatMap((r, i) => r.slips.map(s => ({...s,
        stakePlanId: allPlansKnown ? `${i}:${s.stakePlanId}` : undefined
    }))));
    return {
        id: crypto.randomUUID(),
        viewKey: newViewKey(),
        requestHash: results.map(r => r.requestHash).join('.'),
        cached: false,
        createdAt: nowIso(),
        payout,
        totalStake,
        totalNonBonusStake,
        profit,
        profitability: totalStake ? payout / totalStake : 0,
        profitPercent: totalNonBonusStake ? profit / totalNonBonusStake * 100 : 0,
        lossPercent: totalStake ? (totalStake - payout) / totalStake * 100 : 0,
        matches: request.matches,
        slips,
        ...(allPlansKnown && !merged ? {stakePlans} : {}),
        bonusParameterCount: results.reduce((total, item) => total + (item.bonusParameterCount ?? 0), 0),
        totalBonusAmount: sum(item => item.totalBonusAmount ?? 0),
        combinedFromCount: results.reduce((total, item) => total + (item.combinedFromCount ?? 1), 0)
    };
}

/* ==========================================================================
 * 7. Request / draft builders
 * ======================================================================== */

function paramsFromRequest(request: Partial<SlipRequest>): ParamSettings {
    return {
        method: request.method ?? 'Bonus',
        amount: String(request.amount ?? 100),
        eventsPerSlip: String(request.numberOfEventPerSlip ?? 1),
        minimum: String(request.minimumMultiplier ?? 1.01),
        summarize: Boolean(request.summarize)
    };
}

/** Lenient conversion used for drafts: invalid amounts become 0. */
function toLooseRequest(
    params: ParamSettings,
    matches: MatchInput[],
    rankingFormula?: RankingFormula
): SlipRequest {
    return {
        summarize: params.summarize,
        method: params.method,
        amount: Number(evaluateMathExpression(params.amount) ?? 0),
        minimumMultiplier: Number(params.minimum),
        numberOfEventPerSlip: Number(params.eventsPerSlip),
        matches,
        rankingFormula
    };
}

/** Strict conversion used for generation: the amount formula must be a positive number. */
function toStrictRequest(
    params: ParamSettings,
    matches: MatchInput[],
    rankingFormula?: RankingFormula
): SlipRequest {
    const parsed = evaluateMathExpression(params.amount);
    if (parsed === null || parsed <= 0) throw new Error('Every parameter set needs a valid positive amount formula.');
    return {...toLooseRequest(params, matches, rankingFormula), amount: parsed};
}

function buildDraftPayload(args: {
    primary: ParamSettings;
    extras: ExtraSettings[];
    matches: MatchInput[];
    rankingFormula?: RankingFormula;
    result?: SlipResult | null;
    replacesId?: string;
}): DraftPayload {
    const {primary, extras, matches, rankingFormula, result, replacesId} = args;
    return {
        request: toLooseRequest(primary, matches, rankingFormula),
        extraRequests: extras.map(extra =>
            toLooseRequest(extra, matches, rankingFormula)
        ),
        ...(result ? {result} : {}),
        ...(replacesId ? {replacesId} : {})
    };
}

function validateSelection(matches: MatchInput[]): MatchInput[] {
    const selected = matches.filter(m => m.selectedForSlip !== false);
    if (!selected.length) throw new Error('Select at least one match for slip generation.');
    const playsItself = selected.some(m => m.home.trim() && m.away.trim()
        && m.home.trim().toLocaleLowerCase() === m.away.trim().toLocaleLowerCase());
    if (playsItself) throw new Error('A team cannot play against itself.');
    validateMatchInputs(selected);
    return selected;
}

async function resolveSlipSet(request: SlipRequest, forceNew: boolean): Promise<SlipResult> {
    let hash = await slipRequestHash(request, forceNew ? crypto.randomUUID() : undefined);
    let item: SlipResult | null = null;
    if (!forceNew) {
        try {
            item = (await findCachedSlipSet(hash))?.result ?? null;
        } catch { /* generate offline */
        }
    }
    if (item?.manuallyEdited) {
        item = null;
        hash = await slipRequestHash(request, crypto.randomUUID());
    }
    if (!item) {
        item = generateSlipSet(request, hash);
        cacheSlipSet(hash, item);
    } else {
        item = applyFormula(item, request);
    }
    const hasBonus = request.method === 'Bonus' && request.amount > 0;
    return {...item, bonusParameterCount: hasBonus ? 1 : 0, totalBonusAmount: hasBonus ? (item.totalBonusAmount ?? request.amount) : 0};
}

async function writeDraft(id: string, payload: DraftPayload, createdAt?: string): Promise<void> {
    const ts = nowIso();
    await putRecord({id, kind: 'slip-draft', createdAt: createdAt ?? ts, updatedAt: ts, localOnly: true, payload});
}

async function writeSlipSet(result: SlipResult, payload: SavedSlip & { replacesId?: string }): Promise<void> {
    if (result.manuallyEdited) cacheSlipSet(result.requestHash, result);
    await putRecord({
        id: `slip-${result.id}`,
        kind: 'slip-set',
        createdAt: result.createdAt,
        updatedAt: nowIso(),
        payload
    });
}

/* ==========================================================================
 * 8. History / filtering helpers
 * ======================================================================== */

type SetStatus = 'draft' | 'archived' | 'saved';

function setStatusOf(record: SetRecord): SetStatus {
    if (record.kind === 'slip-draft') return 'draft';
    return isOlderThan(record.createdAt, ARCHIVE_AFTER_DAYS) ? 'archived' : 'saved';
}

function buildSavedRecords(history: SetRecord[], remote: SlipResult[]): SetRecord[] {
    const local = history.filter(r => r.kind === 'slip-set');
    const localIds = new Set(local.map(r => (r.payload as SavedSlip).result.id));
    const remoteOnly = remote.filter(r => !localIds.has(r.id)).map(result => ({
        id: `remote-${result.id}`,
        kind: 'slip-set' as const,
        createdAt: result.createdAt,
        updatedAt: result.createdAt,
        payload: {result, request: result.constituentRequests?.[0] ?? {} as SlipRequest, constituentRequests: result.constituentRequests && result.constituentRequests.length > 1 ? result.constituentRequests : undefined}
    }));
    return [...local, ...remoteOnly];
}

function filterSets(records: SetRecord[], filters: { status: string; from: string; to: string }): SetRecord[] {
    return records.filter(record => {
        const result = resultOf(record);
        const date = (record.kind === 'slip-draft' ? record.createdAt : result?.createdAt ?? record.createdAt).slice(0, 10);
        const status = setStatusOf(record);
        return (filters.status === 'all' || filters.status === status)
            && (!filters.from || date >= filters.from)
            && (!filters.to || date <= filters.to);
    }).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

type GlobalMatchRow = { outcomes: Set<string>; resultValue: string };

function collectGlobalMatches(records: SetRecord[], globalOutcomes: Record<string, string>): (readonly [string, GlobalMatchRow])[] {
    const rows = new Map<string, GlobalMatchRow>();
    const rowFor = (name: string): GlobalMatchRow => {
        const row = rows.get(name) ?? {outcomes: new Set<string>(), resultValue: ''};
        rows.set(name, row);
        return row;
    };
    const withResults = records.filter(r =>
        (r.kind === 'slip-set' && !isOlderThan(r.createdAt, ARCHIVE_AFTER_DAYS)) || Boolean(resultOf(r)));
    for (const record of withResults) {
        const result = resultOf(record);
        if (!result) continue;
        for (const m of result.matches ?? []) {
            const name = `${m.home} vs ${m.away}`;
            const row = rowFor(keyFor(result,name));
            outcomeNames(m).forEach(outcome => row.outcomes.add(outcome));
            row.resultValue = row.resultValue || result.settledEvents?.[name] || '';
        }
        for (const slip of result.slips) {
            for (const e of slip.events) {
                const row = rowFor(keyFor(result,e.match));
                row.outcomes.add(e.event);
                row.resultValue = row.resultValue || result.settledEvents?.[e.match] || '';
            }
        }
    }
    return [...rows.entries()]
        .map(([name, value]) => [name, {...value, resultValue: globalOutcomes[name] ?? value.resultValue}] as const)
        .sort((a, b) => Number(Boolean(a[1].resultValue)) - Number(Boolean(b[1].resultValue)) || a[0].localeCompare(b[0]));
}

function placedAmounts(result: SlipResult): number[] {
    return result.slips.filter(slip => slip.placed)
        .flatMap(slip => slip.flowEntries?.length ? slip.flowEntries.map(entry => entry.amount) : [slip.stake]);
}

function displayResultFor(record: SetRecord, globalOutcomes: Record<string, string>): SlipResult | null {
    const data = record.payload as SavedSlip | DraftPayload;
    const result = data.result;
    if (!result) return null;
    return {
        ...withSetMetadata(result, [data.request, ...(data.extraRequests ?? [])], result.combinedFromCount ?? data.combinedFromCount),
        settledEvents: forSet(result,globalOutcomes)
    };
}

/* ==========================================================================
 * 9. Team search
 * ======================================================================== */

function withinOneEdit(left: string, right: string): boolean {
    if (Math.abs(left.length - right.length) > 1) return false;
    let i = 0;
    let j = 0;
    let edits = 0;
    while (i < left.length && j < right.length) {
        if (left[i] === right[j]) {
            i += 1;
            j += 1;
            continue;
        }
        if (++edits > 1) return false;
        if (left.length > right.length) i += 1;
        else if (right.length > left.length) j += 1;
        else {
            i += 1;
            j += 1;
        }
    }
    return edits + Number(i < left.length || j < right.length) <= 1;
}

function fuzzySubstring(name: string, token: string): boolean {
    for (const word of name.split(/\s+/)) {
        for (let start = 0; start < word.length; start += 1) {
            for (const length of [token.length - 1, token.length, token.length + 1]) {
                if (length > 0 && start + length <= word.length && withinOneEdit(word.slice(start, start + length), token)) return true;
            }
        }
    }
    return false;
}

function scoreTeamName(name: string, token: string): number {
    if (!token || name.startsWith(token)) return 0;
    if (name.includes(token)) return 1;
    const fuzzy = token.length >= 4 ? fuzzySubstring(name, token) : withinOneEdit(name.slice(0, token.length + 1), token);
    return fuzzy ? 2 : NO_MATCH_SCORE;
}

function searchTeams(teams: TeamInfo[], query: string, otherSport?: string): TeamInfo[] {
    const token = query.trim().toLocaleLowerCase();
    const sport = otherSport?.toLocaleLowerCase();
    return teams
        .filter((team) => !sport || team.sport.toLocaleLowerCase() === sport)
        .map((team) => ({team, score: scoreTeamName(team.name.toLocaleLowerCase(), token)}))
        .filter((entry) => entry.score < NO_MATCH_SCORE)
        .sort((a, b) => a.score - b.score || a.team.name.localeCompare(b.team.name))
        .slice(0, 7)
        .map((entry) => entry.team);
}

/* ==========================================================================
 * 10. Flow panel (partial stakes tracker for one slip)
 * ======================================================================== */

function useFlowPanel(result: SlipResult, slip: Slip, onChange?: (result: SlipResult) => void) {
    const [open, setOpen] = useState(false);
    const [minimized, setMinimized] = useState(false);
    const bonus = accumulatorBonusOf(slip);
    const defaultMultiplier = Math.max(1.001, slip.multiplier / bonus);
    const [multiplier, setMultiplier] = useState(String(slip.flowMultiplier ?? defaultMultiplier));
    const [amount, setAmount] = useState('');
    const entries = slip.flowEntries ?? [];
    const remainingPayout = slip.payout - flowPayout(entries, bonus);
    const activeDefault = slip.flowMultiplier ?? entries.at(-1)?.multiplier ?? defaultMultiplier;
    const multiplierValue = Number(multiplier);
    const multiplierValid = Number.isFinite(multiplierValue) && multiplierValue > 1;
    const stakeValue = evaluateMathExpression(amount);
    const stakeValid = stakeValue !== null && stakeValue > 0;
    const requiredStake = multiplierValid ? remainingPayout / (multiplierValue * bonus) : 0;
    const patchSlip = (patch: Partial<Slip>): void => onChange?.(replaceSlip(result, slip.index, patch));

    const toggle = (): void => {
        if (open) {
            setMinimized((value) => !value);
            return;
        }
        setMultiplier(String(activeDefault));
        setAmount(amountToReach(remainingPayout, activeDefault, bonus));
        setOpen(true);
        setMinimized(false);
    };
    const changeMultiplier = (value: string): void => {
        setMultiplier(value);
        const next = Number(value);
        if (Number.isFinite(next) && next > 1) {
            setAmount(amountToReach(remainingPayout, next, bonus));
            patchSlip({flowMultiplier: next});
        }
    };
    const recordStake = (): void => {
        if (!multiplierValid || stakeValue === null || stakeValue <= 0) return;
        patchSlip({
            flowMultiplier: multiplierValue,
            flowEntries: [...entries, {multiplier: multiplierValue, amount: stakeValue}]
        });
        const nextRemaining = remainingPayout - stakeValue * multiplierValue * bonus;
        setAmount(amountToReach(nextRemaining, multiplierValue, bonus));
    };
    const removeEntry = (index: number): void => {
        const nextEntries = entries.filter((_, entryIndex) => entryIndex !== index);
        const nextMultiplier = nextEntries.at(-1)?.multiplier ?? defaultMultiplier;
        setMultiplier(String(nextMultiplier));
        setAmount(amountToReach(slip.payout - flowPayout(nextEntries, bonus), nextMultiplier, bonus));
        patchSlip({flowMultiplier: nextMultiplier, flowEntries: nextEntries});
    };
    const deleteFlow = (): void => {
        if (entries.length && !window.confirm('Delete this non-empty flow? Recorded stakes will be removed.')) return;
        patchSlip({flowEntries: [], flowMultiplier: undefined});
        setOpen(false);
        setMinimized(false);
    };

    return {
        open, minimized, setMinimized, bonus, entries, remainingPayout, requiredStake,
        multiplier, amount, setAmount, stakeValue, stakeValid, multiplierValid,
        toggle, changeMultiplier, recordStake, removeEntry, deleteFlow
    };
}

function FlowCompactBar({slip, entries, remainingPayout, editable, onShow, onDelete}: {
    slip: Slip;
    entries: FlowEntry[];
    remainingPayout: number;
    editable: boolean;
    onShow: () => void;
    onDelete: () => void;
}): JSX.Element {
    const staked = flowStake(entries);
    const paid = slip.payout - remainingPayout;
    return <div className="flow-compact">
        <button type="button" className="calculator-open" onClick={onShow}>Show flow</button>
        <button type="button" className="calculator-open" disabled={!editable} onClick={onDelete}>Delete flow</button>
        <span className="flow-summary-text">
            Payout {money(paid)} · Stake {stakeText(staked)} · Relative {staked ? (paid / staked).toFixed(3) : '—'}
        </span>
    </div>;
}

function FlowEntriesList({entries, bonus, editable, onUndo}: {
    entries: FlowEntry[];
    bonus: number;
    editable: boolean;
    onUndo: (index: number) => void;
}): JSX.Element {
    return <ol className="flow-entries">{entries.map((entry, index) => <li
        key={`${index}-${entry.multiplier}-${entry.amount}`}>
        <span>{stakeText(entry.amount)} at {formatMultiplier(entry.multiplier)}×{bonus > 1 ? ` · effective ${stakeText(entry.amount * bonus)}` : ''}</span>
        <strong>{money(entry.amount * entry.multiplier * bonus)} payout</strong>
        {editable &&
            <button type="button" title="Remove this recorded stake" onClick={() => onUndo(index)}>Undo</button>}
    </li>)}</ol>;
}

function SlipFlowPanel({result, slip, editable, onChange}: {
    result: SlipResult;
    slip: Slip;
    editable: boolean;
    onChange?: (result: SlipResult) => void;
}): JSX.Element | null {
    const flow = useFlowPanel(result, slip, onChange);
    const {open, minimized, bonus, entries, remainingPayout} = flow;
    if (!editable) {
        if (!entries.length) return null;

        return <div className="flow-section">
            <div className="flow-compact">
                <button
                    type="button"
                    className="calculator-open"
                    onClick={flow.toggle}
                >
                    {open && !minimized ? 'Hide flow' : 'Show flow'}
                </button>

                <span className="flow-summary-text">
                Payout {money(slip.payout - remainingPayout)}
                    {' · '}Stake {stakeText(flowStake(entries))}
            </span>
            </div>

            {open && !minimized &&
                <FlowEntriesList
                    entries={entries}
                    bonus={bonus}
                    editable={false}
                    onUndo={flow.removeEntry}
                />
            }
        </div>;
    }

    return <div className="flow-section">
        {(entries.length > 0 && !open) || (open && minimized)
            ? <FlowCompactBar
                slip={slip}
                entries={entries}
                remainingPayout={remainingPayout}
                editable={editable}
                onShow={flow.toggle}
                onDelete={flow.deleteFlow}
            />
            : <button
                type="button"
                className={`calculator-open flow-toggle ${open ? 'active' : ''}`}
                onClick={flow.toggle}
                disabled={!editable && !open}
            >
                {!open ? 'Create new flow' : 'Minimize flow'}
            </button>
        }
        {!open && entries.length === 0 &&
            <small className="muted compact">
                No flow means the default stake was placed.
            </small>
        }
        {open && !minimized && <section className="flow-panel" aria-label={`Payout flow for slip ${slip.index + 1}`}>
            <header>
                <div>
                    <strong>Enter stake records</strong>
                    <small>Target
                        payout: {money(slip.payout)}{bonus > 1 ? ` · accumulator ×${bonus.toFixed(2)}` : ''}</small>
                </div>
                <button type="button" className="flow-close" onClick={() => flow.setMinimized(true)}
                        aria-label="Minimize flow">−
                </button>
            </header>
            <div className="flow-inputs">
                <label className="field"><span>Current multiplier (excluding bonus)</span>
                    <input type="number" min="1.001" step="0.001" value={flow.multiplier} disabled={!editable}
                           onChange={(event) => flow.changeMultiplier(event.target.value)}/>
                </label>
                <label className="field"><span>Amount to stake now</span>
                    <div className="formula-input-wrap">
                        <input type="text" inputMode="decimal" value={flow.amount} placeholder="e.g. (20+5)/2"
                               disabled={!editable || remainingPayout <= 0}
                               onChange={(event) => flow.setAmount(event.target.value)}
                               onKeyDown={event => {
                                   if (event.key === 'Enter') {
                                       event.preventDefault();
                                       flow.recordStake();
                                   }
                               }}/>
                        {flow.stakeValue !== null && <small className="calc-preview">= {stakeText(flow.stakeValue)}</small>}
                    </div>
                </label>
            </div>
            <div className={`flow-remaining ${remainingPayout < 0 ? 'over-target' : ''}`}>
                <span>Payout remaining</span><strong>{money(remainingPayout)}</strong>
                <small>Stake needed at this multiplier: {stakeText(flow.requiredStake)}</small>
            </div>
            {bonus > 1 && <p className="muted compact flow-bonus-note">
                Each amount entered is multiplied by the {bonus.toFixed(2)} accumulator bonus before calculating its
                payout contribution.
            </p>}
            <button type="button" className="primary flow-record" onClick={flow.recordStake}
                    disabled={!editable || !flow.multiplierValid || !flow.stakeValid || remainingPayout <= 0}>Record
                stake
            </button>
            {entries.length > 0 &&
                <FlowEntriesList entries={entries} bonus={bonus} editable={editable} onUndo={flow.removeEntry}/>}
        </section>}
    </div>;
}

/* ==========================================================================
 * 11. Team picker
 * ======================================================================== */

function NewTeamDialog({name, sports, sport, lockedSport, onSportChange, onSave, onCancel}: {
    name: string;
    sports: SportInfo[];
    sport: string;
    lockedSport?: string;
    onSportChange: (sport: string) => void;
    onSave: () => void;
    onCancel: () => void;
}): JSX.Element {
    const lowered = lockedSport?.toLocaleLowerCase();
    const options = lowered ? sports.filter((s) => s.name.toLocaleLowerCase() === lowered) : sports;
    const needsExtraOption = Boolean(lowered) && !sports.some((s) => s.name.toLocaleLowerCase() === lowered);
    return <div className="team-dialog-backdrop" role="presentation">
        <section className="team-dialog" role="dialog" aria-modal="true" aria-labelledby="team-dialog-title">
            <h3 id="team-dialog-title">Save new team?</h3>
            <p className="muted">Add <strong>{name}</strong> to this device’s team list.</p>
            <label className="field"><span>Sport</span>
                <select autoFocus={!lockedSport} value={sport} disabled={Boolean(lockedSport)}
                        onChange={(event) => onSportChange(event.target.value)}
                        onKeyDown={(event) => {
                            if (event.key === 'Enter'||(event.key==='Tab'&&!event.shiftKey)) {
                                event.preventDefault();
                                onSave();
                            }
                        }}>
                    {options.map((s) => <option key={s.name}>{s.name}</option>)}
                    {needsExtraOption && <option>{lockedSport}</option>}
                </select>
            </label>
            <div className="team-dialog-actions">
                <button type="button" onClick={onCancel}>Cancel</button>
                <button autoFocus={Boolean(lockedSport)} type="button" className="primary" onKeyDown={e=>{if(e.key==='Tab'&&!e.shiftKey){e.preventDefault();onSave()}}} onClick={onSave}>Save team</button>
            </div>
        </section>
    </div>;
}

function TeamPicker({label, value, teams, sports, otherSport, onChange, onChooseTeam, onCreateTeam}: {
    label: string;
    value: string;
    teams: TeamInfo[];
    sports: SportInfo[];
    otherSport?: string;
    onChange: (value: string) => void;
    onChooseTeam: (team: TeamInfo) => void;
    onCreateTeam: (team: TeamInfo) => void;
}): JSX.Element {
    const [query, setQuery] = useState(value);
    const [open, setOpen] = useState(false);
    const teamInput=useRef<HTMLInputElement>(null);
    const skipBlur=useRef(false);
    const advance=useRef(false);
    function focusNext(){
        const inputs=Array.from(teamInput.current?.closest('.match-card')?.querySelectorAll<HTMLInputElement>('input:not([type=checkbox])')??[]);
        const next=inputs[inputs.indexOf(teamInput.current!)+1];
        requestAnimationFrame(()=>next?.focus());
    }
    const [pendingName, setPendingName] = useState('');
    const sportPreferenceKey = `bet:last-team-sport:${activeAccount()}`;
    const [newSport, setNewSport] = useState(otherSport ?? localStorage.getItem(sportPreferenceKey) ?? 'Basketball');

    useEffect(() => setQuery(value), [value]);
    useEffect(() => {
        if (otherSport) {
            setNewSport(otherSport);
            return;
        }
        if (!sports.some((sport) => sport.name === newSport) && sports[0]) setNewSport(sports[0].name);
    }, [sports, newSport, otherSport, sportPreferenceKey]);

    const matches = useMemo(() => searchTeams(teams, query, otherSport), [query, teams, otherSport]);

    const choose = (team: TeamInfo): void => {
        setQuery(team.name);
        onChange(team.name);
        onChooseTeam(team);
        setOpen(false);
    };
    const submitName = (): void => {
        const name = query.trim();
        if (!name) return;
        const existing = teams.find((team) => team.name.toLocaleLowerCase() === name.toLocaleLowerCase());
        if (existing && (!otherSport || existing.sport.toLocaleLowerCase() === otherSport.toLocaleLowerCase())) {
            choose(existing);
            return;
        }
        setPendingName(name);
    };
    const savePendingTeam = (): void => {
        if (!pendingName) return;
        const team = {name: pendingName, sport: newSport};
        localStorage.setItem(sportPreferenceKey, newSport);
        onCreateTeam(team);
        choose(team);
        setPendingName('');
        if(advance.current)focusNext();
        advance.current=false;
    };
    const changeNewSport = (sport: string): void => {
        setNewSport(sport);
        localStorage.setItem(sportPreferenceKey, sport);
    };
    const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>): void => {
        const tab=event.key==='Tab'&&!event.shiftKey;
        if ((!tab&&event.key!=='Enter')||event.nativeEvent.isComposing||!query.trim())return;
        event.preventDefault();
        advance.current=tab;
        const firstMatch = matches[0];

        if (open && firstMatch) {
            choose(firstMatch);
            if(tab){skipBlur.current=true;focusNext();advance.current=false;}
            return;
        }

        skipBlur.current=true;
        submitName();
    };

    return <div className="field team-picker">
        <span className="team-picker-label">{label}</span>
        <input ref={teamInput} type="text" value={query} autoComplete="off" role="combobox" aria-expanded={open && matches.length > 0}
               aria-autocomplete="list" placeholder="Search or enter a team" onFocus={() => setOpen(true)}
               onBlur={() => {
                   setOpen(false);
                   if(skipBlur.current){skipBlur.current=false;return;}
                   submitName();
               }}
               onKeyDown={handleKeyDown}
               onChange={(event) => {
                   setQuery(event.target.value);
                   onChange(event.target.value);
                   setOpen(true);
               }}/>
        {open && matches.length > 0 && <div className="team-options" role="listbox">
            {matches.map((team) => <button type="button" role="option" key={team.name}
                                           onMouseDown={(event) => event.preventDefault()}
                                           onClick={() => choose(team)}>{team.name}<small>{team.sport}</small>
            </button>)}
        </div>}
        {pendingName && <NewTeamDialog name={pendingName} sports={sports} sport={newSport} lockedSport={otherSport}
                                       onSportChange={changeNewSport} onSave={savePendingTeam}
                                       onCancel={() => setPendingName('')}/>}
    </div>;
}

/* ==========================================================================
 * 12. ResultView (summary, slip cards, stake calculator)
 * ======================================================================== */

function useSlipFullscreen() {
    const [fullscreenKey, setFullscreenKey] = useState<string | null>(null);
    useEffect(() => {
        const handleChange = (): void => {
            if (!document.fullscreenElement) setFullscreenKey(null);
        };
        document.addEventListener('fullscreenchange', handleChange);
        return () => document.removeEventListener('fullscreenchange', handleChange);
    }, []);
    const enter = (element: HTMLElement, key: string): void => {
        setFullscreenKey(key);
        if (element.requestFullscreen) void element.requestFullscreen().catch(() => undefined);
    };
    const leave = (): void => {
        setFullscreenKey(null);
        if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
    };
    return {fullscreenKey, enter, leave};
}

function ResultSummary({result}: { result: SlipResult }): JSX.Element {
    const profitPercent = result.profitPercent ?? (result.totalNonBonusStake > 0 ? result.profit / result.totalNonBonusStake * 100 : 0);
    const payoutPercent = result.totalStake > 0
    ? result.payout / result.totalStake * 100
    : 0;
    const matchCount = new Set(result.slips.flatMap(s => s.events.map(e => e.match))).size;
    return <div className="card slip-summary">
        <div className="summary-heading">
            <div><span className="eyebrow">Slip set summary</span><h2>{result.slips.length} slips</h2></div>
            <span className="summary-badge">{result.cached ? 'Saved result' : 'Created on this device'}</span>
        </div>
        <div className="summary-grid">
            <div><span>Total payout</span><strong>{money(result.payout)}</strong></div>
            <div><span>Total stake</span><strong>{stakeText(result.totalStake)}</strong></div>
            <div><span>Stake excluding bonus</span><strong>{stakeText(result.totalNonBonusStake)}</strong></div>
            <div><span>Profit</span><strong>{money(result.profit)}</strong></div>
            <div><span>Profit / stake without bonus</span><strong>{profitPercent.toFixed(2)}%</strong></div>
            <div>
    <span>Payout / total stake</span>
    <strong>{payoutPercent.toFixed(2)}%</strong>
</div>
        </div>
        <div className="summary-grid extra-summary">
            <div><span>Matches</span><strong>{matchCount}</strong></div>
            <div><span>Bonus slips</span><strong>{result.stakePlans?.length ? result.slips.filter(s => s.bonusSlip).length : result.bonusParameterCount ?? 0}</strong></div>
            {(result.totalBonusAmount ?? 0) > 0 && <div title="Bonus recovered = profit ÷ total bonus amount × 100">
                <span>Bonus recovered</span>
                <strong>{(result.profit / (result.totalBonusAmount ?? 1) * 100).toFixed(2)}%</strong>
            </div>}
            {(result.combinedFromCount ?? 1) > 1 &&
                <div><span>Combined from</span><strong>{result.combinedFromCount} sets</strong></div>}
            {result.filterOutput && !result.filterOutput.visualOnly && (
                <div>
                    <span>Filter output ({result.filterOutput.name})</span>
                    <strong>
                        {result.filterOutput.amount?.toFixed(2) ?? 'N/A'}
                    </strong>
                </div>
            )}
        </div>
    </div>;
}

function SlipHeader({slip, position, result, readOnly, onChange, onSetResults}: {
    slip: Slip;
    position: number;
    result: SlipResult;
    readOnly: boolean;
    onChange?: (result: SlipResult) => void;
    onSetResults?: () => void;
}): JSX.Element {
    const bonus = slip.accumulatorBonus && slip.accumulatorBonus > 1 ? slip.accumulatorBonus : null;
    const status = slipStatus(slip, result.settledEvents);
    return <header className="slip-header">
        <PlacementControl result={result} slip={slip}><label className="placed-check">
            <input type="checkbox" checked={slip.placed ?? false} disabled={readOnly || result.locked}
                   onChange={(event) => onChange?.(replaceSlip(result, slip.index, {placed: event.target.checked}))}/>
            <span>Bet placed</span>
        </label></PlacementControl>
        <div className="slip-multiplier-block">
            <span className="eyebrow">Slip {position + 1}{slip.bonusSlip && <small className="bonus-match-tag">Bonus slip · no accumulator bonus</small>}</span>
            <strong className="slip-multiplier">{formatMultiplier(slip.multiplier)}×</strong>
            {bonus && <small
                className="multiplier-breakdown">{formatMultiplier(slip.multiplier / bonus)} × {bonus.toFixed(2)}</small>}
        </div>
        <span className={`settlement-badge ${status.toLowerCase()}`}>{status}</span>
        {onSetResults && (
            <button type="button" className="calculator-open" onClick={onSetResults}>
                Set match results
            </button>
        )}
        <div className="slip-financials">
            <span>Stake <strong>{stakeText(slip.stake)}</strong>
                {bonus && <small>{stakeText(slip.baseStake ?? slip.stake)} × {bonus.toFixed(2)}</small>}</span>
            <span>Payout <strong>{money(slip.payout)}</strong>
                {bonus && <small>{money(slip.basePayout ?? slip.payout)} × {bonus.toFixed(2)}</small>}</span>
        </div>
    </header>;
}

function SlipEventsList({events, previousEvents, settled}: {
    events: Slip['events'];
    previousEvents?: Slip['events'];
    settled?: Record<string, string>;
}): JSX.Element {
    const previousIds = new Set(previousEvents?.map(eventId) ?? []);
    return <ol className="slip-events">{events.map((event, index) => {
        const changed = previousEvents && !previousIds.has(eventId(event)) ? 'event-changed' : '';
        const status = eventStatus(event, settled);
        return <li key={`${event.match}-${event.event}-${index}`}>
            <span className={`event-match ${changed}`}>
                {event.match}{event.bonusMatch && <small className="bonus-match-tag">Bonus match</small>}
            </span>
            <div className="event-outcome-status">
                <span className={`event-outcome ${changed}`}>{formatOutcome(event.event)}</span>
                <i className={`event-status ${status.toLowerCase()}`}
                   role="img"
                   aria-label={status}
                />
            </div>
            <strong className="event-price">{formatMultiplier(event.multiplier)}×</strong>

        </li>;
    })}</ol>;
}

function MatchResultsPopup({slip, result, outcomes, onSelect, onClose}: {
    slip: Slip;
    result: SlipResult;
    outcomes: Record<string, string>;
    onSelect: (name: string, outcome: string) => void;
    onClose: () => void;
}): JSX.Element {
    const matches = [...new Set(slip.events.map(e => e.match))];

    return <aside className="stake-calculator match-results-popup">
        <header>
            <strong>Set match results</strong>
            <button type="button" onClick={onClose}>×</button>
        </header>

        {matches.map(name => {
            const match = result.matches?.find(
                m => `${m.home} vs ${m.away}` === name
            );

            const options = new Set(
                match ? outcomeNames(match) : []
            );

            slip.events.filter(e => e.match === name)
                .forEach(e => options.add(e.event));

            return <label className="field" key={name}>
                <span>{name}</span>
                <select
                    value={outcomes[keyFor(result,name)] ?? result.settledEvents?.[name] ?? ''}
                    onChange={e => onSelect(keyFor(result,name), e.target.value)}
                >
                    <option value="">Not decided</option>
                    {[...options].map(option =>
                        <option key={option} value={option}>
                            {formatOutcome(option)}
                        </option>
                    )}
                </select>
            </label>;
        })}
    </aside>;
}

function SlipEventEditor({slip, result, onEdit, onClose}: {
    slip: Slip; result: SlipResult;
    onEdit: (event: SlipEvent, operation: 'add' | 'remove') => void;
    onClose: () => void;
}): JSX.Element {
    const [match, setMatch] = useState('');
    const [event, setEvent] = useState('');
    const [odds, setOdds] = useState('');
    const options = (result.matches ?? []).flatMap(m => m.events.map(e => ({
        match: `${m.home} vs ${m.away}`, event: e.name, multiplier: e.multiplier
    }))).filter(e => !slip.events.some(existing => existing.match === e.match));
    return <div className="slip-edit-panel">
        <div className="slip-edit-toolbar"><strong>Edit match events</strong><button type="button" onClick={onClose}>Close</button></div>
        {slip.events.map(e => <div className="slip-edit-toolbar" key={eventId(e)}>
            <span>{e.match} · {formatOutcome(e.event)}</span>
            <button type="button" disabled={slip.events.length <= 1} onClick={() => onEdit(e,'remove')}>Remove</button>
        </div>)}
        <label className="field"><span>Choose an existing match event</span>
            <select value="" onChange={e => {
                const entry = e.target.value === '' ? undefined : options[Number(e.target.value)];
                if (entry) {setMatch(entry.match); setEvent(entry.event); setOdds(String(entry.multiplier));}
            }}>
                <option value="">Select or enter a custom event</option>
                {options.map((e,i) => <option key={i} value={i}>{e.match} · {formatOutcome(e.event)} · {e.multiplier}×</option>)}
            </select>
        </label>
        <form className="slip-edit-fields" onSubmit={e => {
            e.preventDefault();
            onEdit({match:match.trim(), event:event.trim(), multiplier:Number(odds.replace(',','.'))},'add');
        }}>
            <label className="field"><span>Match</span><input required value={match} onChange={e => setMatch(e.target.value)} placeholder="Home vs Away"/></label>
            <label className="field"><span>Outcome</span><input required value={event} onChange={e => setEvent(e.target.value)}/></label>
            <label className="field"><span>Odds</span><input required inputMode="decimal" value={odds} onChange={e => setOdds(e.target.value)}/></label>
            <button type="submit">Add event</button>
        </form>
    </div>;
}

function SlipCard({
                      slip,
                      position,
                      events,
                      previousEvents,
                      result,
                      readOnly,
                      editable,
                      fullscreen,
                      onEnterFullscreen,
                      onExitFullscreen,
                      outcomes,
                      onSelectOutcome,
                      onChange, selectedForSummary, onSelectSummary, onBonus, onEditEvent
                  }: {
    slip: Slip;
    position: number;
    events: Slip['events'];
    previousEvents?: Slip['events'];
    result: SlipResult;
    readOnly: boolean;
    editable: boolean;
    fullscreen: boolean;
    onEnterFullscreen: (element: HTMLElement) => void;
    onExitFullscreen: () => void;
    outcomes: Record<string, string>;
    onSelectOutcome?: (name: string, outcome: string) => void;
    onChange?: (result: SlipResult) => void;
    selectedForSummary: boolean;
    onSelectSummary: (checked: boolean) => void;
    onBonus?: () => void;
    onEditEvent?: (event: SlipEvent, operation: 'add' | 'remove') => void;
}): JSX.Element {
    const [editingEvents, setEditingEvents] = useState(false);
    const [resultsOpen, setResultsOpen] = useState(false);
    const color = slip.highlightColor && /^#[0-9a-f]{6}$/i.test(slip.highlightColor)
        ? slip.highlightColor : undefined;

    return (
        <article
            data-highlight={color}
            style={color ? {
                borderLeftColor: color,
                backgroundColor: `color-mix(in srgb, ${color} 12%, white)`,
                boxShadow: `inset 0 0 0 2px ${color}`
            } : undefined}
            className={`card slip-card ${slip.placed ? 'bet-placed' : ''} ${fullscreen ? 'fullscreen-slip' : ''}`}
            onDoubleClick={event => {
                event.stopPropagation();
                onEnterFullscreen(event.currentTarget);
            }}
            title="Double-click to open full-screen"
        >
            {fullscreen && (
                <button
                    type="button"
                    className="fullscreen-exit"
                    onClick={onExitFullscreen}
                >
                    Exit full screen ✕
                </button>
            )}

            <SlipHeader
                slip={slip}
                position={position}
                result={result}
                readOnly={readOnly}
                onChange={onChange}
                onSetResults={onSelectOutcome ? () => setResultsOpen(true) : undefined}
            />

            <SlipEventsList
                events={events}
                previousEvents={previousEvents}
                settled={result.settledEvents}
            />

            {onBonus && onEditEvent && <div className="slip-edit-toolbar" onDoubleClick={e => e.stopPropagation()}>
                <label className="field check"><input type="checkbox" checked={selectedForSummary}
                    disabled={Boolean(slip.bonusSlip)} onChange={e => onSelectSummary(e.target.checked)}/>Summarize</label>
                <button type="button" onClick={onBonus} disabled={slip.bonusSlip && result.stakePlans?.find(p => p.id === slip.stakePlanId)?.method === 'Bonus'}>{slip.bonusSlip ? (result.stakePlans?.find(p => p.id === slip.stakePlanId)?.method === 'Bonus' ? 'Bonus slip' : 'Remove bonus designation') : 'Set as bonus slip'}</button>
                <button type="button" onClick={() => setEditingEvents(v => !v)}>{editingEvents ? 'Hide event editor' : 'Edit events'}</button>
            </div>}
            {onEditEvent && editingEvents && <SlipEventEditor slip={slip} result={result} onEdit={onEditEvent} onClose={() => setEditingEvents(false)}/>}
            <SlipFlowPanel
                key={`${slip.index}-${slip.multiplier}-${slip.stake}`}
                result={result}
                slip={slip}
                editable={editable && !slip.placed}
                onChange={onChange}
            />

            {resultsOpen && onSelectOutcome && (
                <MatchResultsPopup
                    slip={slip}
                    result={result}
                    outcomes={outcomes}
                    onSelect={onSelectOutcome}
                    onClose={() => setResultsOpen(false)}
                />
            )}
        </article>
    );
}

export function ResultView({
                               result: rawResult, readOnly = false, onChange, outcomes = {}, onSelectOutcome
                           }: {
    result: SlipResult;
    readOnly?: boolean;
    onChange?: (result: SlipResult) => void;
    outcomes?: Record<string, string>;
    onSelectOutcome?: (name: string, outcome: string) => void;
}): JSX.Element {
    const fullscreen = useSlipFullscreen();
    const placements=useTickets(rawResult.id);
    const base=attachLegacyPlan(rawResult,rawResult.originalStakePolicy);
    const result=placements.length?{...base,slips:base.slips.map(s=>placements.some(t=>t.index===s.index)?{...s,placed:true}:s)}:base;
    const orderedSlips = orderSlips(result);
    const editable = !readOnly && !result.locked && Boolean(onChange);
    const [selected, setSelected] = useState<number[]>([]);
    const [editError, setEditError] = useState('');
    const [legacyMethod, setLegacyMethod] = useState<Method>('payout');
    const [legacyAmount, setLegacyAmount] = useState(String(result.payout));
    const [legacyMinimum, setLegacyMinimum] = useState('1.01');
    useEffect(() => {setSelected([]);setEditError('');}, [result.id]);
    const apply = (change: () => SlipResult) => {
        try {
            const changed = change();
            setEditError('');
            setSelected([]);
            onChange?.(changed);
        } catch (e) {setEditError(errorMessage(e));}
    };
    const planReady = Boolean(result.stakePlans?.length);
    const eligible = result.slips.filter(s => canEditSlip(s) && !s.bonusSlip);
    const activeSelection = selected.filter(i => eligible.some(s => s.index === i));
    return <LedgerSet key={result.id} result={result} onChange={onChange}><section className="slip-set" aria-label="Generated slip set">
        <ResultSummary result={result}/>
        {editable && <div className="slip-edit-panel">
            {planReady ? <div className="slip-edit-toolbar">
                <button type="button" onClick={() => setSelected(eligible.map(s => s.index))}>Select all eligible</button>
                <button type="button" onClick={() => setSelected([])}>Clear selection</button>
                <button type="button" className="primary" disabled={activeSelection.length < 2}
                    onClick={() => apply(() => summarizeSelected(result, activeSelection))}>Summarize selected ({activeSelection.length})</button>
            </div> : <>
                <p className="muted">This set has no single recoverable stake policy. Choose a single policy to use for future edits. Existing stakes stay unchanged until you edit them.</p>
                <div className="slip-edit-fields">
                    <label className="field"><span>Stake mode</span><select value={legacyMethod} onChange={e => setLegacyMethod(e.target.value as Method)}>
                        {STAKE_MODES.map(m => <option key={m}>{m}</option>)}</select></label>
                    <label className="field"><span>Amount</span><input inputMode="decimal" value={legacyAmount} onChange={e => setLegacyAmount(e.target.value)}/></label>
                    <label className="field"><span>Minimum odds</span><input inputMode="decimal" value={legacyMinimum} onChange={e => setLegacyMinimum(e.target.value)}/></label>
                    <button type="button" onClick={() => apply(() => {
                        const next = attachLegacyPlan(result,{method:legacyMethod,amount:Number(legacyAmount),minimumMultiplier:Number(legacyMinimum)},true);
                        if (!next.stakePlans?.length) throw new Error('Invalid policy or no eligible bonus slip.');
                        return next;
                    })}>Set editing policy</button>
                </div>
            </>}
            {editError && <p className="bad" role="alert">{editError}</p>}
            {result.manuallyEdited && <p className="muted compact">Manually edited: outcome coverage and payout are not guaranteed. Unselected or placed slips retain their existing stakes.</p>}
        </div>}
        <div className="slip-list">{orderedSlips.map(({slip, position, events}) => {
            const slipKey = `${result.id}-${slip.index}`;
            return <SlipCard key={slipKey} slip={slip} position={position} events={events}
                             previousEvents={orderedSlips[position - 1]?.events}
                             result={result} readOnly={readOnly} editable={editable} onChange={onChange}
                             fullscreen={fullscreen.fullscreenKey === slipKey}
                             onEnterFullscreen={(element) => fullscreen.enter(element, slipKey)}
                             onExitFullscreen={fullscreen.leave}
                             outcomes={outcomes}
                             selectedForSummary={activeSelection.includes(slip.index)}
                             onSelectSummary={checked => setSelected(old => checked ? [...old, slip.index] : old.filter(i => i !== slip.index))}
                             onBonus={editable && planReady && canEditSlip(slip) ? () => apply(() => markBonusSlip(result,slip.index)) : undefined}
                             onEditEvent={editable && planReady && canEditSlip(slip) ? (event,operation) => apply(() => changeSlipEvent(result,slip.index,event,operation)) : undefined}
                             onSelectOutcome={onSelectOutcome}/>;
        })}</div>
    </section></LedgerSet>;
}

/* ==========================================================================
 * 13. Match editor
 * ======================================================================== */

function ExpectedProfitBadge({value, as: Tag = 'strong'}: {
    value: number | null;
    as?: 'strong' | 'small'
}): JSX.Element | null {
    if (value === null) return null;
    return <Tag className={value >= 0 ? 'good' : 'bad'}>{value >= 0 ? '+' : ''}{value.toFixed(2)}%</Tag>;
}

function MatchSummary({match, names, expectedProfit, onChange, onRemove}: {
    match: MatchInput;
    names: string[];
    expectedProfit: number | null;
    onChange: (match: MatchInput) => void;
    onRemove: () => void;
}): JSX.Element {
    return <summary className="match-summary">
        <label className="field check match-use-checkbox" onClick={e => e.stopPropagation()}>
            <input type="checkbox" checked={match.selectedForSlip !== false}
                   onChange={e => onChange({...match, selectedForSlip: e.target.checked})}/><span>Use</span>
        </label>
        <h3>{match.home || 'Home team'} <span className="versus">vs</span> {match.away || 'Away team'}</h3>
        <label className="field check set-aside">
            <input type="checkbox" checked={match.setAside ?? false}
                   onClick={(event) => event.stopPropagation()}
                   onChange={(event) => onChange({...match, setAside: event.target.checked})}/><span>Set aside</span>
        </label>
        <span className="collapsed-events">
            {names.map((name) => <small key={name}>{name}: {quoteLabel(match, name)}</small>)}
            <ExpectedProfitBadge value={expectedProfit}/>
        </span>
        <button type="button" className="match-delete-icon" aria-label="Remove match" title="Remove match"
                onClick={(event) => {
                    event.preventDefault();
                    event.stopPropagation();
                    onRemove();
                }}>×
        </button>
    </summary>;
}

function OutcomeEditor({names, onRename, onRemove, onAdd}: {
    names: string[];
    onRename: (index: number, value: string) => void;
    onRemove: (index: number) => void;
    onAdd: () => void;
}): JSX.Element {
    return <div className="outcome-section">
        <div className="outcome-heading">
            <h4>Outcomes in multiplier order</h4>
            <button type="button" className="secondary-action compact-action" onClick={onAdd}>+ Add outcome</button>
        </div>
        <div className="outcome-list">{names.map((name, index) => <div className="outcome-item"
                                                                       key={`outcome-${index}`}>
            <span className="outcome-position">{index + 1}</span>
            <input aria-label={`Outcome ${index + 1} name`} type="text" value={name}
                   placeholder="e.g. Away win by 2 goals"
                   onChange={(event) => onRename(index, event.target.value)}/>
            <button type="button" className="remove-outcome" aria-label={`Remove outcome ${index + 1}`}
                    onClick={() => onRemove(index)}>×
            </button>
        </div>)}</div>
        <small className="muted compact">
            Separate multipliers with spaces (2.3 4.5 5.6) or commas (2.3, 4.5, , 5.6). Each number fills the next
            outcome;
            an empty comma group skips one. Up to 3 decimal places.
        </small>
    </div>;
}

function MatchEditor({match, teams, sports, onChange, onCreateTeam, onRemove}: {
    match: MatchInput;
    teams: TeamInfo[];
    sports: SportInfo[];
    onChange: (match: MatchInput) => void;
    onCreateTeam: (team: TeamInfo) => void;
    onRemove: () => void;
}): JSX.Element {
    const names = outcomeNames(match);
    const multiplierText = initialMultiplierText(match);
    const expectedProfit = expectedProfitPercent(match.events);

    const update = (nextNames: string[], nextText: string): void => onChange({
        ...match,
        outcomeNames: nextNames,
        multiplierText: nextText,
        events: parseMultipliers(nextText, nextNames)
    });
    const setNames = (nextNames: string[]): void => update(nextNames, multiplierText);
    const setMultiplierText = (text: string): void => update(names, text);
    const removeOutcome = (index: number): void => {
        const nextNames = names.filter((_, i) => i !== index);
        const assigned = new Map(parseMultipliers(multiplierText, names).map((event) => [event.name, event.multiplier]));
        update(nextNames, nextNames.map((nextName) => String(assigned.get(nextName) ?? '')).join(' '));
    };
    const chooseTeam = (side: 'home' | 'away', team: TeamInfo): void => {
        const next = applyTeamChoice(match, side, team, sports);
        if (next) onChange(next);
    };

    return <details className={`card match-card ${match.setAside ? 'set-aside-card' : 'regular-match-card'}`}>
        <MatchSummary match={match} names={names} expectedProfit={expectedProfit} onChange={onChange}
                      onRemove={onRemove}/>
        {names.length > 0 && <div className="match-odds-tags">
            {names.map((name) => <span key={name}>{name} · {quoteLabel(match, name)}</span>)}
            <ExpectedProfitBadge value={expectedProfit}/>
        </div>}
        <div className="match-input-line">
            <TeamPicker label="Home team" value={match.home} teams={teams} sports={sports}
                        otherSport={match.away.trim() ? (match.awaySport ?? match.sport) : undefined}
                        onChange={(home) => onChange({...match, home})}
                        onChooseTeam={(team) => chooseTeam('home', team)} onCreateTeam={onCreateTeam}/>
            <TeamPicker label="Away team" value={match.away} teams={teams} sports={sports}
                        otherSport={match.home.trim() ? (match.homeSport ?? match.sport) : undefined}
                        onChange={(away) => onChange({...match, away})}
                        onChooseTeam={(team) => chooseTeam('away', team)} onCreateTeam={onCreateTeam}/>
            <label className="field multiplier-field"><span>Multipliers by outcome position</span>
                <div className="odds-input-row">
                    <textarea rows={1} value={multiplierText} placeholder="2.10 3.20,3.40"
                              onChange={(event) => setMultiplierText(event.target.value)}/>
                    <ExpectedProfitBadge value={expectedProfit} as="small"/>
                </div>
            </label>
        </div>
        <Kickoff match={match} onChange={onChange}/>
        <OutcomeEditor names={names}
                       onAdd={() => setNames([...names, 'New outcome'])}
                       onRename={(index, value) => setNames(names.map((item, i) => i === index ? value : item))}
                       onRemove={removeOutcome}/>
    </details>;
}

/* ==========================================================================
 * 14. Data hooks for SlipsView
 * ======================================================================== */

function useStatusMessage() {
    const [status, setStatus] = useState('');
    const [isError, setIsError] = useState(false);
    const say = useCallback((message: string, error = false): void => {
        setStatus(message);
        setIsError(error);
    }, []);
    return {status, isError, say};
}

function useBackgroundSync(): SyncStatus {
    const [syncStatus, setSyncStatus] = useState<SyncStatus>({queued: 0, lastSyncAt: null, running: false});
    useEffect(() => {
        const unsubscribe = subscribeSync(setSyncStatus);
        const stop = startPeriodicSync();
        return () => {
            unsubscribe();
            stop();
        };
    }, []);
    return syncStatus;
}

function useLocalHistory() {
    const [history, setHistory] = useState<SetRecord[]>([]);
    const refresh = useCallback(async (): Promise<void> => {
        const kinds = ['slip-set', 'slip-draft', 'match-template'];
        const records = (await allRecords()).filter((r) => kinds.includes(r.kind)) as SetRecord[];
        const expired = (r: SetRecord): boolean =>
            (r.kind === 'slip-draft' && isOlderThan(r.updatedAt, DRAFT_TTL_DAYS));
        for (const record of records.filter(expired)) await deleteRecord(record.id);
        setHistory(records.filter((r) => !expired(r)).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)));
    }, []);
    useEffect(() => {
        void refresh();
    }, [refresh]);
    return {history, refresh};
}

function useRemoteSets(): { remoteHistory: SlipResult[]; removeRemote: (id: string) => void } {
    const [remoteHistory, setRemoteHistory] = useState<SlipResult[]>([]);
    useEffect(() => {
        void fetch('/api/sets').then(async r => {
            if (r.ok) setRemoteHistory(await r.json() as SlipResult[]);
        }).catch(() => undefined);
    }, []);
    const removeRemote = (id: string): void => setRemoteHistory(values => values.filter(r => r.id !== id));
    return {remoteHistory, removeRemote};
}

function useMatchResults(onError:(message:string)=>void){
    const [manual, setGlobalOutcomes] = useState<Record<string, string>>({});
    const [tracked,setTracked]=useState<Tracked[]>([]);
    const globalOutcomes=useMemo(()=>withFeed(Object.fromEntries(tracked.filter(t=>t.game.outcome).map(t=>[t.key,t.game.outcome!])),manual),[tracked,manual]);
    useEffect(()=>{
        let active=true;
        const owner=activeAccount();
        async function load(){
            if(!navigator.onLine||document.hidden)return;
            try{
                const r=await fetch('/api/fixtures/results',{cache:'no-store'});
                if(!r.ok)return;
                const games=await r.json() as Tracked[];
                if(active&&owner===activeAccount()&&Array.isArray(games)){
                    setTracked(games);
                    const ts=nowIso();
                    await putRecord({id:'outcome:feed',kind:'match-results',createdAt:ts,updatedAt:ts,syncedAt:ts,localOnly:true,payload:games});
                }
            }catch{/* keep last known scores offline */}
        }
        void allRecords().then(rows=>{
            const saved=rows.find(r=>r.id==='outcome:feed')?.payload;
            if(active&&owner===activeAccount()&&Array.isArray(saved))setTracked(saved);
        }).catch(()=>undefined).finally(()=>{if(active)void load()});
        const timer=setInterval(()=>void load(),120000);
        window.addEventListener('fixture-linked',load);
        window.addEventListener('online',load);
        window.addEventListener('focus',load);
        return ()=>{active=false;clearInterval(timer);window.removeEventListener('fixture-linked',load);window.removeEventListener('online',load);window.removeEventListener('focus',load)};
    },[]);

    const revision=useRef(0);
    useEffect(()=>{
        let active=true;
        const owner=localStorage.getItem('bet:active-account');
        const refresh=async(remote:boolean)=>{
            const token=++revision.current;
            try {
                const restored=await restoreResults(owner,remote);
                if(active&&token===revision.current&&restored)setGlobalOutcomes(restored);
            } catch(error) {
                if(active&&navigator.onLine)onError(errorMessage(error));
            }
        };
        const online=()=>{if(active&&navigator.onLine)void refresh(true);};
        void refresh(false).then(online);
        window.addEventListener('online',online);
        window.addEventListener('focus',online);
        return ()=>{active=false;window.removeEventListener('online',online);window.removeEventListener('focus',online);};
    },[]);

    const setMatchOutcome = async (name: string, event: string): Promise<void> => {
        try {
            const owner=localStorage.getItem('bet:active-account');
            const change=resultRecord(name,event);
            await putRecord(change);
            if(owner!==localStorage.getItem('bet:active-account'))return;
            ++revision.current;
            setGlobalOutcomes(previous=>({...previous,[name]:event}));
            if(navigator.onLine)void syncNow().catch(()=>onError('Result saved locally. Sync will retry.'));
        } catch(error){onError(errorMessage(error));}
    };

    return {globalOutcomes,setMatchOutcome,tracked,manual};
}

export function SavedResultView({result,onChange}:{result:SlipResult;onChange:(changed:SlipResult)=>void}):JSX.Element{
    const [message,setMessage]=useState('');
    const {globalOutcomes,setMatchOutcome}=useMatchResults(setMessage);
    useEffect(()=>startPeriodicSync(),[]);
    return <LedgerProvider>{message&&<p role="status">{message}</p>}
      <ResultView result={{...result,settledEvents:forSet(result,globalOutcomes)}} outcomes={globalOutcomes}
        onSelectOutcome={(key,value)=>void setMatchOutcome(key,value)} onChange={onChange}/>
    </LedgerProvider>;
}

function useCatalog(onError: (message: string) => void) {
    const [teams, setTeams] = useState<TeamInfo[]>([]);
    const [sports, setSports] = useState<SportInfo[]>(DEFAULT_SPORTS);
    const [loaded, setLoaded] = useState(false);
    const {globalOutcomes,setMatchOutcome,tracked,manual}=useMatchResults(onError);
    useEffect(() => {
        let active = true;
        void allRecords().then(async (records) => {
            if (!active) return;
            const teamRecord = records.find((r) => r.id === 'teams-catalog');
            const localTeams = teamRecord && Array.isArray(teamRecord.payload) ? teamRecord.payload as (TeamInfo | string)[] : [];
            let remoteTeams: TeamInfo[] | undefined;
            let remoteSports: SportInfo[] = [];
            try {
                const [tr, sr] = await Promise.all([fetch('/api/catalog/teams'), fetch('/api/catalog/sports')]);
                if (tr.ok) remoteTeams = await tr.json() as TeamInfo[];
                if (sr.ok) remoteSports = await sr.json() as SportInfo[];
            } catch { /* local catalog remains usable offline */
            }
            const normalized = localTeams.map((t) => typeof t === 'string' ? {name: t, sport: 'Other'} : t);
            setTeams(teamRecord && !teamRecord.syncedAt ? normalized : remoteTeams ?? normalized);
            const sportRecord = records.find(r => r.id === 'sports-catalog');
            if (sportRecord && Array.isArray(sportRecord.payload)) setSports(sportRecord.payload as SportInfo[]);
            else if (remoteSports.length) setSports(remoteSports);
            setLoaded(true);
        }).catch((e: unknown) => onError(errorMessage(e)));

        const update = (e: Event): void => setSports((e as CustomEvent<SportInfo[]>).detail);
        window.addEventListener('sports-updated', update);
        return () => {
            active = false;
            window.removeEventListener('sports-updated', update);
        };
    }, []);

    const saveTeams = (next: TeamInfo[]): void => {
        setTeams(next);
        const ts = nowIso();
        void putRecord({id: 'teams-catalog', kind: 'teams', createdAt: ts, updatedAt: ts, payload: next}).catch(e => onError(errorMessage(e)));
    };

    const saveTeam = (team: TeamInfo): void => saveTeams([...new Map([...teams, team].map(t => [t.name.toLowerCase(), t])).values()]);
    return {teams, sports, loaded, globalOutcomes, tracked, manual, saveTeam, saveTeams, setMatchOutcome};
}

function useParameterSets() {
    const [primary, setPrimary] = useState<ParamSettings>(DEFAULT_PARAMS);
    const [extras, setExtras] = useState<ExtraSettings[]>([]);
    const patchPrimary = (patch: Partial<ParamSettings>): void => setPrimary(cur => ({...cur, ...patch}));
    const patchExtra = (index: number, patch: Partial<ParamSettings>): void =>
        setExtras(cur => cur.map((item, j) => j === index ? {...item, ...patch} : item));
    const addExtra = (): void => setExtras(cur => [...cur, {...primary, id: crypto.randomUUID()}]);
    const removeExtra = (index: number): void => setExtras(cur => cur.filter((_, j) => j !== index));
    const reset = (): void => {
        setPrimary(DEFAULT_PARAMS);
        setExtras([]);
    };
    const load = (request: Partial<SlipRequest>, extraRequests: SlipRequest[] = []): void => {
        setPrimary(paramsFromRequest(request));
        setExtras(extraRequests.map((r, i) => ({...paramsFromRequest(r), id: String(i)})));
    };
    return {primary, extras, patchPrimary, patchExtra, addExtra, removeExtra, reset, load};
}

/* ==========================================================================
 * 15. Draft persistence hooks
 * ======================================================================== */

function useDraftAutosave(args: {
    enabled: boolean;
    draftId: string | null;
    payload: DraftPayload;
    history: SetRecord[];
    refresh: () => Promise<void>;
}): void {
    const {enabled, draftId, payload, history, refresh} = args;
    useEffect(() => {
        if (!enabled || !draftId) return;
        const timer = window.setTimeout(() => {
            void writeDraft(draftId, payload, history.find(h => h.id === draftId)?.createdAt).then(refresh);
        }, 400);
        return () => window.clearTimeout(timer);
    }, [enabled, draftId, payload]);
}

function useMatchTemplateAutosave(enabled: boolean, matches: MatchInput[], refresh: () => Promise<void>): void {
    useEffect(() => {
        if (!enabled || matches.length === 0) return;
        const timer = window.setTimeout(() => {
            void allRecords().then(async records => {
                for (const match of matches) {
                    const empty = !match.home.trim() && !match.away.trim() && !match.multiplierText?.replace(/[,\s]/g, '');
                    if (empty) continue;
                    const id = `match-template-${match.id}`;
                    const ts = nowIso();
                    await putRecord({
                        id,
                        kind: 'match-template',
                        createdAt: records.find(r => r.id === id)?.createdAt ?? ts,
                        updatedAt: ts,
                        localOnly: false,
                        payload: match
                    });
                }
                await refresh();
            });
        }, 500);
        return () => window.clearTimeout(timer);
    }, [matches, enabled]);
}

function useSharedMatchImport(args: {
    loaded: boolean;
    creating: boolean;
    addMatches: (matches: MatchInput[]) => void;
    startImportedDraft: (matches: MatchInput[]) => void;
    say: (message: string, error?: boolean) => void;
}): void {
    const {loaded, creating, addMatches, startImportedDraft, say} = args;
    useEffect(() => {
        if (!loaded) return;
        const token = new URLSearchParams(location.search).get('matches');
        if (!token) return;
        void (async () => {
        try {
            const imported = await decodeMatchToken(token);
            addMatches(imported);
            if (!creating) startImportedDraft(imported);
            say('Shared matches added to your current selection.');
        } catch (e) {
            say(errorMessage(e), true);
        }
        const url = new URL(location.href);
        url.searchParams.delete('matches');
        window.history.replaceState(null, '', url.pathname + url.search + url.hash);
        })();
    }, [loaded]);
}

/* ==========================================================================
 * 16. Slip builder state machine (create / edit / generate / save)
 * ======================================================================== */

function useSlipBuilder(args: {
    history: SetRecord[];
    refresh: () => Promise<void>;
    loaded: boolean;
    say: (message: string, error?: boolean) => void;
}) {
    const {history, refresh, loaded, say} = args;
    const params = useParameterSets();
    const [matches, setMatchState] = useState<MatchInput[]>([]);
    const currentMatches=useRef(matches);currentMatches.current=matches;
    const [constituents, setConstituents] = useState<SlipRequest[] | undefined>();
    const oddsKey = `bet:shared-odds:${activeAccount()}`;
    const readOdds = (): SharedOdds => {
        try { return JSON.parse(localStorage.getItem(oddsKey) ?? '{}') as SharedOdds; }
        catch { return {}; }
    };
    const setMatches = (update: (current: MatchInput[]) => MatchInput[]): void => {
        const next = update(currentMatches.current);
        const odds = readOdds();
        for (const m of next) {
            const old = matches.find(x => x.id === m.id);
            if (old && matchKey(old) === matchKey(m) &&
                JSON.stringify([old.events, old.outcomeNames, old.multiplierText]) !== JSON.stringify([m.events, m.outcomeNames, m.multiplierText])) {
                odds[matchKey(m)] = {events: m.events, outcomeNames: m.outcomeNames, multiplierText: m.multiplierText};
            }
        }
        localStorage.setItem(oddsKey, JSON.stringify(odds));
        rankingRevision.current++;
        currentMatches.current=uniqueMatches(next.map(m => applySharedOdds(m, odds)));
        setMatchState(currentMatches.current);
    };
    const [result, setResult] = useState<SlipResult | null>(null);
    const [activeDraft, setActiveDraft] = useState<string | null>(null);
    const [replacesId, setReplacesId] = useState<string | undefined>();
    const [creating, setCreating] = useState(false);

    const [rankingFormula, setRankingFormula] =
        useState<RankingFormula | undefined>();

    const rankingRevision = useRef(0);

    const changeRankingFormula = (formula?: RankingFormula): void => {
        if (
            rankingFormula?.version === formula?.version &&
            rankingFormula?.expression === formula?.expression &&
            rankingFormula?.direction === formula?.direction &&
            rankingFormula?.name === formula?.name
        ) {
            return;
        }

        rankingRevision.current++;
        setRankingFormula(formula);
        setResult(null);
    };
    const draftPayload = useMemo(
        () => ({...buildDraftPayload({
            primary: params.primary,
            extras: params.extras,
            matches,
            rankingFormula,
            result,
            replacesId
        }), constituentRequests: constituents}),
        [params.primary, params.extras, matches, rankingFormula, result, replacesId, constituents]
    );

    useDraftAutosave({enabled: creating && loaded, draftId: activeDraft, payload: draftPayload, history, refresh});
    useMatchTemplateAutosave(creating && loaded, matches, refresh);
    useSharedMatchImport({
        loaded,
        creating,
        addMatches: (imported) => setMatches(current => [...current, ...imported]),
        startImportedDraft: (imported) => {
            const id = newDraftId();
            rankingRevision.current++;
            setRankingFormula(undefined);
            params.reset();
            setReplacesId(undefined);
            setResult(null);
            setConstituents(undefined);
            setMatchState(uniqueMatches(imported.map(m => applySharedOdds(m, readOdds()))));
            setActiveDraft(id);
            setCreating(true);
            void writeDraft(id, {request: toLooseRequest(DEFAULT_PARAMS, imported)}).then(refresh);
        },
        say
    });

    const loadPayload = (id: string, payload: DraftPayload): void => {
        rankingRevision.current++;
        setActiveDraft(id);
        setReplacesId(payload.replacesId);
        const sources = payload.constituentRequests;
        setConstituents(sources);
        setMatchState(uniqueMatches((sources ? sources.flatMap(r => r.matches.filter(m => m.selectedForSlip !== false)) : payload.request.matches ?? []).map(m => applySharedOdds(m, readOdds()))));
        params.load(payload.request, payload.extraRequests);
        setRankingFormula(payload.request.rankingFormula);
        setResult(payload.result ? attachLegacyPlan(payload.result, payload.extraRequests?.length ? undefined : payload.request) : null);
        setCreating(true);
    };

    const newDraft = async (): Promise<void> => {
        const id = newDraftId();
        rankingRevision.current++;
        setRankingFormula(undefined);
        setActiveDraft(id);
        setReplacesId(undefined);
        setConstituents(undefined);
        setMatchState([]);
        params.reset();
        setResult(null);
        setCreating(true);
        await writeDraft(id, {request: toLooseRequest(DEFAULT_PARAMS, [])});
        await refresh();
    };

    const editDraft = (record: SetRecord): void => loadPayload(record.id, record.payload as DraftPayload);

    const openSaved = (record: SetRecord): void => {
        if (record.kind === 'slip-draft') {
            editDraft(record);
            return;
        }
        const saved = record.payload as SavedSlip;
        if (isOlderThan(saved.result.createdAt, ARCHIVE_AFTER_DAYS)) return;
        const draftId = newDraftId();
        const request = {...saved.request, matches: saved.request.matches ?? saved.result.matches ?? []};
        const payload: DraftPayload = {
            result: saved.result,
            request,
            extraRequests: saved.extraRequests,
            constituentRequests: saved.constituentRequests,
            replacesId: saved.result.id
        };
        loadPayload(draftId, payload);
        void writeDraft(draftId, payload);
    };

    const generate = async (forceNew = false): Promise<void> => {
        const revision = ++rankingRevision.current;

        try {
            if (!constituents && (result?.combinedFromCount ?? 1) > 1 && !result?.constituentRequests && !params.extras.length) throw new Error('Original constituent settings are missing; recreate and combine the source sets.');
            const odds = readOdds();
            const selected = constituents ? uniqueMatches(constituents.flatMap(r => r.matches.filter(m => m.selectedForSlip !== false)).map(m => applySharedOdds(m, odds))) : validateSelection(matches.map(m => applySharedOdds(m, odds)));
            const requests = constituents ? constituents.map(r => refreshRequest(r, odds)) : [params.primary, ...params.extras].map(p => toStrictRequest(p, selected, rankingFormula));
            if(constituents){
                const timing=asideTiming(selected);
                if(timing.error)throw new Error(timing.error+' '+timing.hint);
            }
            requests.forEach(r => validateSelection(r.matches));

            const generated: SlipResult[] = [];
            for (const request of requests) {
                generated.push(await resolveSlipSet(request, forceNew));
                if (revision !== rankingRevision.current) return;
            }

            const merged = generated.length === 1
                ? generated[0]!
                : uniteResults(generated, {...requests[0]!, matches: selected});

            if (revision !== rankingRevision.current) return;
            setResult({...merged, constituentRequests: requests});
            if (constituents) setConstituents(requests);

            const suffix = generated.length > 1 ? ` from ${generated.length} parameter sets` : '';
            say(`Generated ${merged.slips.length} slips${suffix}. This set is a draft until you save it.`);
        } catch (e) {
            if (revision !== rankingRevision.current) return;
            say(errorMessage(e), true);
        }
    };

    const generateNew = async (): Promise<void> => {
        const revision = ++rankingRevision.current;
        if (activeDraft) {
            const existing = history.find(h => h.id === activeDraft);
            await writeDraft(activeDraft, draftPayload, existing?.createdAt);
        }
        if (revision !== rankingRevision.current) return;

        const id = newDraftId();
        setActiveDraft(id);
        setReplacesId(undefined);
        setResult(null);
        setCreating(true);

        await writeDraft(id, {...buildDraftPayload({
            primary: params.primary,
            extras: params.extras,
            matches,
            rankingFormula
        }), constituentRequests: constituents});
        await refresh();

        if (revision !== rankingRevision.current) return;
        await generate(true);
    };

    const saveSet = async (): Promise<void> => {
        if (!result || !activeDraft) return;
        if (!window.confirm('Save this slip set to your account?')) return;
        rankingRevision.current++;
        await writeSlipSet(result, {
            result,
            request: draftPayload.request,
            extraRequests: draftPayload.extraRequests,
            constituentRequests: constituents,
            ...(replacesId ? {replacesId} : {})
        });
        await deleteRecord(activeDraft);
        setCreating(false);
        setActiveDraft(null);
        setResult(null);
        say('Slip set saved.');
        await refresh();
        if (navigator.onLine) void syncNow();
    };

    const saveChange = async (changed: SlipResult): Promise<void> => {
        setResult(changed);
        if (!activeDraft) return;
        const record = history.find(h => h.id === activeDraft);
        const data = (record?.payload ?? {}) as DraftPayload;
        await writeDraft(activeDraft, {
            ...data,
            ...draftPayload,
            result: changed,
            replacesId
        }, record?.createdAt);
    };

    const leave = (): void => {
        rankingRevision.current++;
        setCreating(false);
        setResult(null);
    };

    return {
        params, matches, setMatches, result, creating, replacesId,
        rankingFormula, changeRankingFormula, constituents,
        newDraft, editDraft, openSaved, generate, generateNew, saveSet, saveChange, leave
    };
}

/* ==========================================================================
 * 17. Slip-set library state (list view: filters, combine, delete, share)
 * ======================================================================== */

function useSetLibrary(args: {
    history: SetRecord[];
    refresh: () => Promise<void>;
    say: (message: string, error?: boolean) => void;
    globalOutcomes: Record<string, string>;
    editDraft: (record: SetRecord) => void;
}) {
    const {history, refresh, say, globalOutcomes, editDraft} = args;
    const {remoteHistory, removeRemote} = useRemoteSets();
    const [statusFilter, setStatusFilter] = useState('all');
    const [createdFrom, setCreatedFrom] = useState(() => localDate(new Date()));
    const [createdTo, setCreatedTo] = useState(() => localDate(new Date()));    const [selectedSetIds, setSelectedSetIds] = useState<string[]>([]);
    const [shareId, setShareId] = useState<string | null>(null);
    const [modifyTarget, setModifyTarget] = useState<SetRecord | null>(null);
    const [deleteTarget, setDeleteTarget] = useState<SetRecord | null>(null);

    const setRecords = useMemo(
        () => [...history.filter(r => r.kind === 'slip-draft'), ...buildSavedRecords(history, remoteHistory)],
        [history, remoteHistory]
    );
    const filteredSets = filterSets(setRecords, {status: statusFilter, from: createdFrom, to: createdTo});
    const globalMatches = collectGlobalMatches(setRecords, globalOutcomes);

    const promoteDraft = async (record: SetRecord): Promise<void> => {
        const data = record.payload as DraftPayload;
        if (!data.result) {
            editDraft(record);
            say('Generate the slips before saving this draft.');
            return;
        }
        if (!window.confirm('Save this slip set to your account?')) return;
        await writeSlipSet(data.result, {
            result: data.result,
            request: data.request,
            extraRequests: data.extraRequests,
            constituentRequests: data.constituentRequests,
            ...(data.replacesId ? {replacesId: data.replacesId} : {})
        });
        await deleteRecord(record.id);
        await refresh();
        say('Slip set saved.');
        if (navigator.onLine) void syncNow();
    };

    const deleteSet = async (record: SetRecord): Promise<void> => {
        const isDraft = record.kind === 'slip-draft';
        const id = isDraft ? record.id : (record.payload as SavedSlip).result.id;
        const localId = isDraft ? record.id : `slip-${id}`;
        const local = history.find(h => h.id === localId);
        if (!isDraft && (record.id.startsWith('remote-') || local?.syncedAt)) {
            const response = await fetch(`/api/sets/${encodeURIComponent(id)}`, {
                method: 'DELETE',
                credentials: 'same-origin'
            });
            if (!response.ok && response.status !== 404) {
                throw new Error((await response.text()) || `Could not delete slip set (${response.status}).`);
            }
        }
        await deleteRecord(localId);
        await refresh();
        removeRemote(id);
        setDeleteTarget(null);
        say('Slip set deleted.');
    };

    const combineSelectedSets = async (): Promise<void> => {
        const selected = setRecords.filter(r => selectedSetIds.includes(r.id));
        if (selected.length < 2) {
            say('Select at least two generated sets to combine.', true);
            return;
        }
        const results = selected.map(record => {
            const data = record.payload as SavedSlip | DraftPayload;
            return data.result ? withSetMetadata(data.result, [data.request, ...(data.extraRequests ?? [])]) : null;
        }).filter((r): r is SlipResult => r !== null);
        if (results.length < 2) {
            say('Each selected set must have generated slips.', true);
            return;
        }
        const base = (selected[0]!.payload as DraftPayload | SavedSlip).request;
        const constituentRequests = selected.flatMap(record => {
            const data = record.payload as DraftPayload;
            return data.constituentRequests ?? data.result?.constituentRequests ?? [data.request, ...(data.extraRequests ?? [])];
        });
        if (constituentRequests.some(r => !r.matches?.length || !r.method || !(r.amount > 0)) || selected.some(record => {
            const d = record.payload as DraftPayload;
            return (d.result?.combinedFromCount ?? 1) > 1 && !d.constituentRequests && !d.result?.constituentRequests && !d.extraRequests?.length;
        })) {
            say('Original generation settings are missing. Recreate the source sets before combining.', true);
            return;
        }
        const request = {...base, matches: uniqueMatches(constituentRequests.flatMap(r => r.matches.filter(m => m.selectedForSlip !== false)))} as SlipRequest;
        await writeDraft(newDraftId(), {request, constituentRequests, result: {...uniteResults(results, request), constituentRequests}});
        setSelectedSetIds([]);
        await refresh();
        say('Combined set created as a new draft; the source sets were kept.');
    };

    const copyShare = async (value: string): Promise<void> => {
        try {
            await navigator.clipboard.writeText(value);
            say('Copied to clipboard.');
            setShareId(null);
        } catch {
            say('Clipboard access failed. Select and copy the share value manually.', true);
        }
    };

    const copyPlacedAmounts = async (slipResult: SlipResult): Promise<void> => {
        const amounts = placedAmounts(slipResult);
        if (!amounts.length) {
            say('Mark at least one slip as Bet placed first.', true);
            return;
        }
        try {
            await navigator.clipboard.writeText(amounts.map(value => stakeCopy(value)).join(', '));
            say(`Copied ${amounts.length} placed stake amount${amounts.length === 1 ? '' : 's'} in slip order.`);
        } catch {
            say('Clipboard access failed. Allow clipboard access and try again.', true);
        }
    };

    const toggleSelected = (id: string, checked: boolean): void =>
        setSelectedSetIds(cur => checked ? [...cur, id] : cur.filter(x => x !== id));

    return {
        filters: {statusFilter, setStatusFilter, createdFrom, setCreatedFrom, createdTo, setCreatedTo},
        filteredSets, globalMatches,
        selectedSetIds, setSelectedSetIds, toggleSelected,
        shareId, setShareId, modifyTarget, setModifyTarget, deleteTarget, setDeleteTarget,
        promoteDraft, deleteSet, combineSelectedSets, copyShare, copyPlacedAmounts
    };
}

/* ==========================================================================
 * 18. List-view components
 * ======================================================================== */
function SetFilters({filters}: {filters: ReturnType<typeof useSetLibrary>['filters']}): JSX.Element {
    const selectToday = (): void => {
        const today = localDate(new Date());
        filters.setCreatedFrom(today);
        filters.setCreatedTo(today);
    };

    const selectTwoDays = (): void => {
        const today = new Date();
        const yesterday = new Date(today);
        yesterday.setDate(today.getDate() - 1);
        filters.setCreatedFrom(localDate(yesterday));
        filters.setCreatedTo(localDate(today));
    };
    const selectMonth = (): void => {
        const now = new Date();
        const first = new Date(now.getFullYear(), now.getMonth(), 1);
        const last = new Date(now.getFullYear(), now.getMonth() + 1, 0);

        filters.setCreatedFrom(localDate(first));
        filters.setCreatedTo(localDate(last));
    };

    return <div className="slip-set-filters">
        <div className="date-filter-shortcuts">
            <button type="button" onClick={selectToday}>Today</button>
            <button type="button" onClick={selectTwoDays}>Last two days</button>
            <button type="button" onClick={selectMonth}>This month</button>
        </div>

        <label className="field"><span>Status</span>
            <select value={filters.statusFilter}
                    onChange={e => filters.setStatusFilter(e.target.value)}>
                <option value="all">All</option>
                <option value="draft">Drafts</option>
                <option value="saved">Saved</option>
                <option value="archived">Archived</option>
            </select>
        </label>

        <label className="field"><span>Created from</span>
            <input type="date" value={filters.createdFrom}
                   onChange={e => filters.setCreatedFrom(e.target.value)}/>
        </label>

        <label className="field"><span>Created to</span>
            <input type="date" value={filters.createdTo}
                   onChange={e => filters.setCreatedTo(e.target.value)}/>
        </label>
    </div>;
}

function GlobalResultsPanel({matches, onSelect}: {
    matches: (readonly [string, GlobalMatchRow])[];
    onSelect: (name: string, event: string) => void;
}): JSX.Element {
    const undecided = matches.filter(([, v]) => !v.resultValue).length;
    return <details className="card settlement-panel global-results">
        <summary><strong>Set results · all open matches first</strong><small>{undecided} undecided</small></summary>
        <p className="muted compact">Choose outcomes once here; they update every slip set containing that match.</p>
        <div className="settlement-list">{matches.map(([name, data]) =>
            <label className={`field ${data.resultValue ? 'result-decided' : ''}`} key={name}>
                <span>{fixtureLabel(name)}{!data.resultValue && <small>Open</small>}</span>
                <select
                    value={[...data.outcomes].find(o => normalizeOutcome(o) === normalizeOutcome(data.resultValue)) ?? ''}
                    onChange={e => onSelect(name, e.target.value)}>
                    <option value="">Not decided</option>
                    {[...data.outcomes].map(outcome => <option key={outcome}
                                                               value={outcome}>{formatOutcome(outcome)}</option>)}
                </select>
            </label>)}
        </div>
    </details>;
}

function CombineToolbar({filteredIds, selectedCount, onSelectAll, onClear, onCombine}: {
    filteredIds: string[];
    selectedCount: number;
    onSelectAll: (ids: string[]) => void;
    onClear: () => void;
    onCombine: () => void;
}): JSX.Element {
    return <div className="set-combine-toolbar">
        <button type="button" onClick={() => onSelectAll(filteredIds)}>Select all sets</button>
        <button type="button" onClick={onClear}>Clear all</button>
        <button type="button" className="primary" disabled={selectedCount < 2} onClick={onCombine}>
            Combine selected into a new draft ({selectedCount})
        </button>
    </div>;
}

function ShareMenu({open, onToggle, items}: {
    open: boolean;
    onToggle: () => void;
    items: { label: string; onClick: () => void }[];
}): JSX.Element {
    return <div className="share-menu-wrap">
        <button className="icon-action" title="Share" aria-label="Share" onClick={onToggle}>↗</button>
        {open && <div className="share-menu">
            {items.map(item => <button key={item.label} onClick={item.onClick}>{item.label}</button>)}
        </div>}
    </div>;
}

function SetCardActions({record, slipResult, archived, shareOpen, library}: {
    record: SetRecord;
    slipResult?: SlipResult;
    archived: boolean;
    shareOpen: boolean;
    library: ReturnType<typeof useSetLibrary> & { editDraft: (record: SetRecord) => void };
}): JSX.Element {
    const isDraft = record.kind === 'slip-draft';
    const viewKey = slipResult?.viewKey ?? '';
    return <div className="set-card-actions">
        {slipResult && <button type="button" className="secondary-action"
                               disabled={!slipResult.slips.some(s => s.placed)}
                               title="Copy one amount per placed bet, including each flow entry"
                               onClick={() => void library.copyPlacedAmounts(slipResult)}>Copy amounts placed in
            bets</button>}
        {isDraft ? <>
            <button className="icon-action" title="Modify draft" aria-label="Modify draft"
                    onClick={() => library.editDraft(record)}>✎
            </button>
            {slipResult && <button className="icon-action" title="Save set" aria-label="Save set"
                                   onClick={() => void library.promoteDraft(record)}>✓</button>}
            <button className="icon-action danger-action" title="Delete draft" aria-label="Delete draft"
                    onClick={() => library.setDeleteTarget(record)}>⌫
            </button>
        </> : !archived && <button className="icon-action" title="Modify set" aria-label="Modify set"
                                   onClick={() => library.setModifyTarget(record)}>✎</button>}
        {!isDraft && <>
            <button className="icon-action danger-action" title="Delete set" aria-label="Delete set"
                    onClick={() => library.setDeleteTarget(record)}>⌫
            </button>
            <ShareMenu open={shareOpen}
                       onToggle={() => library.setShareId(shareOpen ? null : record.id)}
                       items={[
                           {label: 'Copy token', onClick: () => void library.copyShare(viewKey)},
                           {
                               label: 'Copy link',
                               onClick: () => void library.copyShare(`${location.origin}${location.pathname}?view=${encodeURIComponent(viewKey)}`)
                           }
                       ]}/>
        </>}
    </div>;
}

function SetListCard({
                         record, globalOutcomes, library, onSelectOutcome
                     }: {
    record: SetRecord;
    globalOutcomes: Record<string, string>;
    library: ReturnType<typeof useSetLibrary> & { editDraft: (record: SetRecord) => void };
    onSelectOutcome: (name: string, outcome: string) => void;
}): JSX.Element {
    const data = record.payload as SavedSlip | DraftPayload;
    const slipResult = data.result;
    const status = setStatusOf(record);
    const label = status.charAt(0).toUpperCase() + status.slice(1);
    const combinedCount = slipResult?.combinedFromCount ?? data.combinedFromCount ?? 1;
    const display = displayResultFor(record, globalOutcomes);

    return <details className="card set-list-card"
                    onDoubleClick={e => {
                        e.stopPropagation();

                        const card = e.currentTarget;
                        card.open = true;

                        if (!document.fullscreenElement) {
                            void card.requestFullscreen();
                        }
                    }}
    >
        <summary>
            <label className="set-select-check" onClick={e => e.stopPropagation()}>
                <input type="checkbox" checked={library.selectedSetIds.includes(record.id)}
                       onChange={e => library.toggleSelected(record.id, e.target.checked)}/><span>Combine</span>
            </label>
            <strong>{slipResult?.slips.length ?? 0} slips · {slipResult?.matches?.length ?? 0} matches</strong>
            <span className={`status-tag ${status}`}>{label}</span>
            {combinedCount > 1 && <span className="status-tag combined-tag">Combined · {combinedCount} sets</span>}
            <small>Created {new Date(record.createdAt).toLocaleString()}</small>
            {slipResult && <small>Payout {money(slipResult.payout)} · Stake {stakeText(slipResult.totalStake)}</small>}
        </summary>
        <SetCardActions record={record} slipResult={slipResult} archived={status === 'archived'}
                        shareOpen={library.shareId === record.id} library={library}/>
        {display && <ResultView
            result={display}
            readOnly
            outcomes={globalOutcomes}
            onSelectOutcome={onSelectOutcome}
        />}
    </details>;
}

function ConfirmModal({title, message, confirmLabel, danger = false, onCancel, onConfirm}: {
    title: string;
    message: string;
    confirmLabel: string;
    danger?: boolean;
    onCancel: () => void;
    onConfirm: () => void;
}): JSX.Element {
    return <div className="modal-backdrop" role="presentation" onMouseDown={e => {
        if (e.target === e.currentTarget) onCancel();
    }}>
        <section className="account-modal" role="dialog" aria-modal="true">
            <h2>{title}</h2>
            <p>{message}</p>
            <div className="set-card-actions">
                <button onClick={onCancel}>Cancel</button>
                <button className={danger ? 'danger-action' : 'primary'} onClick={onConfirm}>{confirmLabel}</button>
            </div>
        </section>
    </div>;
}

function SlipListScreen({library, globalOutcomes, syncStatus, onSelectOutcome, onCreate, onError}: {
    library: ReturnType<typeof useSetLibrary> & {
        editDraft: (record: SetRecord) => void;
        openSaved: (record: SetRecord) => void
    };
    globalOutcomes: Record<string, string>;
    syncStatus: SyncStatus;
    onSelectOutcome: (name: string, event: string) => void;
    onCreate: () => void;
    onError: (message: string) => void;
}): JSX.Element {
    const {filteredSets, deleteTarget, modifyTarget} = library;
    return <>
        <div className="slips-title">
            <div>
                <span className="eyebrow">Your bet slip sets</span>
                <h2>Slips</h2>
                <p className="muted">{filteredSets.length} matching sets</p>
            </div>
            <div className="sync-mini">{syncStatus.queued} pending sync</div>
        </div>
        <SetFilters filters={library.filters}/>
        <GlobalResultsPanel matches={library.globalMatches} onSelect={onSelectOutcome}/>
        {filteredSets.length > 1 && <CombineToolbar filteredIds={filteredSets.map(r => r.id)}
                                                    selectedCount={library.selectedSetIds.length}
                                                    onSelectAll={library.setSelectedSetIds}
                                                    onClear={() => library.setSelectedSetIds([])}
                                                    onCombine={() => void library.combineSelectedSets()}/>}
        {filteredSets.length
            ? filteredSets.map(record => <SetListCard
                key={record.id}
                record={record}
                globalOutcomes={globalOutcomes}
                library={library}
                onSelectOutcome={onSelectOutcome}
            />)
            : <p className="muted">No slip sets match these filters.</p>}
        <button type="button" className="slips-fab" title="Create a new slip set" aria-label="Create a new slip set"
                onClick={onCreate}>＋
        </button>
        {deleteTarget && <ConfirmModal title="Delete slip set?" danger confirmLabel="Delete set"
                                       message="This permanently removes the set from this account and deletes its synced copy."
                                       onCancel={() => library.setDeleteTarget(null)}
                                       onConfirm={() => void library.deleteSet(deleteTarget).catch(e => onError(errorMessage(e)))}/>}
        {modifyTarget && <ConfirmModal title="Modify saved set?" confirmLabel="Modify set"
                                       message="This opens the set in the builder. It will remain a draft until you save your changes."
                                       onCancel={() => library.setModifyTarget(null)}
                                       onConfirm={() => {
                                           library.openSaved(modifyTarget);
                                           library.setModifyTarget(null);
                                       }}/>}
    </>;
}

/* ==========================================================================
 * 19. Builder-view components
 * ======================================================================== */

function BuilderHeading({replacing, onBack}: { replacing: boolean; onBack: () => void }): JSX.Element {
    return <div className="builder-heading">
        <button onClick={onBack}>← Slips</button>
        <div>
            <h2>{replacing ? 'Modify slip set' : 'Create slip set'}</h2>
            <p className="muted">Unsaved work is retained as a draft on this device.</p>
        </div>
    </div>;
}

function MatchToolbar({matches, setMatches, onCopy, say}: {
    matches: MatchInput[];
    setMatches: (updater: (current: MatchInput[]) => MatchInput[]) => void;
    onCopy: (value: string) => void;
    say: (message: string, error?: boolean) => void;
}): JSX.Element {
    const [shareOpen, setShareOpen] = useState(false);
    const [tokenInput, setTokenInput] = useState('');
    const setSelectedForAll = (selectedForSlip: boolean): void =>
        setMatches(current => current.map(m => ({...m, selectedForSlip})));
    const addSharedMatches = async (): Promise<void> => {
        try {
            const imported = await decodeMatchToken(tokenInput.trim());
            setMatches(cur => [...cur, ...imported]);
            setTokenInput('');
            say('Shared matches added.');
        } catch (e) {
            say(errorMessage(e), true);
        }
    };
    return <div className="match-selection-tools">
        <button type="button" onClick={() => setSelectedForAll(true)}>Select all</button>
        <button type="button" onClick={() => setSelectedForAll(false)}>Clear all</button>
        <div className="share-menu-wrap">
            <button type="button" onClick={() => setShareOpen(v => !v)}>Share matches</button>
            {shareOpen && <div className="share-menu">
                <button onClick={() => void encodeMatchToken(matches).then(onCopy).catch(e => say(errorMessage(e), true))}>Copy token</button>
                <button
                    onClick={() => void encodeMatchToken(matches).then(token => onCopy(`${location.origin}${location.pathname}?matches=${encodeURIComponent(token)}#slips`)).catch(e => say(errorMessage(e), true))}>Copy
                    link
                </button>
            </div>}
        </div>
        <input value={tokenInput} onChange={e => setTokenInput(e.target.value)} placeholder="Paste match token"/>
        <button type="button" onClick={addSharedMatches}>Add shared matches</button>
    </div>;
}

function TeamManager({teams, sports, onSave}: {teams: TeamInfo[]; sports: SportInfo[]; onSave: (teams: TeamInfo[]) => void}): JSX.Element {
    const [query, setQuery] = useState('');
    const [editing, setEditing] = useState<string | null>(null);
    const [name, setName] = useState('');
    const [sport, setSport] = useState('');
    const [error, setError] = useState('');
    return <details className="card"><summary>Manage teams ({teams.length})</summary>
        <p className="muted">Catalog changes affect future selections only. Existing matches and saved slips remain unchanged.</p>
        <input aria-label="Search saved teams" placeholder="Search teams" value={query} onChange={e => setQuery(e.target.value)}/>
        {teams.filter(t => t.name.toLowerCase().includes(query.toLowerCase())).map(t => <div key={t.name} className="card">
            {editing === t.name ? <>
                <input aria-label="Team name" value={name} onChange={e => setName(e.target.value)}/>
                <select aria-label="Team sport" value={sport} onChange={e => setSport(e.target.value)}>{[...new Set([sport, ...sports.map(s => s.name)])].map(s => <option key={s}>{s}</option>)}</select>
                <button type="button" onClick={() => {
                    const trimmed = name.trim();
                    if (!trimmed || teams.some(other => other.name !== t.name && other.name.toLowerCase() === trimmed.toLowerCase())) { setError('Enter a unique, nonempty team name.'); return; }
                    onSave(teams.map(other => other.name === t.name ? {name: trimmed, sport} : other)); setEditing(null); setError('');
                }}>Save</button><button type="button" onClick={() => {setEditing(null); setError('');}}>Cancel</button>
            </> : <><strong>{t.name}</strong> <small>{t.sport}</small> <button type="button" onClick={() => {setEditing(t.name); setName(t.name); setSport(t.sport); setError('');}}>Edit</button>
                <button type="button" onClick={() => {if (window.confirm(`Delete ${t.name} from the team catalog?`)) onSave(teams.filter(other => other.name !== t.name));}}>Delete</button></>}
        </div>)}{error && <p role="alert">{error}</p>}
    </details>;
}

function MatchesSection({matches, setMatches, teams, sports, onCreateTeam, onCopy, say}: {
    matches: MatchInput[];
    setMatches: (updater: (current: MatchInput[]) => MatchInput[]) => void;
    teams: TeamInfo[];
    sports: SportInfo[];
    onCreateTeam: (team: TeamInfo) => void;
    onCopy: (value: string) => void;
    say: (message: string, error?: boolean) => void;
}): JSX.Element {
    const [open, setOpen] = useState(true);
    const timing=asideTiming(matches);
    return <>
        {timing.hint&&<div className="card" role="status">{timing.hint}{timing.error&&<p className="bad">{timing.error}</p>}</div>}
        <div className="section-heading match-area-heading">
            <button type="button" className="section-toggle" aria-expanded={open} onClick={() => setOpen(o => !o)}>
                <span>{open ? '▾' : '▸'} Matches</span>
            </button>
            <span className="count-badge">{matches.length}</span>
        </div>
        {open && <>
            <MatchToolbar matches={matches} setMatches={setMatches} onCopy={onCopy} say={say}/>
            <p className="muted compact">Enter multipliers even before choosing teams to preview the payout or loss
                amount.</p>
            {matches.map((m, i) => <MatchEditor key={m.id} match={m} teams={teams} sports={sports}
                                                onCreateTeam={onCreateTeam}
                                                onChange={(v) => setMatches(cur => cur.map(x => x.id === m.id ? v : x))}
                                                onRemove={() => setMatches(cur => cur.filter((_, j) => j !== i))}/>)}
            <div className="match-add-tools">
                <button className="secondary-action add-match" onClick={() => setMatches(cur => [...cur, newMatch()])}>＋
                    Add match
                </button>
            </div>
        </>}
    </>;
}

function ParameterCard({title, params, amountPlaceholder, onChange, onRemove}: {
    title: string;
    params: ParamSettings;
    amountPlaceholder?: string;
    onChange: (patch: Partial<ParamSettings>) => void;
    onRemove?: () => void;
}): JSX.Element {
    const preview = evaluateMathExpression(params.amount);
    return <div className="parameter-card">
        {onRemove && <button type="button" className="parameter-remove" aria-label={`Remove ${title.toLowerCase()}`}
                             title="Remove parameter set" onClick={onRemove}>×</button>}
        <h4>{title}</h4>
        <div className="parameter-fields">
            <label className="field"><span>Stake mode</span>
                <select value={params.method} onChange={e => onChange({method: e.target.value as Method})}>
                    {STAKE_MODES.map(v => <option key={v}>{v}</option>)}
                </select>
            </label>
            <label className="field"><span>Amount</span>
                <div className="formula-input-wrap">
                    <input value={params.amount} placeholder={amountPlaceholder}
                           onChange={e => onChange({amount: e.target.value})}
                           onKeyDown={e => {
                               if (e.key === 'Enter') {
                                   e.preventDefault();
                                   e.currentTarget.blur();
                               }
                           }}/>
                    {preview !== null && <small className="calc-preview">= {money(preview)}</small>}
                </div>
            </label>
            <label className="field"><span>Matches per slip</span>
                <input type="number" value={params.eventsPerSlip}
                       onChange={e => onChange({eventsPerSlip: e.target.value})}/>
            </label>
            <label className="field"><span>Minimum multiplier</span>
                <input type="number" value={params.minimum} onChange={e => onChange({minimum: e.target.value})}/>
            </label>
            <label className="field check parameter-summarize">
                <input type="checkbox" checked={params.summarize}
                       onChange={e => onChange({summarize: e.target.checked})}/>
                <span>Summarize slips</span>
            </label>
        </div>
    </div>;
}

function SlipSettingsPanel({builder}: { builder: ReturnType<typeof useSlipBuilder> }): JSX.Element {
    const {params, result} = builder;
    return <section className="card generation-card">
        <h3>Slip settings</h3>
        {builder.constituents ? <p className="muted">Regeneration uses the original settings and formulas of all {builder.constituents.length} constituent sets.</p> : <>
        <FormulaPicker
            value={builder.rankingFormula}
            sample={result ? { ...result, params: params.extras.length || (result.combinedFromCount ?? 1) > 1 || (result.stakePlans?.length ?? 0) > 1 ? undefined : toLooseRequest(params.primary, builder.matches) } : null}
            onChange={builder.changeRankingFormula}
        />
        <div className="parameter-cards-grid">
            <ParameterCard title="Parameter set 1" params={params.primary} amountPlaceholder="100*(1+0.03)"
                           onChange={params.patchPrimary}/>
            {params.extras.map((extra, i) => <ParameterCard key={extra.id} title={`Parameter set ${i + 2}`}
                                                            params={extra}
                                                            onChange={(patch) => params.patchExtra(i, patch)}
                                                            onRemove={() => params.removeExtra(i)}/>)}
        </div>
        <button type="button" onClick={params.addExtra}>＋ Add parameter set</button></>}
        <div className="generation-actions">
            <button className="primary" onClick={() => void builder.generate(true)}>
                {result ? 'Regenerate slips' : 'Generate slips'}
            </button>
            {result && <>
                <button type="button" onClick={() => void builder.generateNew()}>Generate new slips</button>
                <button className="primary" onClick={() => void builder.saveSet()}>Save set</button>
            </>}
        </div>
    </section>;
}

/* ==========================================================================
 * 20. SlipsView (composition root)
 * ======================================================================== */

export function SlipsView({section,navigate,onOpenSaved: _onOpenSaved}: { section:Section; navigate:(s:Section)=>void; onOpenSaved: (result: SlipResult) => void }): JSX.Element {
    const {status, isError, say} = useStatusMessage();
    const [, refreshStakeDisplay] = useState(0);
    useEffect(() => {
        const update = () => refreshStakeDisplay(n => n + 1);
        window.addEventListener('stake-display-changed', update);
        return () => window.removeEventListener('stake-display-changed', update);
    }, []);
    const syncStatus = useBackgroundSync();
    const {history, refresh} = useLocalHistory();
    const catalog = useCatalog((message) => say(message, true));
    const builder = useSlipBuilder({history, refresh, loaded: catalog.loaded, say});
    const library = useSetLibrary({
        history,
        refresh,
        say,
        globalOutcomes: catalog.globalOutcomes,
        editDraft: builder.editDraft
    });
    const libraryWithBuilder = {...library, editDraft: builder.editDraft, openSaved: builder.openSaved};

    return <LedgerProvider><div className="slips-view">
        <Workspace section={section} navigate={navigate} tracked={catalog.tracked} manual={catalog.manual}
          sets={library.filteredSets.length} open={library.globalMatches.filter(([,v])=>!v.resultValue).length}
          pending={syncStatus.queued} creating={builder.creating}
          create={()=>{navigate('slips');if(!builder.creating)void builder.newDraft()}}/>
        {section==='matches'&&<>
          <GlobalResultsPanel matches={library.globalMatches} onSelect={(name,value)=>void catalog.setMatchOutcome(name,value)}/>
          <ResultArchive outcomes={catalog.globalOutcomes}/>
          <TeamManager teams={catalog.teams} sports={catalog.sports} onSave={catalog.saveTeams}/>
        </>}
        <div hidden={section!=='slips'}>
        {!builder.creating
            ? <><SlipListScreen library={libraryWithBuilder} globalOutcomes={catalog.globalOutcomes}
                              syncStatus={syncStatus}
                              onSelectOutcome={(name, event) => void catalog.setMatchOutcome(name, event)}
                              onCreate={() => void builder.newDraft()}
                              onError={(message) => say(message, true)}/></>
            : <>
                <BuilderHeading replacing={Boolean(builder.replacesId)} onBack={builder.leave}/>
                {catalog.loaded && <TeamManager teams={catalog.teams} sports={catalog.sports} onSave={catalog.saveTeams}/>}
                {builder.constituents ? <section className="card"><h3>Matches in combined set</h3>
                    {builder.matches.map(m => <label key={matchKey(m)} className="field"><span>{m.home} vs {m.away} ({outcomeNames(m).join(' / ')})</span>
                        <input value={initialMultiplierText(m)} onChange={e => {
                            const text = e.target.value;
                            builder.setMatches(current => current.map(x => matchKey(x) === matchKey(m) ? {...x, multiplierText: text, events: parseMultipliers(text, outcomeNames(x))} : x));
                        }}/></label>)}
                </section> : <MatchesSection matches={builder.matches} setMatches={builder.setMatches}
                                teams={catalog.teams} sports={catalog.sports}
                                onCreateTeam={catalog.saveTeam}
                                onCopy={(value) => void library.copyShare(value)} say={say}/>}
                <SlipSettingsPanel builder={builder}/>
                <div className={isError ? 'status bad' : 'status'} role="status">{status}</div>
                {builder.result && <ResultView
                    result={{
                        ...builder.result,
                        settledEvents: forSet(builder.result,catalog.globalOutcomes)
                    }}
                    outcomes={catalog.globalOutcomes}
                    onSelectOutcome={(name, event) => {
                        void catalog.setMatchOutcome(name, event);
                    }}
                    onChange={c => void builder.saveChange(c).catch(e => say(String(e), true))}
                />}

            </>}
    </div></div></LedgerProvider>;
}
