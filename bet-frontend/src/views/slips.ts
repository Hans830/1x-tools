import * as api from '../api';
import { cacheClear } from '../cache';
import { el, errorMessage, field } from '../ui';

const today = (): string => new Date().toLocaleDateString('en-CA');

export function mountSlips(root: HTMLElement): void {
  const date = el('input', { type: 'date', value: today() });
  const setSelect = el('select');
  const matches = el('textarea', { rows: 8, placeholder: 'Matches text. The server adds the first (events) line if it is missing.' });
  const status = el('div', { className: 'status', role: 'status' });
  const slipList = el('div', { className: 'chips' });
  const output = el('pre', { className: 'output' });

  const method = el('select');
  (['Bonus', 'Total', 'payout'] as const).forEach((m) => method.append(el('option', { value: m, textContent: m })));
  const amount = el('input', { type: 'number', min: '0', step: 'any', value: '10000' });
  const events = el('input', { type: 'number', min: '0', max: '255', step: '1', value: '1' });
  const minimum = el('input', { type: 'number', min: '0', step: 'any', value: '1' });
  const summarize = el('input', { type: 'checkbox', checked: true });

  const say = (text: string, bad = false): void => {
    status.textContent = text;
    status.className = bad ? 'status bad' : 'status';
  };
  const guard = async (work: () => Promise<void>): Promise<void> => {
    try { await work(); } catch (error) { say(errorMessage(error), true); }
  };

  /** Concrete set number for the current selection ("latest" resolves to the highest). */
  const currentSet = async (): Promise<number> => {
    const sets = await api.listSets(date.value);
    const chosen = setSelect.value;
    const n = chosen === 'latest' ? sets[sets.length - 1] : Number(chosen);
    if (n === undefined || !sets.includes(n)) throw new Error('That set does not exist yet. Save matches to create it.');
    return n;
  };

  const refreshSets = async (): Promise<void> => {
    const sets = await api.listSets(date.value);
    const previous = setSelect.value;
    setSelect.replaceChildren(el('option', { value: 'latest', textContent: 'latest' }),
      ...sets.map((n) => el('option', { value: String(n), textContent: `set${n}` })));
    if ([...setSelect.options].some((o) => o.value === previous)) setSelect.value = previous;
  };

  const refreshSlips = async (n: number): Promise<void> => {
    const names = await api.listSlips(date.value, n);
    slipList.replaceChildren(...names.map((name) => el('button', {
      className: 'chip', textContent: name.replace('slips_summary_', ''), title: name,
      onclick: () => void guard(async () => {
        output.textContent = await api.getSlip(date.value, n, name);
        say(`Showing ${name}`);
      }),
    })));
    if (names.length === 0) slipList.textContent = 'No slip files yet.';
  };

  const load = (force: boolean) => async (): Promise<void> => {
    await refreshSets();
    const n = await currentSet();
    matches.value = await api.getMatches(date.value, n, force);
    await refreshSlips(n);
    say(`Loaded set${n} of ${date.value}${force ? '' : ' (cached copy if available)'}.`);
  };

  const save = async (): Promise<void> => {
    const sets = await api.listSets(date.value);
    const n = setSelect.value === 'latest' ? sets[sets.length - 1] : Number(setSelect.value);
    say(n === undefined ? await api.createSet(date.value, matches.value)
      : await api.putMatches(date.value, n, matches.value));
    await load(true)();
  };

  const saveNew = async (): Promise<void> => {
    say(await api.createSet(date.value, matches.value));
    await refreshSets();
    setSelect.value = 'latest';
    await load(true)();
  };

  const create = async (): Promise<void> => {
    const n = await currentSet();
    const result = await api.createSlips(date.value, n, {
      summarize: summarize.checked,
      method: method.value as api.Method,
      amount: Number(amount.value),
      minimumMultiplier: Number(minimum.value),
      numberOfEventPerSlip: Number(events.value),
    });
    output.textContent = result.text;
    say(result.fromCache ? 'Same request and matches as before: answered from the cache.' : 'Slips created by the server.');
    await refreshSlips(n);
  };

  const run = (work: () => Promise<void>) => (): void => void guard(work);
  date.addEventListener('change', run(async () => { await refreshSets(); await load(false)(); }));
  setSelect.addEventListener('change', run(load(false)));

  root.append(
    el('div', { className: 'card' },
      el('div', { className: 'inline' }, field('Date', date), field('Set', setSelect),
        el('button', { textContent: 'Load', onclick: run(load(false)) }),
        el('button', { textContent: 'Refresh from server', onclick: run(load(true)) })),
      matches,
      el('div', { className: 'inline' },
        el('button', { textContent: 'Save to this set', onclick: run(save) }),
        el('button', { textContent: 'Save as new set', onclick: run(saveNew) }))),
    el('div', { className: 'card' },
      el('div', { className: 'inline' }, field('Mode', method), field('Amount', amount),
        field('Events per slip', events), field('Min. multiplier', minimum),
        el('label', { className: 'field check' }, summarize, el('span', { textContent: 'Summarise' }))),
      el('button', { className: 'primary', textContent: 'Create slips', onclick: run(create) })),
    status,
    el('div', { className: 'card' }, el('h3', { textContent: 'Slip files' }), slipList, output),
    el('button', {
      className: 'link', textContent: 'Clear local cache',
      onclick: () => say(`Removed ${cacheClear()} cached entries.`),
    }));
  void guard(async () => { await refreshSets(); });
}
