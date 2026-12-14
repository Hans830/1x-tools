import { calculateGain, parseMultipliers } from '../calc';
import { el, errorMessage } from '../ui';

export function mountProfit(root: HTMLElement): void {
  const input = el('textarea', {
    rows: 6, placeholder: 'One set of multipliers per line, e.g.\n2.1 3.4 4.05\n1.9 2.2',
  });
  const output = el('div', { className: 'rows' });

  const render = (): void => {
    const results = input.value.split('\n').map((line, i) => ({ line, i }))
      .filter(({ line }) => (line.split('#')[0] ?? '').trim().length > 0)
      .map(({ line, i }) => {
        try {
          const { gain, returnPerUnit } = calculateGain(parseMultipliers(line));
          const cls = gain >= 0 ? 'good' : 'bad';
          return el('div', { className: 'card' },
            el('div', { className: 'muted', textContent: `Line ${i + 1}: ${line.trim()}` }),
            el('strong', { className: `big ${cls}`, textContent: `${(gain * 100).toFixed(4)} %` }),
            el('span', { className: 'muted', textContent: ` gain · return per unit ${returnPerUnit.toFixed(6)}` }));
        } catch (error) {
          return el('div', { className: 'card bad', textContent: `Line ${i + 1}: ${errorMessage(error)}` });
        }
      });
    output.replaceChildren(...results);
  };
  input.addEventListener('input', render);
  root.append(
    el('p', { className: 'muted', textContent: 'Separate multipliers with spaces. Commas are read as decimal points.' }),
    input, output);
}
