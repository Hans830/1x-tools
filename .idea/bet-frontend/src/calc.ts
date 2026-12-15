/** All calculator logic lives here; nothing in this file touches the network. */

export interface Decimal {
  readonly digits: bigint;
  readonly scale: number;
}

/** Parses "12", "1.85" or "1,85" exactly (no floating point). */
export function parseDecimal(text: string): Decimal | null {
  const match = /^(\d+)(?:[.,](\d+))?$/.exec(text.trim());
  if (!match) return null;
  const fraction = match[2] ?? '';
  return { digits: BigInt((match[1] ?? '') + fraction), scale: fraction.length };
}

/** Rounds half up to whole cents. */
export function toCents(d: Decimal): bigint {
  if (d.scale <= 2) return d.digits * 10n ** BigInt(2 - d.scale);
  const divisor = 10n ** BigInt(d.scale - 2);
  return (d.digits + divisor / 2n) / divisor;
}

/** Stake needed to reach `payout` at `multiplier`, rounded UP to the cent. */
export function stakeCents(payout: Decimal, multiplier: Decimal): bigint | null {
  if (payout.digits === 0n || multiplier.digits === 0n) return null;
  const numerator = toCents(payout) * 10n ** BigInt(multiplier.scale);
  return (numerator + multiplier.digits - 1n) / multiplier.digits;
}

export function formatCents(cents: bigint): string {
  const sign = cents < 0n ? '-' : '';
  const abs = cents < 0n ? -cents : cents;
  return `${sign}${abs / 100n}.${(abs % 100n).toString().padStart(2, '0')}`;
}

/** Splits on spaces or semicolons; commas count as decimal points. Throws on bad tokens. */
export function parseMultipliers(line: string): number[] {
  const withoutComment = line.split('#')[0] ?? '';
  return withoutComment
    .split(/[\s;]+/)
    .filter((token) => token.length > 0)
    .map((token) => {
      const d = parseDecimal(token);
      if (d === null || d.digits === 0n) throw new Error(`Invalid multiplier: ${token}`);
      return Number(token.replace(',', '.'));
    });
}

export interface Gain {
  readonly returnPerUnit: number;
  readonly gain: number;
}

/**
 * ASSUMPTION: arbitrage gain for covering every outcome in the set:
 * return per unit staked = 1 / sum(1 / multiplier); gain = that - 1.
 * Replace the body with a port of ArbitrageMixer.calculateGain if it differs.
 */
export function calculateGain(multipliers: readonly number[]): Gain {
  const impliedProbability = multipliers.reduce((sum, m) => sum + 1 / m, 0);
  const returnPerUnit = 1 / impliedProbability;
  return { returnPerUnit, gain: returnPerUnit - 1 };
}
