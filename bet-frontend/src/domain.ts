import type { EventName, MatchInput, SlipRequest, SlipResult } from './api';
import { compileRanking } from './formula/FormulaEvaluator';
import { BestSetFinder } from './formula/BestSetFinder';


export class MatchEvent {
  readonly mutuallyExclusive = new Set<EventName>();
  constructor(readonly name: EventName) {}
}

export class EventInformation {
  constructor(readonly match: Match, readonly event: MatchEvent, readonly multiplier: number) {
    if (!Number.isFinite(multiplier) || multiplier <= 1) throw new Error('Multiplier must be finite and greater than 1.');
  }
}

export class Match {
  readonly events: EventInformation[];
  constructor(readonly id: string, readonly home: string, readonly away: string,
              eventInputs: MatchInput['events'], readonly setAside = false) {
    if (!home.trim() || !away.trim() || eventInputs.length === 0) throw new Error('Each match needs team names and at least one event.');
    const names = new Set<EventName>();
    const matchEvents = eventInputs.map((input) => {
      const name = input.name.trim();
      if (!name) throw new Error(`Every priced outcome needs a name in ${home} vs ${away}.`);
      const key = name.toLocaleLowerCase();
      if (names.has(key)) throw new Error(`Duplicate event ${name} in ${home} vs ${away}.`);
      names.add(key);
      return new MatchEvent(input.name);
    });
    for (const event of matchEvents) {
      matchEvents.filter((other) => other !== event).forEach((other) => event.mutuallyExclusive.add(other.name));
    }
    this.events = eventInputs.map((input, i) => new EventInformation(this, matchEvents[i]!, input.multiplier));
  }
  asString(): string { return `${this.home} vs ${this.away}`; }
}

export class BetSlip {
  stake = -1;
  withBonus = false;
  constructor(readonly events: readonly EventInformation[]) {
    if (events.length === 0) throw new Error('A bet slip needs at least one event.');
  }
  get multiplier(): number {
    const products = this.events.reduce((value, event) => Math.floor(value * event.multiplier * 1000) / 1000, 1);
    return Math.floor(products * (this.events.length >= 3 && !this.withBonus ? 1.03 : 1) * 1000) / 1000;
  }
  setStake(value: number): void {
    if (!Number.isFinite(value) || value < 0) throw new Error('Stake must be non-negative.');
    this.stake = Math.ceil(value * 100) / 100;
  }
  get payout(): number { return this.stake < 0 ? -1 : Math.floor(this.stake * this.multiplier * 100) / 100; }
}

export class BettingSet {
  constructor(readonly slips: readonly BetSlip[], readonly matches: readonly Match[], readonly setAside: readonly Match[]) {}
  get arbitrageMultiplier(): number {
    const inverseSum = this.slips.reduce((sum, slip) => sum + 1 / slip.multiplier, 0);
    if (inverseSum <= 0) throw new Error('Cannot calculate an empty betting set.');
    return 1 / inverseSum;
  }
  get gain(): number { return this.arbitrageMultiplier - 1; }
}

export class SubsetFactory {
  static orderedSubsetsOfSize<T>(values: readonly T[], size: number): T[][] {
    if (!Number.isInteger(size) || size < 0 || size > values.length) throw new Error('Invalid subset size.');
    const result: T[][] = [];
    const visit = (start: number, picked: T[]): void => {
      if (picked.length === size) { result.push([...picked]); return; }
      for (let i = start; i <= values.length - (size - picked.length); i++) {
        picked.push(values[i]!); visit(i + 1, picked); picked.pop();
      }
    };
    visit(0, []);
    return result;
  }
}

export class ArbitrageMixer {
  static calculateGain(multipliers: readonly number[]): number {
    if (multipliers.length === 0 || multipliers.some((m) => !Number.isFinite(m) || m <= 1)) {
      throw new Error('Multipliers must be finite and greater than 1.');
    }
    const inverseSum = multipliers.reduce((sum, multiplier) => sum + 1 / multiplier, 0);
    return (1 - inverseSum) / inverseSum;
  }

  static createArbitrageSlips(matches: readonly Match[]): BetSlip[] {
    if (matches.length === 0) throw new Error('At least one match is needed to create slips.');
    let rows: EventInformation[][] = [[]];
    for (const match of matches) rows = rows.flatMap((row) => match.events.map((event) => [...row, event]));
    const unique = new Map<string, BetSlip>();
    for (const row of rows) {
      const signature = row.map((event) => `${event.match.id}\u001f${event.event.name}`).sort().join('\u001e');
      if (!unique.has(signature)) unique.set(signature, new BetSlip(row));
    }
    return [...unique.values()];
  }
}

export function validateMatchInputs(inputs: readonly MatchInput[]): Match[] {
  if (inputs.length === 0) throw new Error('Add at least one match.');
  return inputs.map((input, index) => {
    const homeSport = input.homeSport ?? input.sport;
    const awaySport = input.awaySport ?? input.sport;
    if (homeSport && awaySport && homeSport.toLocaleLowerCase() !== awaySport.toLocaleLowerCase()) {
      throw new Error(`${input.home} and ${input.away} play different sports and cannot be paired.`);
    }
    return new Match(input.id || `match-${index + 1}`, input.home, input.away, input.events, input.setAside ?? false);
  });
}

type Row = Array<EventInformation | null>;

function eventAt(row: Row, column: Match): EventInformation | null {
  return row.find((event) => event !== null && event.match === column) ?? null;
}

function removeIdentity<T>(items: T[], target: T): void {
  const index = items.indexOf(target);
  if (index >= 0) items.splice(index, 1);
}

function summarizeColumn(table: Row[], observed: Row[], keys: Set<EventName>, column: Match): boolean {
  if (table.length === 0) return true;
  const observedKeys = new Set<EventName>();
  for (const row of [...observed]) {
    const event = eventAt(row, column);
    if (event === null) {
      for (const old of [...observed]) removeIdentity(table, old);
      observed.splice(0, observed.length, row);
      table.push(row);
      return true;
    }
    if (observedKeys.has(event.event.name)) {
      removeIdentity(observed, row);
      removeIdentity(table, row);
    } else observedKeys.add(event.event.name);
  }
  if (observed.length > keys.size || observedKeys.size > keys.size) throw new Error('There are more events in this column than possible events.');
  if (observed.length === keys.size) {
    if (observedKeys.size !== observed.length || [...keys].some((key) => !observedKeys.has(key))) throw new Error('Duplicate events prevent summarization.');
    for (const row of observed) removeIdentity(table, row);
    const row = observed[0];
    if (!row) return true;
    const index = row.findIndex((event) => event?.match === column);
    if (index >= 0) row[index] = null;
    observed.splice(0, observed.length, row);
    table.push(row);
    return true;
  }
  return false;
}

function summarizeColumns(table: Row[], observed: Row[], possible: Map<Match, Set<EventName>>, columns: Match[]): boolean {
  if (table.length === 0 || observed.length === 0 || columns.length === 0) return true;
  const [column, ...remaining] = columns;
  if (!column) return true;
  const keys = possible.get(column) ?? new Set<EventName>();
  if (remaining.length === 0) return summarizeColumn(table, observed, keys, column);
  for (const row of table) {
    const event = eventAt(row, column);
    if (event !== null && !keys.has(event.event.name)) throw new Error(`Invalid event in ${column.asString()}.`);
  }
  let valid = true;
  for (const key of keys) {
    const group = observed.filter((row) => eventAt(row, column)?.event.name === key);
    for (const row of group) removeIdentity(observed, row);
    if (!summarizeColumns(table, group, new Map(possible), [...remaining])) valid = false;
    observed.push(...group);
  }
  return valid && summarizeColumn(table, observed, keys, column);
}

function summarizeSlips(set: BettingSet, minimumMultiplier: number): BettingSet {
  const bonus = set.slips.filter((slip) => slip.events.every((event) => event.multiplier >= minimumMultiplier))
    .sort((a, b) => a.multiplier - b.multiplier)[0];
  if (!bonus) throw new Error('No slip meets the minimum multiplier required for the bonus.');
  bonus.withBonus = true;
  const possible = new Map<Match, Set<EventName>>();
  for (const match of set.matches) possible.set(match, new Set(match.events.map((event) => event.event.name)));
  const columns = [...set.matches].sort((a, b) => {
    const gainA = ArbitrageMixer.calculateGain(a.events.map((event) => event.multiplier));
    const gainB = ArbitrageMixer.calculateGain(b.events.map((event) => event.multiplier));
    return gainB - gainA;
  });
  const table: Row[] = set.slips.filter((slip) => slip !== bonus).map((slip) => [...slip.events]);
  const observed = [...table];
  summarizeColumns(table, observed, possible, columns);
  const summarized = table.map((row) => new BetSlip(row.filter((event): event is EventInformation => event !== null)));
  return new BettingSet([bonus, ...summarized], set.matches, set.setAside);
}

function setStakes(set: BettingSet, request: SlipRequest, bonusSlip: BetSlip): void {
  let payout: number;
  if (request.method === 'Bonus') payout = bonusSlip.multiplier * request.amount;
  else if (request.method === 'Total') payout = request.amount * (1 + ArbitrageMixer.calculateGain(set.slips.map((slip) => slip.multiplier)));
  else payout = request.amount;
  for (const slip of set.slips) slip.setStake(payout / slip.multiplier);
}

interface PreparedCandidate {
  set: BettingSet;
  slips: SlipResult['slips'];
}

function prepareCandidate(
    candidate: BettingSet,
    request: SlipRequest,
    asideEvent: EventInformation | undefined
): PreparedCandidate {

  const set = request.summarize
      ? summarizeSlips(candidate, request.minimumMultiplier)
      : candidate;

  const bonusSlip = request.summarize
      ? set.slips[0]!
      : [...set.slips].sort(
          (a, b) => a.multiplier - b.multiplier
      )[0]!;

  setStakes(set, request, bonusSlip);

  const slips = set.slips.map((slip, index) => {
    const accumulatorBonus =
        slip.events.length >= 3 && !slip.withBonus
            ? 1.03
            : 1;

    const baseMultiplier = slip.events.reduce(
        (value, event) =>
            Math.floor(value * event.multiplier * 1000) / 1000,
        1
    );

    const bonusEvent = slip === bonusSlip
        ? asideEvent
        : undefined;

    const finalMultiplier = Math.floor(
        slip.multiplier * (bonusEvent?.multiplier ?? 1) * 1000
    ) / 1000;

    return {
      index,
      multiplier: finalMultiplier,
      stake: slip.stake,
      payout: Math.floor(
          slip.stake * finalMultiplier * 100
      ) / 100,

      ...(accumulatorBonus > 1 ? {
        accumulatorBonus,
        baseStake: slip.stake / accumulatorBonus,
        basePayout: Math.floor(
            slip.stake *
            baseMultiplier *
            (bonusEvent?.multiplier ?? 1) * 100
        ) / 100
      } : {}),

      events: [
        ...slip.events.map(event => ({
          match: event.match.asString(),
          matchId: event.match.id,
          event: event.event.name,
          multiplier: event.multiplier
        })),

        ...(bonusEvent ? [{
          match: bonusEvent.match.asString(),
          matchId: bonusEvent.match.id,
          event: bonusEvent.event.name,
          multiplier: bonusEvent.multiplier,
          bonusMatch: true
        }] : [])
      ]
    };
  });

  slips.sort(
      (a, b) =>
          b.events.length - a.events.length ||
          a.index - b.index
  );

  return { set, slips };
}

export function generateSlipSet(request: SlipRequest, requestHash: string): SlipResult {
  if (!Number.isFinite(request.amount) || request.amount <= 0) throw new Error('Amount must be greater than zero.');
  if (!Number.isFinite(request.minimumMultiplier) || request.minimumMultiplier <= 1) throw new Error('Minimum multiplier must be greater than 1.');
  const matches = validateMatchInputs(request.matches);
  const regular = matches.filter((match) => !match.setAside);
  const aside = matches.filter((match) => match.setAside);
  const size = request.numberOfEventPerSlip;
  if (!Number.isInteger(size) || size < 1 || size > regular.length) throw new Error('Matches per slip must be between 1 and the number of regular matches.');
  const asideEvent = request.method === 'Bonus'
      ? aside.flatMap(match => match.events)
          .filter(event =>
              event.multiplier >= request.minimumMultiplier
          )
          .sort((a, b) => a.multiplier - b.multiplier)[0]
      : undefined;

  let prepared: PreparedCandidate;

  if (request.rankingFormula) {

    const formula = request.rankingFormula;

    const evaluator = compileRanking(formula);

    const finder = new BestSetFinder<PreparedCandidate>(
        formula.direction,
        candidate => evaluator.score({ ...candidate, matches: request.matches })
    );

    for (const subset of SubsetFactory.orderedSubsetsOfSize(
        regular, size
    )) {
      const candidate = new BettingSet(
          ArbitrageMixer.createArbitrageSlips(subset),
          subset,
          aside
      );

      if (
          request.summarize &&
          !candidate.slips.some(slip =>
              slip.events.every(event =>
                  event.multiplier >= request.minimumMultiplier
              )
          )
      ) {
        continue;
      }

      finder.consider(
          prepareCandidate(candidate, request, asideEvent)
      );
    }

    if (!finder.best) {
      throw new Error(
          'No generated set can be scored by this ranking formula.'
      );
    }

    prepared = finder.best.candidate;

  } else {

    let best: BettingSet | null = null;

    for (const subset of SubsetFactory.orderedSubsetsOfSize(
        regular, size
    )) {
      const candidate = new BettingSet(
          ArbitrageMixer.createArbitrageSlips(subset),
          subset,
          aside
      );

      if (
          best === null ||
          candidate.arbitrageMultiplier > best.arbitrageMultiplier
      ) {
        best = candidate;
      }
    }

    if (!best) {
      throw new Error('No betting sets were generated.');
    }

    prepared = prepareCandidate(best, request, asideEvent);
  }

  const {
    set: best,
    slips: unsortedSlips
  } = prepared;
  const appearance = new Map<string, number>();
  for (const slip of unsortedSlips) {
    for (const match of new Set(slip.events.map((event) => event.match))) {
      appearance.set(match, (appearance.get(match) ?? 0) + 1);
    }
  }
  const slips = unsortedSlips.map((slip) => ({
    ...slip,
    events: [...slip.events].sort((a, b) => (appearance.get(b.match) ?? 0) - (appearance.get(a.match) ?? 0)),
  })).sort((a, b) => b.events.length - a.events.length || a.index - b.index)
    .map((slip, index) => ({ ...slip, index }));
  const payout = slips.length ? Math.min(...slips.map((slip) => slip.payout)) : 0;
  const totalStake = slips.reduce((sum, slip) => sum + slip.stake, 0);
  const totalNonBonusStake = request.method === 'Bonus' ? totalStake - request.amount : totalStake;
  const profit = payout - totalNonBonusStake;
  const profitPercent = totalNonBonusStake > 0 ? profit / totalNonBonusStake * 100 : 0;
  const lossPercent = totalStake > 0 ? (totalStake - payout) / totalStake * 100 : 0;
  const randomBytes = crypto.getRandomValues(new Uint8Array(32));
  const viewKey = btoa(String.fromCharCode(...randomBytes)).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/g, '');
  return {
    id: crypto.randomUUID(), viewKey, requestHash, cached: false, createdAt: new Date().toISOString(),
    payout, totalStake, totalNonBonusStake, profit, profitPercent, lossPercent,
    bonusParameterCount: request.method === 'Bonus' && request.amount > 0 ? 1 : 0,
    totalBonusAmount: request.method === 'Bonus' && request.amount > 0 ? request.amount : 0,
    matches: request.matches.map((match) => ({ ...match, events: match.events.map((event) => ({ ...event })), outcomeNames: match.outcomeNames ? [...match.outcomeNames] : undefined })),
    profitability: best.arbitrageMultiplier, slips,
  };
}
