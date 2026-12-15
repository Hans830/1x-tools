import * as api from '../api';
import { allRecords, clearSynced, putRecord, type LocalRecord } from '../localStore';
import { fetchSharedSet, startPeriodicSync, subscribeSync, syncNow, type SyncStatus } from '../sync';
import { el, errorMessage, field } from '../ui';

const SAMPLE = JSON.stringify([
  { id: 'm1', home: 'Team A', away: 'Team B', events: [
    { name: 'HOME_WIN', multiplier: 2.4 }, { name: 'DRAW', multiplier: 3.2 }, { name: 'AWAY_WIN', multiplier: 3.1 },
  ] },
  { id: 'm2', home: 'Team C', away: 'Team D', events: [
    { name: 'HOME_WIN', multiplier: 2.1 }, { name: 'DRAW', multiplier: 3.4 }, { name: 'AWAY_WIN', multiplier: 3.5 },
  ] },
], null, 2);

function displayResult(result: api.SlipResult): HTMLElement {
  return el('div', {},
    el('div', { className: 'card' },
      el('strong', { textContent: `Payout ${result.payout.toFixed(2)} · total stake ${result.totalStake.toFixed(2)}` }),
      el('div', { className: 'muted', textContent: `Non-bonus stake ${result.totalNonBonusStake.toFixed(2)} · profit ${result.profit.toFixed(2)} · profitability ${result.profitability.toFixed(4)}` }),
      el('label', { className: 'field' }, el('span', { textContent: 'Read-only viewing key' }),
        el('input', { readOnly: true, value: result.viewKey, onclick: (event) => (event.currentTarget as HTMLInputElement).select() })),
      el('span', { className: 'muted', textContent: 'Share this key to let someone view this saved set of slips.' })),
    ...result.slips.map((slip) => el('div', { className: 'card' },
      el('strong', { textContent: `Slip ${slip.index + 1} · ${slip.multiplier.toFixed(3)} × · stake ${slip.stake.toFixed(2)} · payout ${slip.payout.toFixed(2)}` }),
      el('ul', {}, ...slip.events.map((event) => el('li', { textContent: `${event.match}: ${event.event} (${event.multiplier})` }))))));
}

export function mountSlips(root: HTMLElement): void {
  const matchJson = el('textarea', { rows: 13, value: SAMPLE, spellcheck: false });
  const status = el('div', { className: 'status', role: 'status' });
  const output = el('div');
  const history = el('div', { className: 'rows' });
  const method = el('select');
  (['Bonus', 'Total', 'payout'] as const).forEach((m) => method.append(el('option', { value: m, textContent: m })));
  const amount = el('input', { type: 'number', min: '0.01', step: 'any', value: '100' });
  const events = el('input', { type: 'number', min: '1', max: '255', step: '1', value: '1' });
  const minimum = el('input', { type: 'number', min: '1.001', step: 'any', value: '1.01' });
  const summarize = el('input', { type: 'checkbox', checked: false });
  const viewKeyInput = el('input', { type: 'text', placeholder: 'Paste a viewing key' });
  const syncStatus = el('span', { className: 'muted' });

  const say = (text: string, bad = false): void => {
    status.textContent = text;
    status.className = bad ? 'status bad' : 'status';
  };
  const run = (work: () => Promise<void>) => async (): Promise<void> => {
    try { await work(); } catch (error) { say(errorMessage(error), true); }
  };

  const refreshHistory = async (): Promise<void> => {
    const records = (await allRecords()).filter((r) => r.kind === 'slip-set') as LocalRecord<{ result: api.SlipResult; request: api.SlipRequest }>[];
    records.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    history.replaceChildren(...records.map((record) => {
      const result = record.payload.result;
      return el('button', { className: 'card', textContent: `${new Date(record.createdAt).toLocaleString()} · ${result.slips.length} slips · key ${result.viewKey}`,
        onclick: () => output.replaceChildren(displayResult(result)) });
    }));
    if (records.length === 0) history.textContent = 'No locally saved slip sets yet.';
  };

  const create = async (): Promise<void> => {
    const matches = JSON.parse(matchJson.value) as api.MatchInput[];
    if (!Array.isArray(matches) || matches.length === 0) throw new Error('Enter a non-empty JSON list of matches.');
    const request: api.SlipRequest = {
      summarize: summarize.checked, method: method.value as api.Method,
      amount: Number(amount.value), minimumMultiplier: Number(minimum.value),
      numberOfEventPerSlip: Number(events.value), matches,
    };
    const timestamp = new Date().toISOString();
    await putRecord({ id: 'matches-current', kind: 'matches', createdAt: timestamp, updatedAt: timestamp, payload: matches });
    say('Matches saved on this device. Generating slips…');
    const result = await api.createSlips(request);
    await putRecord({ id: `slip-${result.id}`, kind: 'slip-set', createdAt: timestamp, updatedAt: timestamp, payload: { result, request } });
    output.replaceChildren(displayResult(result));
    say(`Created ${result.slips.length} slips${result.cached ? ' (reused the existing unique set)' : ''}. Local copy saved; sync runs every minute.`);
    await refreshHistory();
  };

  const openView = async (): Promise<void> => {
    const result = await fetchSharedSet(viewKeyInput.value.trim()) as api.SlipResult;
    output.replaceChildren(displayResult(result));
    say('Showing shared slips in read-only mode.');
  };

  const updateSync = (state: SyncStatus): void => {
    syncStatus.textContent = `${state.queued} pending · ${state.lastSyncAt ? `last sync ${new Date(state.lastSyncAt).toLocaleTimeString()}` : 'waiting for first sync'}`;
  };
  const unsubscribe = subscribeSync(updateSync);
  const stop = startPeriodicSync();
  root.addEventListener('remove', () => { unsubscribe(); stop(); }, { once: true });

  root.append(
    el('p', { className: 'muted', textContent: 'Match format: JSON list. Each match has home, away and events (HOME_WIN, DRAW, AWAY_WIN or DUMMY) with decimal multipliers. Matches and generated slips stay on this device and sync in compressed batches every minute.' }),
    el('div', { className: 'card' },
      field('Matches JSON', matchJson),
      el('div', { className: 'inline' }, field('Stake mode', method), field('Amount', amount), field('Matches per slip', events), field('Minimum multiplier', minimum),
        el('label', { className: 'field check' }, summarize, el('span', { textContent: 'Summarize slips' }))),
      el('button', { className: 'primary', textContent: 'Create bet slips', onclick: () => { void run(create)(); } })),
    status, output,
    el('div', { className: 'card' }, el('h3', { textContent: 'View shared bet slips' }),
      el('div', { className: 'inline' }, field('Viewing key', viewKeyInput), el('button', { textContent: 'View', onclick: () => { void run(openView)(); } }))),
    el('div', { className: 'card' }, el('div', { className: 'inline' }, el('h3', { textContent: 'This device' }), syncStatus,
      el('button', { textContent: 'Sync now', onclick: () => { void run(async () => { const count = await syncNow(); say(`Synced ${count} local records.`); })(); } }),
      el('button', { className: 'link', textContent: 'Delete synced local history', onclick: () => { void run(async () => { const count = await clearSynced(); await refreshHistory(); say(`Deleted ${count} synced records from this device. Unsynced records were kept.`); })(); } }))),
    el('h3', { textContent: 'Saved slip sets' }), history);
  void allRecords().then((records) => {
    const savedMatches = records.find((record) => record.id === 'matches-current');
    if (savedMatches) matchJson.value = JSON.stringify(savedMatches.payload, null, 2);
  });
  void refreshHistory();
}
