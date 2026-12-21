/** Collapse complete sets of mutually exclusive outcomes. All other events must be identical.
 * Never produce an empty ticket, and never invent combinations that were not selected.
 */
export interface OutcomeColumn { match: string; outcomes: readonly string[] }
export interface SelectionEvent { match: string; event: string; multiplier: number; bonusMatch?: boolean }

const signature = (events: readonly SelectionEvent[]): string =>
  JSON.stringify(events.map(e => [e.match, e.event, e.multiplier, Boolean(e.bonusMatch)])
    .sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b))));

export function summarizeEventRows<T extends SelectionEvent>(
  input: readonly (readonly T[])[], columns: readonly OutcomeColumn[]
): T[][] {
  let rows = input.map(row => [...row]);
  let changed = true;
  while (changed) {
    changed = false;
    for (const column of columns) {
      const expected = new Set(column.outcomes);
      if (!expected.size) continue;
      const buckets = new Map<string, { indices: number[]; outcomes: Set<string>; remaining: T[] }>();
      for (let i = 0; i < rows.length; i++) {
        const row = rows[i]!;
        const event = row.find(e => e.match === column.match && !e.bonusMatch);
        if (!event || !expected.has(event.event) || row.filter(e => e.match === column.match).length !== 1) continue;
        const remaining = row.filter(e => e !== event);
        if (!remaining.length) continue;
        const key = signature(remaining);
        const bucket = buckets.get(key) ?? { indices: [], outcomes: new Set<string>(), remaining };
        bucket.indices.push(i);
        bucket.outcomes.add(event.event);
        buckets.set(key, bucket);
      }
      const removed = new Set<number>();
      const replacements = new Map<number, T[]>();
      for (const bucket of buckets.values()) {
        // Duplicate rows are not a complete set of distinct outcomes.
        if (bucket.outcomes.size !== expected.size || bucket.indices.length !== expected.size) continue;
        for (const index of bucket.indices) removed.add(index);
        replacements.set(bucket.indices[0]!, bucket.remaining);
      }
      if (removed.size) {
        rows = rows.flatMap((row, i) => replacements.has(i) ? [replacements.get(i)!] : removed.has(i) ? [] : [row]);
        changed = true;
      }
    }
  }
  return rows;
}
