import { compileRanking, type RankingFormula } from './FormulaEvaluator.ts';

export interface SavedFormula extends RankingFormula { id: string; name: string }
type StorageAccess = Pick<Storage, 'getItem' | 'setItem'>;

/** Saved formulas are private to the active account and remain on this device. */
export class FormulaStore {
  constructor(private readonly storage: StorageAccess = localStorage) {}

  private key(): string {
    const account = this.storage.getItem('bet:active-account');
    if (!account) throw new Error('Sign in before saving or loading ranking formulas.');
    return `bet:ranking-formulas:v1:${encodeURIComponent(account)}`;
  }
  list(): SavedFormula[] {
    const raw = this.storage.getItem(this.key());
    if (!raw) return [];
    const entries: unknown = JSON.parse(raw);
    if (!Array.isArray(entries)) throw new Error('Invalid saved ranking formulas.');
    return entries.map(item => {
      if (!item || typeof item.id !== 'string' || typeof item.name !== 'string' ||
          item.version !== 1 || !['max', 'min'].includes(item.direction) || typeof item.expression !== 'string')
        throw new Error('Invalid saved ranking formula.');
      return { id: item.id, name: item.name, version: 1, direction: item.direction, expression: item.expression };
    });
  }
  save(name: string, formula: RankingFormula, id?: string): SavedFormula {
    const trimmed = name.trim();
    if (!trimmed || trimmed.length > 100) throw new Error('Enter a formula name of 1–100 characters.');
    compileRanking(formula);
    const saved: SavedFormula = { id: id ?? crypto.randomUUID(), name: trimmed, version: 1,
      direction: formula.direction, expression: formula.expression };
    const entries = this.list();
    if (entries.some(item => item.id !== saved.id && item.direction === saved.direction && item.expression === saved.expression))
      throw new Error('An identical ranking formula is already saved. Select or edit that formula instead.');
    const index = entries.findIndex(item => item.id === saved.id);
    if (index >= 0) entries[index] = saved; else entries.push(saved);
    this.storage.setItem(this.key(), JSON.stringify(entries));
    return saved;
  }
  delete(id: string): void {
    this.storage.setItem(this.key(), JSON.stringify(this.list().filter(item => item.id !== id)));
  }
}
