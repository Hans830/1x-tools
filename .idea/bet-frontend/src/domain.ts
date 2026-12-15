import type { MatchInput } from './api';

export type EventName = 'HOME_WIN' | 'DRAW' | 'AWAY_WIN' | 'DUMMY';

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
      if (names.has(input.name)) throw new Error(`Duplicate event ${input.name} in ${home} vs ${away}.`);
      names.add(input.name);
      return new MatchEvent(input.name);
    });
    for (const event of matchEvents) matchEvents.filter((other) => other !== event).forEach((other) => event.mutuallyExclusive.add(other.name));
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
    const product = this.events.reduce((value, event) => Math.floor(value * event.multiplier * 1000) / 1000, 1);
    return Math.floor(product * (this.events.length >= 3 && !this.withBonus ? 1.03 : 1) * 1000) / 1000;
  }
  setStake(value: number): void {
    if (!Number.isFinite(value) || value < 0) throw new Error('Stake must be non-negative.');
    this.stake = Math.ceil(value * 100) / 100;
  }
  get payout(): number { return this.stake < 0 ? -1 : Math.floor(this.stake * this.multiplier * 100) / 100; }
}

export class BettingSet {
  constructor(readonly slips: readonly BetSlip[], readonly matches: readonly Match[]) {}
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
    if (multipliers.some((m) => !Number.isFinite(m) || m <= 1)) throw new Error('Multipliers must be finite and greater than 1.');
    const inverseSum = multipliers.reduce((sum, multiplier) => sum + 1 / multiplier, 0);
    return (1 - inverseSum) / inverseSum;
  }

  static createArbitrageSlips(matches: readonly Match[]): BetSlip[] {
    let rows: EventInformation[][] = [[]];
    for (const match of matches) {
      rows = rows.flatMap((row) => match.events.map((event) => [...row, event]));
    }
    return rows.map((row) => new BetSlip(row));
  }
}

export function validateMatchInputs(inputs: readonly MatchInput[]): Match[] {
  if (inputs.length === 0) throw new Error('Add at least one match.');
  return inputs.map((input, index) => new Match(input.id || `match-${index + 1}`, input.home, input.away, input.events, input.setAside ?? false));
}
