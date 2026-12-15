import { useEffect, useMemo, useState, type JSX, type KeyboardEvent } from 'react';
import { cacheSlipSet, findCachedSlipSet, slipRequestHash, type MatchInput, type Method, type SlipRequest, type SlipResult } from '../api';
import { allRecords, deleteRecord, putRecord, type LocalRecord } from '../localStore';
import { startPeriodicSync, subscribeSync, syncNow, type SyncStatus } from '../sync';
import { generateSlipSet, validateMatchInputs } from '../domain';
import { evaluateAmountList, evaluateMathExpression } from '../math';

const DEFAULT_OUTCOMES = ['Home win', 'Draw', 'Away win'];
export type SportInfo = { name: string; events: string[] };
export const DEFAULT_SPORTS: SportInfo[] = [
  { name: 'Basketball', events: ['Home win', 'Away win'] },
  { name: 'Football', events: [...DEFAULT_OUTCOMES] },
  { name: 'Tennis', events: ['Home win', 'Away win'] },
  { name: 'Ice hockey', events: [...DEFAULT_OUTCOMES] },
  { name: 'Baseball', events: ['Home win', 'Away win'] },
  { name: 'Other', events: [...DEFAULT_OUTCOMES] },
];
type TeamInfo = { name: string; sport: string };
type SavedSlip = { result: SlipResult; request: SlipRequest };

function outcomeNames(match: MatchInput): string[] {
  return match.outcomeNames?.length ? match.outcomeNames : match.events.map((event) => event.name);
}

function initialMultiplierText(match: MatchInput): string {
  if (typeof match.multiplierText === 'string') return match.multiplierText;
  const names = outcomeNames(match);
  return names.map((name) => String(match.events.find((event) => event.name === name)?.multiplier ?? '')).join(',');
}

function parseMultipliers(text: string, names: string[]): MatchInput['events'] {
  const parsed: MatchInput['events'] = [];
  let position = 0;
  for (const group of text.split(',')) {
    if (!group.trim()) { position += 1; continue; }
    for (const token of group.trim().split(/\s+/)) {
      const name = names[position];
      const validNumber = /^\d+(?:\.\d{1,3})?$/.test(token);
      parsed.push({ name: name ?? `Invalid extra position ${position + 1}`,
        multiplier: validNumber ? Number(token) : Number.NaN });
      position += 1;
    }
  }
  return parsed;
}

function formatOutcome(name: string): string {
  return name.replaceAll('_', ' ').replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function money(value: number): string { return value.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }
function formatMultiplier(value: number): string { return value.toFixed(3).replace(/\.?0+$/, ''); }
function cents(value: number): number { return Math.round((value + Number.EPSILON) * 100) / 100; }
function amountToReach(payout: number, multiplier: number, bonus: number): string {
  const raw = payout / (multiplier * bonus);
  return Math.max(0, Math.ceil((raw - 1e-10) * 100) / 100).toFixed(2);
}
function slipStatus(slip: SlipResult['slips'][number], settled: Record<string, string> | undefined): 'WON' | 'LOST' | 'PENDING' {
  const events = slip.events;
  if (events.some((event) => settled?.[event.match] && settled[event.match] !== event.event)) return 'LOST';
  if (events.length > 0 && events.every((event) => Boolean(settled?.[event.match]) && settled?.[event.match] === event.event)) return 'WON';
  return 'PENDING';
}

function SlipFlowPanel({ result, slip, editable, onChange }: {
  result: SlipResult; slip: SlipResult['slips'][number]; editable: boolean; onChange?: (result: SlipResult) => void;
}): JSX.Element {
  const [open, setOpen] = useState(false);
  const [minimized, setMinimized] = useState(false);
  const bonus = slip.accumulatorBonus && slip.accumulatorBonus > 1 ? slip.accumulatorBonus : 1;
  const defaultMultiplier = Math.max(1.001, slip.multiplier / bonus);
  const [multiplier, setMultiplier] = useState(String(slip.flowMultiplier ?? defaultMultiplier));
  const [amount, setAmount] = useState('');
  const entries = slip.flowEntries ?? [];
  const remainingPayout = cents(slip.payout - entries.reduce((sum, item) => sum + cents(item.amount * item.multiplier * bonus), 0));
  const activeDefault = slip.flowMultiplier ?? entries.at(-1)?.multiplier ?? defaultMultiplier;
  const multiplierValue = Number(multiplier);
  const multiplierValid = Number.isFinite(multiplierValue) && multiplierValue > 1;
  const stakeValue = evaluateMathExpression(amount);
  const stakeValid = stakeValue !== null && stakeValue > 0;
  const requiredStake = multiplierValid ? remainingPayout / (multiplierValue * bonus) : 0;
  const openFlow = (): void => {
    if (!open) { setMultiplier(String(activeDefault)); setAmount(amountToReach(remainingPayout, activeDefault, bonus)); setOpen(true); setMinimized(false); }
    else setMinimized((value) => !value);
  };
  const recordStake = (): void => {
    if (!multiplierValid || stakeValue === null || stakeValue <= 0) return;
    const nextEntries = [...entries, { multiplier: multiplierValue, amount: cents(stakeValue) }];
    const nextSlip = { ...slip, flowMultiplier: multiplierValue, flowEntries: nextEntries };
    onChange?.({ ...result, slips: result.slips.map((item) => item.index === slip.index ? nextSlip : item) });
    const nextRemaining = cents(remainingPayout - cents(stakeValue * multiplierValue * bonus));
    setAmount(amountToReach(nextRemaining, multiplierValue, bonus));
  };
  const removeEntry = (index: number): void => {
    const nextEntries = entries.filter((_, entryIndex) => entryIndex !== index);
    const nextMultiplier = nextEntries.at(-1)?.multiplier ?? defaultMultiplier;
    setMultiplier(String(nextMultiplier));
    setAmount(amountToReach(cents(slip.payout - nextEntries.reduce((sum, item) => sum + cents(item.amount * item.multiplier * bonus), 0)), nextMultiplier, bonus));
    onChange?.({ ...result, slips: result.slips.map((item) => item.index === slip.index ? { ...item, flowMultiplier: nextMultiplier, flowEntries: nextEntries } : item) });
  };
  return <div className="flow-section">
    <button type="button" className={`calculator-open flow-toggle ${open ? 'active' : ''}`} onClick={openFlow} title="Track partial stakes and multiplier changes until this slip reaches its payout">{!open ? 'Create new flow' : minimized ? 'Show flow' : 'Minimize flow'}</button>
    {open && minimized && <div className="flow-summary"><span>Payout {money(slip.payout - remainingPayout)}</span><span>Stake {money(entries.reduce((sum,e)=>sum+e.amount,0))}</span><span>Relative stake {entries.reduce((sum,e)=>sum+e.amount,0) ? ((slip.payout-remainingPayout)/entries.reduce((sum,e)=>sum+e.amount,0)).toFixed(3) : '—'}</span><button type="button" onClick={()=>{if(entries.length&&!window.confirm('Delete this non-empty flow? Recorded stakes will be removed.'))return;onChange?.({...result,slips:result.slips.map(item=>item.index===slip.index?{...item,flowEntries:[],flowMultiplier:undefined}:item)});setOpen(false);}}>Delete flow</button></div>}
    {open && !minimized && <section className="flow-panel" aria-label={`Payout flow for slip ${slip.index + 1}`}>
      <header><div><strong>Stake flow</strong><small>Target payout: {money(slip.payout)}{bonus > 1 ? ` · accumulator ×${bonus.toFixed(2)}` : ''}</small></div>
        <button type="button" className="flow-close" onClick={() => setMinimized(true)} aria-label="Minimize flow">−</button></header>
      <div className="flow-inputs">
        <label className="field"><span>Current multiplier (excluding bonus)</span><input type="number" min="1.001" step="0.001" value={multiplier} disabled={!editable} onChange={(event) => {
          const value = event.target.value; setMultiplier(value);
          const next = Number(value); if (Number.isFinite(next) && next > 1) {
            setAmount(amountToReach(remainingPayout, next, bonus));
            onChange?.({ ...result, slips: result.slips.map((item) => item.index === slip.index ? { ...item, flowMultiplier: next } : item) });
          }
        }} /></label>
        <label className="field"><span>Amount to stake now</span><input type="text" inputMode="decimal" value={amount} placeholder="e.g. (20+5)/2" disabled={!editable || remainingPayout <= 0} onChange={(event) => setAmount(event.target.value)} /></label>
      </div>
      <div className={`flow-remaining ${remainingPayout < 0 ? 'over-target' : ''}`}><span>Payout remaining</span><strong>{money(remainingPayout)}</strong><small>Stake needed at this multiplier: {money(requiredStake)}</small></div>
      {bonus > 1 && <p className="muted compact flow-bonus-note">Each amount entered is multiplied by the {bonus.toFixed(2)} accumulator bonus before calculating its payout contribution.</p>}
      <button type="button" className="primary flow-record" onClick={recordStake} disabled={!editable || !multiplierValid || !stakeValid || remainingPayout <= 0}>Record stake</button>
      {entries.length > 0 && <ol className="flow-entries">{entries.map((entry, index) => <li key={`${index}-${entry.multiplier}-${entry.amount}`}><span>{money(entry.amount)} at {formatMultiplier(entry.multiplier)}×{bonus > 1 ? ` · effective ${money(entry.amount * bonus)}` : ''}</span><strong>{money(cents(entry.amount * entry.multiplier * bonus))} payout</strong>{editable && <button type="button" title="Remove this recorded stake" onClick={() => removeEntry(index)}>Undo</button>}</li>)}</ol>}
    </section>}
  </div>;
}

function TeamPicker({ label, value, teams, sports, otherSport, onChange, onChooseTeam, onCreateTeam }: {
  label: string; value: string; teams: TeamInfo[]; sports: SportInfo[]; otherSport?: string; onChange: (value: string) => void;
  onChooseTeam: (team: TeamInfo) => void; onCreateTeam: (team: TeamInfo) => void;
}): JSX.Element {
  const [query, setQuery] = useState(value);
  const [open, setOpen] = useState(false);
  const [pendingName, setPendingName] = useState('');
  const sportPreferenceKey = `bet:last-team-sport:${localStorage.getItem('bet:active-account') ?? 'anonymous'}`;
  const [newSport, setNewSport] = useState(otherSport ?? localStorage.getItem(sportPreferenceKey) ?? 'Basketball');
  useEffect(() => setQuery(value), [value]);
  useEffect(() => {
    if (otherSport) { setNewSport(otherSport); return; }
    if (!sports.some((sport) => sport.name === newSport) && sports[0]) setNewSport(sports[0].name);
  }, [sports, newSport, otherSport, sportPreferenceKey]);
  const matches = useMemo(() => {
    const token = query.trim().toLocaleLowerCase();
    const distanceOne = (left: string, right: string): boolean => {
      if (Math.abs(left.length - right.length) > 1) return false;
      let i = 0; let j = 0; let edits = 0;
      while (i < left.length && j < right.length) {
        if (left[i] === right[j]) { i += 1; j += 1; continue; }
        if (++edits > 1) return false;
        if (left.length > right.length) i += 1;
        else if (right.length > left.length) j += 1;
        else { i += 1; j += 1; }
      }
      return edits + Number(i < left.length || j < right.length) <= 1;
    };
    const fuzzySubstring = (name: string): boolean => {
      const words = name.split(/\s+/);
      for (const word of words) {
        for (let start = 0; start < word.length; start += 1) {
          for (const length of [token.length - 1, token.length, token.length + 1]) {
            if (length > 0 && start + length <= word.length && distanceOne(word.slice(start, start + length), token)) return true;
          }
        }
      }
      return false;
    };
    return teams.filter((team) => !otherSport || team.sport.toLocaleLowerCase() === otherSport.toLocaleLowerCase())
      .map((team) => {
        const name = team.name.toLocaleLowerCase();
        const exactPrefix = name.startsWith(token);
        const exactSubset = name.includes(token);
        const fuzzy = token.length >= 4 ? fuzzySubstring(name) : distanceOne(name.slice(0, token.length + 1), token);
        return { team, score: !token ? 0 : exactPrefix ? 0 : exactSubset ? 1 : fuzzy ? 2 : 99 };
      }).filter((entry) => entry.score < 99).sort((a, b) => a.score - b.score || a.team.name.localeCompare(b.team.name))
      .slice(0, 7).map((entry) => entry.team);
  }, [query, teams, otherSport]);
  const choose = (team: TeamInfo): void => { setQuery(team.name); onChange(team.name); onChooseTeam(team); setOpen(false); };
  const submitName = (): void => {
    const name = query.trim();
    if (!name) return;
    const existing = teams.find((team) => team.name.toLocaleLowerCase() === name.toLocaleLowerCase());
    if (existing && (!otherSport || existing.sport.toLocaleLowerCase() === otherSport.toLocaleLowerCase())) { choose(existing); return; }
    setPendingName(name);
  };
  const enter = (event: KeyboardEvent<HTMLInputElement>): void => {
    if (event.key !== 'Enter' && event.key !== 'Tab') return;
    if (event.key === 'Enter') event.preventDefault();
    submitName();
  };
  return <div className="field team-picker">
    <span className="team-picker-label">{label}</span>
    <input type="text" value={query} autoComplete="off" role="combobox" aria-expanded={open && matches.length > 0}
      aria-autocomplete="list" placeholder="Search or enter a team" onFocus={() => setOpen(true)}
      onBlur={() => window.setTimeout(() => { setOpen(false); submitName(); }, 120)} onKeyDown={enter}
      onChange={(event) => { setQuery(event.target.value); onChange(event.target.value); setOpen(true); }} />
    {open && matches.length > 0 && <div className="team-options" role="listbox">
      {matches.map((team) => <button type="button" role="option" key={team.name} onMouseDown={(event) => event.preventDefault()} onClick={() => choose(team)}>{team.name}<small>{team.sport}</small></button>)}
    </div>}
    {pendingName && <div className="team-dialog-backdrop" role="presentation">
      <section className="team-dialog" role="dialog" aria-modal="true" aria-labelledby="team-dialog-title">
        <h3 id="team-dialog-title">Save new team?</h3><p className="muted">Add <strong>{pendingName}</strong> to this device’s team list.</p>
        <label className="field"><span>Sport</span><select value={newSport} disabled={Boolean(otherSport)} onChange={(event) => { setNewSport(event.target.value); localStorage.setItem(sportPreferenceKey, event.target.value); }}>
          {(otherSport ? sports.filter((sport) => sport.name.toLocaleLowerCase() === otherSport.toLocaleLowerCase()) : sports).map((sport) => <option key={sport.name}>{sport.name}</option>)}
          {otherSport && !sports.some((sport) => sport.name.toLocaleLowerCase() === otherSport.toLocaleLowerCase()) && <option>{otherSport}</option>}
        </select></label>
        <div className="team-dialog-actions"><button type="button" onClick={() => setPendingName('')}>Cancel</button>
          <button type="button" className="primary" onClick={() => {
            const team = { name: pendingName, sport: newSport };
            localStorage.setItem(sportPreferenceKey, newSport);
            onCreateTeam(team); choose(team); setPendingName('');
          }}>Save team</button></div>
      </section>
    </div>}
  </div>;
}

export function ResultView({ result, readOnly = false, onChange }: { result: SlipResult; readOnly?: boolean; onChange?: (result: SlipResult) => void }): JSX.Element {
  const [calculatorSlip, setCalculatorSlip] = useState<SlipResult['slips'][number] | null>(null);
  const [calculatorInput, setCalculatorInput] = useState('');
  const [calculatorMinimized, setCalculatorMinimized] = useState(false);
  const shareUrl = `${location.origin}${location.pathname}?view=${encodeURIComponent(result.viewKey)}`;
  const copy = async (value: string): Promise<void> => { await navigator.clipboard.writeText(value); };
  const profitPercent = result.profitPercent ?? (result.totalNonBonusStake > 0 ? result.profit / result.totalNonBonusStake * 100 : 0);
  const lossPercent = result.lossPercent ?? (result.totalStake > 0 ? (result.totalStake - result.payout) / result.totalStake * 100 : 0);
  const appearances = new Map<string, number>();
  for (const slip of result.slips) for (const match of new Set(slip.events.map((event) => event.match))) appearances.set(match, (appearances.get(match) ?? 0) + 1);
  const orderedSlips = [...result.slips].sort((a, b) => b.events.length - a.events.length || a.index - b.index)
    .map((slip, position) => ({ slip, position, events: [...slip.events].sort((a, b) => (appearances.get(b.match) ?? 0) - (appearances.get(a.match) ?? 0)) }));
  const calculatorKey = (slip: SlipResult['slips'][number]): string =>
    `bet:stake-calc:${localStorage.getItem('bet:active-account') ?? 'anonymous'}:${result.id}:${slip.index}`;
  const openCalculator = (slip: SlipResult['slips'][number]): void => {
    setCalculatorSlip(slip);
    setCalculatorInput(localStorage.getItem(calculatorKey(slip)) ?? '');
    setCalculatorMinimized(false);
  };
  const amounts = evaluateAmountList(calculatorInput);
  const amountsValid = amounts !== null && amounts.every((value) => value >= 0);
  const enteredTotal = amountsValid && amounts ? amounts.reduce((sum, value) => sum + value, 0) : 0;
  const remaining = calculatorSlip ? calculatorSlip.stake - enteredTotal : 0;
  const editable = !readOnly && !result.locked && Boolean(onChange);
  const settlementMatches = result.matches?.length
    ? result.matches.map((match) => ({
      name: `${match.home} vs ${match.away}`,
      outcomes: match.outcomeNames?.length ? match.outcomeNames : match.events.map((event) => event.name),
    }))
    : [...new Set(result.slips.flatMap((slip) => slip.events.map((event) => event.match)))].map((name) => ({
      name, outcomes: [...new Set(result.slips.flatMap((slip) => slip.events.filter((event) => event.match === name).map((event) => event.event)))],
    }));
  const outcomeChanged = (match: string, event: string): void => {
    const settledEvents = { ...(result.settledEvents ?? {}) };
    if (event) settledEvents[match] = event;
    else delete settledEvents[match];
    onChange?.({ ...result, settledEvents });
  };
  return <section className="slip-set" aria-label="Generated slip set">
    <div className="card slip-summary">
      <div className="summary-heading"><div><span className="eyebrow">Slip set summary</span><h2>{result.slips.length} slips</h2></div>
        <span className="summary-badge">{result.cached ? 'Saved result' : 'Created on this device'}</span></div>
      <div className="summary-grid">
        <div><span>Total payout</span><strong>{money(result.payout)}</strong></div>
        <div><span>Total stake</span><strong>{money(result.totalStake)}</strong></div>
        <div><span>Stake excluding bonus</span><strong>{money(result.totalNonBonusStake)}</strong></div>
        <div><span>Profit</span><strong>{money(result.profit)}</strong></div>
        <div><span>Profit / stake without bonus</span><strong>{profitPercent.toFixed(2)}%</strong></div>
        <div><span>Net loss / total stake incl. bonus</span><strong>{lossPercent.toFixed(2)}%</strong></div>
      </div>
      <label className="field viewing-key"><span>Read-only viewing key</span>
        <input readOnly value={result.viewKey} onClick={(event) => event.currentTarget.select()} />
      </label>
      <p className="muted compact">Share this key to let someone view this saved set of slips.</p>
      {!readOnly && <div className="share-actions"><button type="button" onClick={() => void copy(result.viewKey)}>Copy key</button>
        <button type="button" onClick={() => void copy(shareUrl)}>Copy view URL</button>
        {onChange && <button type="button" onClick={() => onChange({ ...result, locked: !result.locked })}>{result.locked ? 'Unlock set' : 'Lock read-only'}</button>}</div>}
    </div>
    {settlementMatches.length > 0 && <section className="card settlement-panel" aria-label="Record match outcomes">
      <div className="settlement-heading"><div><span className="eyebrow">Set results</span><h3>Which events occurred?</h3></div>
        <p className="muted compact">Choose one result per match. Slips with a mismatch lose; a slip wins when every event on it matches.</p></div>
      <div className="settlement-list">{settlementMatches.map(({ name, outcomes }) => <label className="field" key={name}><span>{name}</span>
        <select value={result.settledEvents?.[name] ?? ''} disabled={!editable} onChange={(event) => outcomeChanged(name, event.target.value)}>
          <option value="">Not decided</option>{outcomes.map((outcome) => <option key={outcome} value={outcome}>{formatOutcome(outcome)}</option>)}
        </select></label>)}</div>
      <div className="settlement-counts">{(['WON', 'LOST', 'PENDING'] as const).map((status) => <span className={`settlement-badge ${status.toLowerCase()}`} key={status}>{status}: {result.slips.filter((slip) => slipStatus(slip, result.settledEvents) === status).length}</span>)}</div>
    </section>}
    <div className="slip-list">{orderedSlips.map(({ slip, position, events }) => {
      const previous = orderedSlips[position - 1];
      const previousEvents = new Set(previous?.events.map((event) => `${event.match}\u001f${event.event}`) ?? []);
      return <article className="card slip-card" key={`${result.id}-${slip.index}`} onDoubleClick={(event)=>{const card=event.currentTarget as HTMLElement;void card.requestFullscreen?.();}} title="Double-click to open full-screen">
      <header className="slip-header"><label className="placed-check"><input type="checkbox" checked={slip.placed ?? false} disabled={readOnly || result.locked}
        onChange={(event) => onChange?.({ ...result, slips: result.slips.map((item) => item.index === slip.index ? { ...item, placed: event.target.checked } : item) })} /><span>Bet placed</span></label>
        <div className="slip-multiplier-block"><span className="eyebrow">Slip {position + 1}</span><strong className="slip-multiplier">{formatMultiplier(slip.multiplier)}×</strong>
          {slip.accumulatorBonus && slip.accumulatorBonus > 1 && <small className="multiplier-breakdown">{formatMultiplier(slip.multiplier / slip.accumulatorBonus)} × {slip.accumulatorBonus.toFixed(2)}</small>}</div>
        <span className={`settlement-badge ${slipStatus(slip, result.settledEvents).toLowerCase()}`}>{slipStatus(slip, result.settledEvents)}</span>
        <button type="button" className="calculator-open" onClick={() => openCalculator(slip)}>Calculate stake</button>
        <div className="slip-financials"><span>Stake <strong>{money(slip.stake)}</strong>
          {slip.accumulatorBonus && slip.accumulatorBonus > 1 && <small>{(slip.baseStake ?? slip.stake).toFixed(4)} × {slip.accumulatorBonus.toFixed(2)}</small>}</span>
          <span>Payout <strong>{money(slip.payout)}</strong>{slip.accumulatorBonus && slip.accumulatorBonus > 1 && <small>{money(slip.basePayout ?? slip.payout)} × {slip.accumulatorBonus.toFixed(2)}</small>}</span></div></header>
      <ol className="slip-events">{events.map((event, index) => <li key={`${event.match}-${event.event}-${index}`}>
        <span className={`event-match ${previous && !previousEvents.has(`${event.match}\u001f${event.event}`) ? 'event-changed' : ''}`}>{event.match}{event.bonusMatch && <small className="bonus-match-tag">Bonus match</small>}</span><span className={`event-outcome ${previous && !previousEvents.has(`${event.match}\u001f${event.event}`) ? 'event-changed' : ''}`}>{formatOutcome(event.event)}</span>
        <strong className="event-price">{formatMultiplier(event.multiplier)}×</strong>
      </li>)}</ol>
      <SlipFlowPanel result={result} slip={slip} editable={editable} onChange={onChange} />
    </article>; })}</div>
    {calculatorSlip && <aside className={`stake-calculator ${calculatorMinimized ? 'minimized' : ''}`} aria-label="Remaining stake calculator">
      {calculatorMinimized ? <button type="button" className="calculator-restore" onClick={() => setCalculatorMinimized(false)}>Stake calculator · Slip {calculatorSlip.index + 1}</button> : <>
        <header><div><span className="eyebrow">Stake calculator</span><strong>Slip {calculatorSlip.index + 1} · target {money(calculatorSlip.stake)}</strong></div>
          <div className="calculator-controls"><button type="button" onClick={() => setCalculatorMinimized(true)} aria-label="Minimize calculator">−</button><button type="button" onClick={() => setCalculatorSlip(null)} aria-label="Close calculator">×</button></div></header>
        <label className="field"><span>Amounts already bet (use formulas; separate amounts with spaces or semicolons)</span><input inputMode="decimal" value={calculatorInput} placeholder="e.g. (10+5.50) 2*3" onChange={(event) => {
          const value = event.target.value; setCalculatorInput(value); localStorage.setItem(calculatorKey(calculatorSlip), value);
        }} /></label>
        <div className="calculator-output"><span>{!amountsValid ? 'Check the entered amounts' : remaining >= 0 ? 'Left to bet' : 'Over target by'}</span>
          <output>{amountsValid ? money(Math.abs(remaining)) : '—'}</output></div>
      </>}
    </aside>}
  </section>;
}

function MatchEditor({ match, teams, sports, onChange, onCreateTeam, onSaveMatch, onRemove }: {
  match: MatchInput; teams: TeamInfo[]; sports: SportInfo[]; onChange: (match: MatchInput) => void; onCreateTeam: (team: TeamInfo) => void; onSaveMatch: (match: MatchInput) => void; onRemove: () => void;
}): JSX.Element {
  const names = outcomeNames(match);
  const multiplierText = initialMultiplierText(match);
  const setNames = (nextNames: string[]): void => onChange({ ...match, outcomeNames: nextNames, multiplierText, events: parseMultipliers(multiplierText, nextNames) });
  const setMultiplierText = (text: string): void => onChange({ ...match, outcomeNames: names, multiplierText: text, events: parseMultipliers(text, names) });
  const chooseTeam = (side: 'home' | 'away', team: TeamInfo): void => {
    const otherSide = side === 'home' ? 'away' : 'home';
    const otherTeamName = match[otherSide].trim();
    const otherTeamSport = (side === 'home' ? match.awaySport : match.homeSport) ?? (otherTeamName ? match.sport : undefined);
    if (otherTeamSport && otherTeamSport.toLocaleLowerCase() !== team.sport.toLocaleLowerCase()) return;
    const next = { ...match, [side]: team.name, [`${side}Sport`]: team.sport, sport: team.sport };
    const previousSport = match.sport ?? (side === 'home' ? match.homeSport : match.awaySport);
    if (!previousSport || previousSport.toLocaleLowerCase() !== team.sport.toLocaleLowerCase()) {
      const defaults = sports.find((sport) => sport.name === team.sport)?.events ?? DEFAULT_OUTCOMES;
      const currentOdds = new Map(parseMultipliers(multiplierText, names)
        .filter((event) => Number.isFinite(event.multiplier)).map((event) => [event.name, String(event.multiplier)]));
      next.outcomeNames = [...defaults];
      next.multiplierText = defaults.map((name) => currentOdds.get(name) ?? '').join(',');
      next.events = parseMultipliers(next.multiplierText, defaults);
    }
    onChange(next);
  };
  const quoted = match.events.filter((event) => Number.isFinite(event.multiplier) && event.multiplier > 1);
  const inverseSum = quoted.reduce((sum, event) => sum + 1 / event.multiplier, 0);
  const expectedProfit = inverseSum > 0 ? (1 / inverseSum - 1) * 100 : null;
  return <details className={`card match-card ${match.setAside ? 'set-aside-card' : 'regular-match-card'}`}>
    <summary className="match-summary"><h3>{match.home || 'Home team'} <span className="versus">vs</span> {match.away || 'Away team'}</h3>
      <label className="field check set-aside"><input type="checkbox" checked={match.setAside ?? false}
        onClick={(event) => event.stopPropagation()} onChange={(event) => onChange({ ...match, setAside: event.target.checked })} /><span>Set aside</span></label>
      <span className="collapsed-events">{names.map((name) => { const event = match.events.find((item) => item.name === name); return <small key={name}>{name}: {event && event.multiplier > 1 ? formatMultiplier(event.multiplier) : '—'}</small>; })}</span>
      <span className="match-toggle">Edit</span></summary>
    {names.length > 0 && <div className="match-odds-tags">{names.map((name) => { const event = match.events.find((item) => item.name === name); return <span key={name}>{name} · {event && event.multiplier > 1 ? formatMultiplier(event.multiplier) : '—'}</span>; })}</div>}
    <div className="match-input-line">
      <TeamPicker label="Home team" value={match.home} teams={teams} sports={sports} otherSport={match.away.trim() ? (match.awaySport ?? match.sport) : undefined} onChange={(home) => onChange({ ...match, home })}
        onChooseTeam={(team) => chooseTeam('home', team)} onCreateTeam={onCreateTeam} />
      <TeamPicker label="Away team" value={match.away} teams={teams} sports={sports} otherSport={match.home.trim() ? (match.homeSport ?? match.sport) : undefined} onChange={(away) => onChange({ ...match, away })}
        onChooseTeam={(team) => chooseTeam('away', team)} onCreateTeam={onCreateTeam} />
      <label className="field multiplier-field"><span>Multipliers by outcome position</span>
        <div className="odds-input-row"><textarea rows={1} value={multiplierText} onChange={(event) => setMultiplierText(event.target.value)} placeholder="2.10 3.20,3.40" />
          {expectedProfit !== null && <small className={expectedProfit >= 0 ? 'bad' : 'good'}>Loss {(-expectedProfit).toFixed(2)}%</small>}</div>
      </label>
    </div>
    <div className="outcome-section"><div className="outcome-heading"><h4>Outcomes in multiplier order</h4>
      <button type="button" className="secondary-action compact-action" onClick={() => setNames([...names, 'New outcome'])}>+ Add outcome</button></div>
      <div className="outcome-list">{names.map((name, index) => <div className="outcome-item" key={`${match.id}-outcome-${index}`}>
        <span className="outcome-position">{index + 1}</span>
        <input aria-label={`Outcome ${index + 1} name`} type="text" value={name} placeholder="e.g. Away win by 2 goals"
          onChange={(event) => setNames(names.map((item, i) => i === index ? event.target.value : item))} />
        <button type="button" className="remove-outcome" aria-label={`Remove outcome ${index + 1}`} onClick={() => {
          const nextNames = names.filter((_, i) => i !== index);
          const assigned = new Map(parseMultipliers(multiplierText, names).map((event) => [event.name, event.multiplier]));
          const nextText = nextNames.map((nextName) => String(assigned.get(nextName) ?? '')).join(',');
          onChange({ ...match, outcomeNames: nextNames, multiplierText: nextText, events: parseMultipliers(nextText, nextNames) });
        }}>×</button>
      </div>)}</div>
      <small className="muted compact">Spaces assign odds to consecutive outcomes. A comma starts a new group; empty groups skip one outcome. Up to 3 decimal places.</small>
    </div>
    <div className="match-template-actions"><button type="button" className="link" onClick={()=>onSaveMatch(match)}>Save match for 7 days</button><button type="button" className="link remove-match" onClick={onRemove}>Remove match</button></div>
  </details>;
}

export function SlipsView({ onOpenSaved: _onOpenSaved }: { onOpenSaved: (result: SlipResult) => void }): JSX.Element {
  type DraftPayload = { result?: SlipResult; request: SlipRequest; replacesId?: string };
  const [matches, setMatches] = useState<MatchInput[]>([]);
  const [teams, setTeams] = useState<TeamInfo[]>([]);
  const [sports, setSports] = useState<SportInfo[]>(DEFAULT_SPORTS);
  const [loaded, setLoaded] = useState(false);
  const [method, setMethod] = useState<Method>('Bonus');
  const [amount, setAmount] = useState('100');
  const [eventsPerSlip, setEventsPerSlip] = useState('1');
  const [minimum, setMinimum] = useState('1.01');
  const [summarize, setSummarize] = useState(false);
  const [status, setStatus] = useState('');
  const [isError, setIsError] = useState(false);
  const [result, setResult] = useState<SlipResult | null>(null);
  const [history, setHistory] = useState<LocalRecord<SavedSlip | DraftPayload>[]>([]);
  const [remoteHistory, setRemoteHistory] = useState<SlipResult[]>([]);
  const [activeDraft, setActiveDraft] = useState<string | null>(null);
  const [replacesId, setReplacesId] = useState<string | undefined>();
  const [creating, setCreating] = useState(false);
  const [syncStatus, setSyncStatus] = useState<SyncStatus>({ queued: 0, lastSyncAt: null, running: false });
  const [matchesOpen, setMatchesOpen] = useState(true);
  const say = (message: string, error = false): void => { setStatus(message); setIsError(error); };
  const refreshHistory = async (): Promise<void> => {
    const records = (await allRecords()).filter((r) => r.kind === 'slip-set' || r.kind === 'slip-draft' || r.kind === 'match-template') as LocalRecord<SavedSlip | DraftPayload>[];
    const now = Date.now();
    for (const record of records) {
      if (record.kind === 'slip-draft' && now - Date.parse(record.updatedAt) >= 30 * 86400000) await deleteRecord(record.id);
      if (record.kind === 'match-template' && now - Date.parse(record.createdAt) >= 7 * 86400000) await deleteRecord(record.id);
    }
    const remaining = records.filter((r) => !(r.kind === 'slip-draft' && now - Date.parse(r.updatedAt) >= 30 * 86400000) && !(r.kind === 'match-template' && now - Date.parse(r.createdAt) >= 7 * 86400000));
    setHistory(remaining.sort((a,b) => b.updatedAt.localeCompare(a.updatedAt)));
  };
  useEffect(() => {
    let active = true;
    void allRecords().then(async (records) => {
      if (!active) return;
      const teamRecord = records.find((r) => r.id === 'teams-catalog');
      const localTeams = teamRecord && Array.isArray(teamRecord.payload) ? teamRecord.payload as (TeamInfo|string)[] : [];
      let remoteTeams: TeamInfo[] = [], remoteSports: SportInfo[] = [];
      try { const [tr,sr] = await Promise.all([fetch('/api/catalog/teams'),fetch('/api/catalog/sports')]); if(tr.ok) remoteTeams=await tr.json() as TeamInfo[]; if(sr.ok) remoteSports=await sr.json() as SportInfo[]; } catch { /* local catalog remains usable offline */ }
      const normalized=localTeams.map((t)=>typeof t==='string'?{name:t,sport:'Other'}:t);
      setTeams([...new Map([...remoteTeams,...normalized].map(t=>[t.name.toLowerCase(),t])).values()]);
      const sportRecord=records.find(r=>r.id==='sports-catalog'); if(sportRecord&&Array.isArray(sportRecord.payload)) setSports(sportRecord.payload as SportInfo[]); else if(remoteSports.length) setSports(remoteSports);
      setLoaded(true);
    }).catch((e:unknown)=>say(e instanceof Error?e.message:String(e),true));
    void refreshHistory(); const unsubscribe=subscribeSync(setSyncStatus); const stop=startPeriodicSync();
    const update=(e:Event):void=>setSports((e as CustomEvent<SportInfo[]>).detail); window.addEventListener('sports-updated',update);
    return ()=>{active=false;unsubscribe();stop();window.removeEventListener('sports-updated',update);};
  }, []);
  useEffect(() => {
    if (!creating || !activeDraft || !loaded) return;
    const timer=window.setTimeout(()=>{
      const timestamp=new Date().toISOString();
      const request:SlipRequest={summarize,method,amount:Number(evaluateMathExpression(amount)??0),minimumMultiplier:Number(minimum),numberOfEventPerSlip:Number(eventsPerSlip),matches};
      void putRecord({id:activeDraft,kind:'slip-draft',createdAt:history.find(h=>h.id===activeDraft)?.createdAt??timestamp,updatedAt:timestamp,localOnly:true,payload:{request,...(result?{result}:{}),...(replacesId?{replacesId}:{})} satisfies DraftPayload}).then(refreshHistory);
    },400); return ()=>window.clearTimeout(timer);
  },[matches,method,amount,eventsPerSlip,minimum,summarize,result,creating,activeDraft,loaded]);
  const saveMatchTemplate=(match:MatchInput):void=>{const ts=new Date().toISOString();void putRecord({id:`match-template-${crypto.randomUUID()}`,kind:'match-template',createdAt:ts,updatedAt:ts,localOnly:true,payload:match}).then(()=>{say('Match saved on this device for 7 days.');return refreshHistory();});};
  const saveTeam=(team:TeamInfo):void=>{const next=[...new Map([...teams,team].map(t=>[t.name.toLowerCase(),t])).values()];setTeams(next);const t=new Date().toISOString();void putRecord({id:'teams-catalog',kind:'teams',createdAt:t,updatedAt:t,payload:next});};
  const newDraft=async ():Promise<void>=>{const id=`draft-${crypto.randomUUID()}`;const ts=new Date().toISOString();setActiveDraft(id);setReplacesId(undefined);setMatches([]);setAmount('100');setMethod('Bonus');setEventsPerSlip('1');setMinimum('1.01');setSummarize(false);setResult(null);setCreating(true);await putRecord({id,kind:'slip-draft',createdAt:ts,updatedAt:ts,localOnly:true,payload:{request:{matches:[],amount:100,method:'Bonus',minimumMultiplier:1.01,numberOfEventPerSlip:1,summarize:false}}});await refreshHistory();};
  const editDraft=(record:LocalRecord<SavedSlip|DraftPayload>):void=>{const data=record.payload as DraftPayload;const request=data.request;setActiveDraft(record.id);setReplacesId(data.replacesId);setMatches(request.matches??[]);setAmount(String(request.amount??100));setMethod(request.method??'Bonus');setEventsPerSlip(String(request.numberOfEventPerSlip??1));setMinimum(String(request.minimumMultiplier??1.01));setSummarize(Boolean(request.summarize));setResult(data.result??null);setCreating(true);};
  const create=async():Promise<void>=>{try{validateMatchInputs(matches);const parsed=evaluateMathExpression(amount);if(parsed===null||parsed<=0)throw new Error('Enter a valid positive amount formula.');const request:SlipRequest={summarize,method,amount:parsed,minimumMultiplier:Number(minimum),numberOfEventPerSlip:Number(eventsPerSlip),matches};const hash=await slipRequestHash(request);let generated:SlipResult|null=null;try{generated=(await findCachedSlipSet(hash))?.result??null;}catch{/* generate offline */}if(!generated){generated=generateSlipSet(request,hash);cacheSlipSet(hash,generated);}setResult(generated);say(`Generated ${generated.slips.length} slips. This set is a draft until you save it.`);}catch(e){say(e instanceof Error?e.message:String(e),true);}};
  const saveSet=async():Promise<void>=>{if(!result||!activeDraft)return;if(!window.confirm('Save this slip set to your account?'))return;const ts=new Date().toISOString();const id=`slip-${result.id}`;await putRecord({id,kind:'slip-set',createdAt:result.createdAt,updatedAt:ts,payload:{result,request:{summarize,method,amount:Number(evaluateMathExpression(amount)??0),minimumMultiplier:Number(minimum),numberOfEventPerSlip:Number(eventsPerSlip),matches},...(replacesId?{replacesId}:{})}});await deleteRecord(activeDraft);setCreating(false);setActiveDraft(null);setResult(null);say('Slip set saved.');await refreshHistory();if(navigator.onLine) void syncNow();};
  const saveChange=async(changed:SlipResult):Promise<void>=>{setResult(changed);if(!activeDraft)return;const rec=history.find(h=>h.id===activeDraft);const data=(rec?.payload??{}) as DraftPayload;const ts=new Date().toISOString();await putRecord({id:activeDraft,kind:'slip-draft',createdAt:rec?.createdAt??ts,updatedAt:ts,localOnly:true,payload:{...data,result:changed,replacesId}});};
  const openSaved=(record:LocalRecord<SavedSlip|DraftPayload>):void=>{if(record.kind==='slip-draft'){editDraft(record);return;}const saved=(record.payload as SavedSlip).result;const age=Date.now()-Date.parse(saved.createdAt);if(age<30*86400000&&window.confirm('Modify this saved set? It will become a draft until you save it again.')){const draftId=`draft-${crypto.randomUUID()}`;setReplacesId(saved.id);setActiveDraft(draftId);setResult(saved);const request=(record.payload as SavedSlip).request;setMatches(request.matches??saved.matches??[]);setAmount(String(request.amount??100));setMethod(request.method??'Bonus');setEventsPerSlip(String(request.numberOfEventPerSlip??1));setMinimum(String(request.minimumMultiplier??1.01));setSummarize(Boolean(request.summarize));setCreating(true);const ts=new Date().toISOString();void putRecord({id:draftId,kind:'slip-draft',createdAt:ts,updatedAt:ts,localOnly:true,payload:{result:saved,request,replacesId:saved.id}});}};
  const savedRecords=[...history.filter(r=>r.kind==='slip-set'),...remoteHistory.filter(r=>!history.some(h=>h.kind==='slip-set'&&(h.payload as SavedSlip).result.id===r.id)).map(result=>({id:`remote-${result.id}`,kind:'slip-set' as const,createdAt:result.createdAt,updatedAt:result.createdAt,payload:{result,request:{} as SlipRequest}}))];
  const drafts=history.filter(r=>r.kind==='slip-draft');
  const replacedSavedIds = new Set([...drafts.map(r => (r.payload as DraftPayload).replacesId), ...history.filter(r=>r.kind==='slip-set').map(r=>(r.payload as SavedSlip & {replacesId?:string}).replacesId)].filter((id): id is string => Boolean(id)));
  const promoteDraft = async (record: LocalRecord<SavedSlip|DraftPayload>): Promise<void> => {
    const data=record.payload as DraftPayload; if(!data.result) { editDraft(record); say('Generate the slips before saving this draft.'); return; }
    if(!window.confirm('Save this slip set to your account?')) return;
    const ts=new Date().toISOString(); const result=data.result;
    await putRecord({id:`slip-${result.id}`,kind:'slip-set',createdAt:result.createdAt,updatedAt:ts,payload:{result,request:data.request,...(data.replacesId?{replacesId:data.replacesId}:{})}});
    await deleteRecord(record.id); await refreshHistory(); say('Slip set saved.'); if(navigator.onLine) void syncNow();
  };
  useEffect(()=>{void fetch('/api/sets').then(async r=>{if(r.ok)setRemoteHistory(await r.json() as SlipResult[])}).catch(()=>undefined)},[]);
  return <div className="slips-view">
    {!creating ? <><div className="slips-title"><div><span className="eyebrow">Your slip sets</span><h2>Slips</h2><p className="muted">Drafts stay on this device. Saved sets sync to your account. Sets older than 30 days are archived.</p></div><div className="sync-mini">{syncStatus.queued} pending sync</div></div>
      <h3>Drafts</h3>{drafts.length?drafts.map(r=><details className="card set-list-card" key={r.id}><summary><strong>{(r.payload as DraftPayload).result?.slips.length??0} slips · Draft</strong><small>Updated {new Date(r.updatedAt).toLocaleString()}</small></summary><div className="set-card-actions"><button className="primary" onClick={()=>editDraft(r)}>Continue editing</button>{(r.payload as DraftPayload).result&&<button onClick={()=>void promoteDraft(r)}>Save set</button>}</div>{(r.payload as DraftPayload).result&&<ResultView result={(r.payload as DraftPayload).result!} readOnly />}</details>):<p className="muted">No drafts yet.</p>}
      <h3>Saved</h3>{savedRecords.filter(r=>Date.now()-Date.parse(r.createdAt)<30*86400000&&!replacedSavedIds.has((r.payload as SavedSlip).result.id)).map(r=>{const data=r.payload as SavedSlip;return <details className="card set-list-card" key={r.id}><summary><strong>{data.result.slips.length} slips · Saved</strong><small>{new Date(r.createdAt).toLocaleString()}</small></summary><div className="set-card-actions"><button onClick={()=>openSaved(r)}>Modify</button><button onClick={()=>void navigator.clipboard.writeText(`${location.origin}${location.pathname}?view=${encodeURIComponent(data.result.viewKey)}`)}>Share link</button></div><ResultView result={data.result} readOnly /></details>})}
      <h3>Archived</h3>{savedRecords.filter(r=>Date.now()-Date.parse(r.createdAt)>=30*86400000).map(r=>{const data=r.payload as SavedSlip;return <details className="card set-list-card" key={r.id}><summary><strong>{data.result.slips.length} slips · Archived</strong><small>{new Date(r.createdAt).toLocaleString()}</small></summary><ResultView result={data.result} readOnly /></details>})}
      <button type="button" className="slips-fab" title="Create a new slip set" aria-label="Create a new slip set" onClick={()=>void newDraft()}>＋</button>
    </> : <><div className="builder-heading"><button onClick={()=>{setCreating(false);setResult(null);}}>← Slips</button><div><h2>{replacesId?'Modify slip set':'Create slip set'}</h2><p className="muted">Unsaved work is retained as a draft on this device.</p></div></div>
      <div className="section-heading match-area-heading"><button type="button" className="section-toggle" aria-expanded={matchesOpen} onClick={()=>setMatchesOpen(o=>!o)}><span>{matchesOpen?'▾':'▸'} Matches</span></button><span className="count-badge">{matches.length}</span></div>
      {matchesOpen&&<><p className="muted compact">Enter multipliers even before choosing teams to preview the loss percentage.</p>{history.filter(h=>h.kind==='match-template').length>0&&<label className="field"><span>Reuse a match saved in the last 7 days</span><select value="" onChange={e=>{const item=history.find(h=>h.id===e.target.value);if(item)setMatches(cur=>[...cur,{...(item.payload as unknown as MatchInput),id:crypto.randomUUID()}]);}}><option value="">Choose saved match…</option>{history.filter(h=>h.kind==='match-template').map(h=><option key={h.id} value={h.id}>{(h.payload as unknown as MatchInput).home||'Home'} vs {(h.payload as unknown as MatchInput).away||'Away'} · {new Date(h.createdAt).toLocaleDateString()}</option>)}</select></label>}{matches.map((m,i)=><MatchEditor key={m.id} match={m} teams={teams} sports={sports} onCreateTeam={saveTeam} onSaveMatch={saveMatchTemplate} onChange={(v)=>setMatches(cur=>cur.map((x,j)=>j===i?v:x))} onRemove={()=>setMatches(cur=>cur.filter((_,j)=>j!==i))}/>)}<button className="secondary-action add-match" onClick={()=>setMatches(cur=>[...cur,{id:crypto.randomUUID(),home:'',away:'',events:[],outcomeNames:[...DEFAULT_OUTCOMES],multiplierText:',,'}])}>+ Add match</button></>}
      <section className="card generation-card"><h3>Slip settings</h3><div className="settings-grid"><label className="field"><span>Stake mode</span><select value={method} onChange={e=>setMethod(e.target.value as Method)}>{(['Bonus','Total','payout'] as const).map(v=><option key={v}>{v}</option>)}</select></label><label className="field"><span>Amount</span><input value={amount} onChange={e=>setAmount(e.target.value)} placeholder="100*(1+0.03)"/></label><label className="field"><span>Matches per slip</span><input type="number" value={eventsPerSlip} onChange={e=>setEventsPerSlip(e.target.value)}/></label><label className="field"><span>Minimum multiplier</span><input type="number" value={minimum} onChange={e=>setMinimum(e.target.value)}/></label></div><label className="field check"><input type="checkbox" checked={summarize} onChange={e=>setSummarize(e.target.checked)}/><span>Summarize slips</span></label><button className="primary" onClick={()=>void create()}>Generate slips</button>{result&&<button className="primary" onClick={()=>void saveSet()}>Save set</button>}</section>
      <div className={isError?'status bad':'status'} role="status">{status}</div>{result&&<ResultView result={result} onChange={c=>void saveChange(c).catch(e=>say(String(e),true))}/>}</>}
  </div>;
}
