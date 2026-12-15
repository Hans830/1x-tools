import { type Decimal, formatCents, parseDecimal, stakeCents, toCents } from '../calc';
import { el, field } from '../ui';
import { evaluateMathExpression, formatExpressionValue } from '../math';

function parseAmountFormula(source: string): Decimal | null {
  const value = evaluateMathExpression(source);
  return value === null ? null : parseDecimal(formatExpressionValue(value));
}

interface Row {
  readonly node: HTMLElement;
  readonly update: () => void;
}

function describeRemaining(cents: bigint): string {
  if (cents > 0n) return `${formatCents(cents)} left`;
  return cents === 0n ? 'Fully staked' : `Fully staked (over by ${formatCents(-cents)})`;
}

function createRow(getPayout: () => Decimal | null, remove: () => void): Row {
  const placed: bigint[] = [];
  const multiplier = el('input', { type: 'text', inputMode: 'decimal', placeholder: 'e.g. 1.85' });
  const amount = el('input', { type: 'text', inputMode: 'decimal', placeholder: 'e.g. (10+5)/2' });
  const stake = el('strong', { className: 'big' });
  const remaining = el('span', { className: 'muted' });
  const chips = el('div', { className: 'chips' });

  const update = (): void => {
    const payout = getPayout();
    const m = parseDecimal(multiplier.value);
    const need = payout !== null && m !== null ? stakeCents(payout, m) : null;
    const total = placed.reduce((a, b) => a + b, 0n);
    stake.textContent = need === null ? '–' : formatCents(need);
    remaining.textContent = need === null ? '' : describeRemaining(need - total);
    chips.replaceChildren(...placed.map((cents, i) => el('button', {
      className: 'chip', title: 'Remove', textContent: `${formatCents(cents)} ×`,
      onclick: () => { placed.splice(i, 1); update(); },
    })));
  };

  const addAmount = (): void => {
    const parsed = parseAmountFormula(amount.value);
    if (parsed === null || parsed.digits <= 0n) return;
    placed.push(toCents(parsed));
    amount.value = '';
    update();
  };
  multiplier.addEventListener('input', update);
  amount.addEventListener('keydown', (e) => { if (e.key === 'Enter') addAmount(); });

  const node = el('div', { className: 'card row' },
    field('Multiplier', multiplier),
    el('div', { className: 'result' }, el('span', { className: 'muted', textContent: 'Stake needed ' }), stake),
    el('div', { className: 'inline' }, amount, el('button', { textContent: 'Add bet', onclick: addAmount })),
    chips, remaining,
    el('button', { className: 'link', textContent: 'Remove multiplier', onclick: remove }));
  return { node, update };
}

export function mountStake(root: HTMLElement): void {
  const payout = el('input', { type: 'text', inputMode: 'decimal', placeholder: 'e.g. 500 or (250+250)' });
  const rowsBox = el('div', { className: 'rows' });
  const rows: Row[] = [];
  const getPayout = (): Decimal | null => parseAmountFormula(payout.value);
  const updateAll = (): void => rows.forEach((r) => r.update());

  const addRow = (): void => {
    const row: Row = createRow(getPayout, () => {
      rows.splice(rows.indexOf(row), 1);
      row.node.remove();
    });
    rows.push(row);
    rowsBox.append(row.node);
  };
  payout.addEventListener('input', updateAll);
  addRow();

  root.append(
    el('p', { className: 'muted', textContent: 'Amount fields accept +, -, *, /, and parentheses. Stake = payout ÷ multiplier, rounded up to the cent. Add the bets you place to see what is left.' }),
    field('Desired payout', payout), rowsBox,
    el('button', { textContent: '+ Add multiplier', onclick: addRow }));
}
