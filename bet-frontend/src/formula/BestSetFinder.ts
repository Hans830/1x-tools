import type { Direction } from './FormulaEvaluator.ts';

/** Streaming comparator: evaluate once per candidate, keep only the current winner. */
export class BestSetFinder<T> {
  best: { candidate: T; score: number } | null = null;
  constructor(private readonly direction: Direction, private readonly evaluate: (candidate: T) => number | null) {}
  consider(candidate: T): void {
    const score = this.evaluate(candidate);
    if (score === null || !Number.isFinite(score)) return;
    if (!this.best || (this.direction === 'max' ? score > this.best.score : score < this.best.score)) {
      this.best = { candidate, score };
    }
  }
}
