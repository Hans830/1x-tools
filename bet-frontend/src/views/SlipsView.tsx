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
type SavedSlip = { result: SlipResult; request: SlipRequest; extraRequests?: SlipRequest[]; combinedFromCount?: number };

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
function eventKey(slip: SlipResult['slips'][number]): string {
  return [...slip.events].map(event => `${event.match}\u001f${event.event}`).sort().join('\u001e');
}
function withSetMetadata(result: SlipResult, requests: SlipRequest[], combinedFromCount = result.combinedFromCount): SlipResult {
  const bonusRequests = requests.filter((request) => request.method === 'Bonus' && request.amount > 0);
  return { ...result, bonusParameterCount: result.bonusParameterCount ?? bonusRequests.length, totalBonusAmount: result.totalBonusAmount ?? bonusRequests.reduce((sum, request) => sum + request.amount, 0), ...(combinedFromCount ? { combinedFromCount } : {}) };
}
function uniteResults(results: SlipResult[], request: SlipRequest): SlipResult {
  const groups = new Map<string, SlipResult['slips'][number]>();
  for (const result of results) for (const slip of result.slips) {
    const key = eventKey(slip); const current = groups.get(key);
    if (!current) groups.set(key, { ...slip, flowEntries: [], flowMultiplier: undefined, placed: false });
    else {
      const baseStake=current.baseStake??current.stake,basePayout=current.basePayout??current.payout; current.stake = cents(current.stake + slip.stake); current.payout = cents(current.payout + slip.payout);
      current.baseStake = cents(baseStake + (slip.baseStake ?? slip.stake));
      current.basePayout = cents(basePayout + (slip.basePayout ?? slip.payout));
      current.multiplier = current.stake > 0 ? current.payout / current.stake : 1;
    }
  }
  const slips = [...groups.values()].map((slip, index) => ({ ...slip, index }));
  const totalStake = cents(results.reduce((sum, item) => sum + item.totalStake, 0));
  const totalNonBonusStake = cents(results.reduce((sum, item) => sum + item.totalNonBonusStake, 0));
  const payout = cents(results.reduce((sum, item) => sum + item.payout, 0));
  const profit = cents(results.reduce((sum, item) => sum + item.profit, 0));
  const bonusParameterCount = results.reduce((sum, item) => sum + (item.bonusParameterCount ?? 0), 0);
  const totalBonusAmount = cents(results.reduce((sum, item) => sum + (item.totalBonusAmount ?? 0), 0));
  const combinedFromCount = results.reduce((sum, item) => sum + (item.combinedFromCount ?? 1), 0);
  return { id: crypto.randomUUID(), viewKey: crypto.randomUUID(), requestHash: results.map(r=>r.requestHash).join('.'), cached: false,
    createdAt: new Date().toISOString(), payout, totalStake, totalNonBonusStake, profit,
    profitability: totalStake ? profit / totalStake : 0, profitPercent: totalNonBonusStake ? profit / totalNonBonusStake * 100 : 0,
    lossPercent: totalStake ? (totalStake-payout)/totalStake*100 : 0, matches: request.matches, slips,
    bonusParameterCount,totalBonusAmount,combinedFromCount };
}
function encodeMatchToken(matches: MatchInput[]): string {
  const bytes = new TextEncoder().encode(JSON.stringify(matches)); let binary=''; bytes.forEach(byte=>binary+=String.fromCharCode(byte));
  return btoa(binary).replaceAll('+','-').replaceAll('/','_').replaceAll('=','');
}
function decodeMatchToken(token: string): MatchInput[] {
  const normalized=token.replaceAll('-','+').replaceAll('_','/'); const binary=atob(normalized+'='.repeat((4-normalized.length%4)%4));
  const bytes=Uint8Array.from(binary, char=>char.charCodeAt(0)); const parsed=JSON.parse(new TextDecoder().decode(bytes));
  if(!Array.isArray(parsed)||parsed.length>100||parsed.some(m=>!m||typeof m.home!=='string'||typeof m.away!=='string'||!Array.isArray(m.events))) throw new Error('This match share token is invalid.');
  return parsed.map(m=>({...m,id:crypto.randomUUID()} as MatchInput));
}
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
    {open && minimized ? <div className="flow-compact"><button type="button" className="calculator-open" onClick={openFlow}>Show flow</button><button type="button" className="calculator-open" disabled={!editable} onClick={()=>{if(entries.length&&!window.confirm('Delete this non-empty flow? Recorded stakes will be removed.'))return;onChange?.({...result,slips:result.slips.map(item=>item.index===slip.index?{...item,flowEntries:[],flowMultiplier:undefined}:item)});setOpen(false);setMinimized(false);}}>Delete flow</button><span className="flow-summary-text">Payout {money(slip.payout-remainingPayout)} · Stake {money(entries.reduce((sum,e)=>sum+e.amount,0))} · Relative {entries.reduce((sum,e)=>sum+e.amount,0)?((slip.payout-remainingPayout)/entries.reduce((sum,e)=>sum+e.amount,0)).toFixed(3):'—'}</span></div> : <button type="button" className={`calculator-open flow-toggle ${open ? 'active' : ''}`} onClick={openFlow} disabled={!editable && !open} title="Track partial stakes and multiplier changes until this slip reaches its payout">{!open ? 'Create new flow' : 'Minimize flow'}</button>}{!open&&<small className="muted compact">No flow means the default stake was placed.</small>}
    {open && !minimized && <section className="flow-panel" aria-label={`Payout flow for slip ${slip.index + 1}`}>
      <header><div><strong>Enter stake records</strong><small>Target payout: {money(slip.payout)}{bonus > 1 ? ` · accumulator ×${bonus.toFixed(2)}` : ''}</small></div>
        <button type="button" className="flow-close" onClick={() => setMinimized(true)} aria-label="Minimize flow">−</button></header>
      <div className="flow-inputs">
        <label className="field"><span>Current multiplier (excluding bonus)</span><input type="number" min="1.001" step="0.001" value={multiplier} disabled={!editable} onChange={(event) => {
          const value = event.target.value; setMultiplier(value);
          const next = Number(value); if (Number.isFinite(next) && next > 1) {
            setAmount(amountToReach(remainingPayout, next, bonus));
            onChange?.({ ...result, slips: result.slips.map((item) => item.index === slip.index ? { ...item, flowMultiplier: next } : item) });
          }
        }} /></label>
        <label className="field"><span>Amount to stake now</span><div className="formula-input-wrap"><input type="text" inputMode="decimal" value={amount} placeholder="e.g. (20+5)/2" disabled={!editable || remainingPayout <= 0} onChange={(event) => setAmount(event.target.value)} onKeyDown={event=>{if(event.key==='Enter'){event.preventDefault();recordStake();}}} />{stakeValue!==null&&<small className="calc-preview">= {money(stakeValue)}</small>}</div></label>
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
  const savePendingTeam = (): void => { if (!pendingName) return; const team = { name: pendingName, sport: newSport }; localStorage.setItem(sportPreferenceKey, newSport); onCreateTeam(team); choose(team); setPendingName(''); };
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
        <label className="field"><span>Sport</span><select value={newSport} disabled={Boolean(otherSport)} onChange={(event) => { setNewSport(event.target.value); localStorage.setItem(sportPreferenceKey, event.target.value); }} onKeyDown={(event)=>{if(event.key==='Enter'){event.preventDefault();savePendingTeam();}}}>
          {(otherSport ? sports.filter((sport) => sport.name.toLocaleLowerCase() === otherSport.toLocaleLowerCase()) : sports).map((sport) => <option key={sport.name}>{sport.name}</option>)}
          {otherSport && !sports.some((sport) => sport.name.toLocaleLowerCase() === otherSport.toLocaleLowerCase()) && <option>{otherSport}</option>}
        </select></label>
        <div className="team-dialog-actions"><button type="button" onClick={() => setPendingName('')}>Cancel</button>
          <button type="button" className="primary" onClick={savePendingTeam}>Save team</button></div>
      </section>
    </div>}
  </div>;
}

export function ResultView({ result, readOnly = false, onChange }: { result: SlipResult; readOnly?: boolean; onChange?: (result: SlipResult) => void }): JSX.Element {
  const [calculatorSlip, setCalculatorSlip] = useState<SlipResult['slips'][number] | null>(null);
  const [calculatorInput, setCalculatorInput] = useState('');
  const [calculatorMinimized, setCalculatorMinimized] = useState(false);
  const [fullscreenSlipKey,setFullscreenSlipKey]=useState<string|null>(null);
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
  useEffect(()=>{
    const handleFullscreenChange=():void=>{if(!document.fullscreenElement)setFullscreenSlipKey(null);};
    document.addEventListener('fullscreenchange',handleFullscreenChange);
    return()=>document.removeEventListener('fullscreenchange',handleFullscreenChange);
  },[]);
  const enterSlipFullscreen=(element:HTMLElement,key:string):void=>{
    setFullscreenSlipKey(key);
    if(element.requestFullscreen)void element.requestFullscreen().catch(()=>undefined);
  };
  const leaveSlipFullscreen=():void=>{setFullscreenSlipKey(null);if(document.fullscreenElement)void document.exitFullscreen().catch(()=>undefined);};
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
      <div className="summary-grid extra-summary">
        <div><span>Matches</span><strong>{new Set(result.slips.flatMap(s=>s.events.map(e=>e.match))).size}</strong></div>
        <div><span>Bonus slips</span><strong>{result.bonusParameterCount??0}</strong></div>
        {(result.totalBonusAmount??0)>0&&<div title="Bonus recovered = profit ÷ total bonus amount × 100"><span>Bonus recovered</span><strong>{(result.profit/(result.totalBonusAmount??1)*100).toFixed(2)}%</strong></div>}
        <div><span>Amount staked</span><strong>{money(result.totalStake)}</strong></div>
        {(result.combinedFromCount??1)>1&&<div><span>Combined from</span><strong>{result.combinedFromCount} sets</strong></div>}
      </div>
    </div>
    <div className="slip-list">{orderedSlips.map(({ slip, position, events }) => {
      const previous = orderedSlips[position - 1];
      const previousEvents = new Set(previous?.events.map((event) => `${event.match}\u001f${event.event}`) ?? []);
      const slipKey=`${result.id}-${slip.index}`;
      return <article className={`card slip-card ${slip.placed?'bet-placed':''} ${fullscreenSlipKey===slipKey?'fullscreen-slip':''}`} key={slipKey} onDoubleClick={(event)=>{event.stopPropagation();enterSlipFullscreen(event.currentTarget,slipKey);}} title="Double-click to open full-screen">
      {fullscreenSlipKey===slipKey&&<button type="button" className="fullscreen-exit" onClick={leaveSlipFullscreen} aria-label="Exit full screen">Exit full screen ✕</button>}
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
      <SlipFlowPanel result={result} slip={slip} editable={editable&&!slip.placed} onChange={onChange} />
    </article>; })}</div>
    {calculatorSlip && <aside className={`stake-calculator ${calculatorMinimized ? 'minimized' : ''}`} aria-label="Remaining stake calculator">
      {calculatorMinimized ? <button type="button" className="calculator-restore" onClick={() => setCalculatorMinimized(false)}>Stake calculator · Slip {calculatorSlip.index + 1}</button> : <>
        <header><div><span className="eyebrow">Stake calculator</span><strong>Slip {calculatorSlip.index + 1} · target {money(calculatorSlip.stake)}</strong></div>
          <div className="calculator-controls"><button type="button" onClick={() => setCalculatorMinimized(true)} aria-label="Minimize calculator">−</button><button type="button" onClick={() => setCalculatorSlip(null)} aria-label="Close calculator">×</button></div></header>
        <label className="field"><span>Amounts already bet (use formulas; separate amounts with spaces or semicolons)</span><div className="formula-input-wrap"><input inputMode="decimal" value={calculatorInput} placeholder="e.g. (10+5.50) 2*3" onKeyDown={event=>{if(event.key==='Enter'){event.preventDefault();localStorage.setItem(calculatorKey(calculatorSlip),calculatorInput);event.currentTarget.blur();}}} onChange={(event) => {
          const value = event.target.value; setCalculatorInput(value); localStorage.setItem(calculatorKey(calculatorSlip), value);
        }} />{amountsValid&&<small className="calc-preview">= {money(enteredTotal)}</small>}</div></label>
        <div className="calculator-output"><span>{!amountsValid ? 'Check the entered amounts' : remaining >= 0 ? 'Left to bet' : 'Over target by'}</span>
          <output>{amountsValid ? money(Math.abs(remaining)) : '—'}</output></div>
      </>}
    </aside>}
  </section>;
}

function MatchEditor({ match, teams, sports, onChange, onCreateTeam, onRemove }: {
  match: MatchInput; teams: TeamInfo[]; sports: SportInfo[]; onChange: (match: MatchInput) => void; onCreateTeam: (team: TeamInfo) => void; onRemove: () => void;
}): JSX.Element {
  const names = outcomeNames(match);
  const multiplierText = initialMultiplierText(match);
  const setNames = (nextNames: string[]): void => onChange({ ...match, outcomeNames: nextNames, multiplierText, events: parseMultipliers(multiplierText, nextNames) });
  const setMultiplierText = (text: string): void => onChange({ ...match, outcomeNames: names, multiplierText: text, events: parseMultipliers(text, names) });
  const chooseTeam = (side: 'home' | 'away', team: TeamInfo): void => {
    const otherSide = side === 'home' ? 'away' : 'home';
    const otherTeamName = match[otherSide].trim();
    if (otherTeamName && otherTeamName.toLocaleLowerCase() === team.name.trim().toLocaleLowerCase()) return;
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
    <summary className="match-summary"><label className="field check match-use-checkbox" onClick={e=>e.stopPropagation()}><input type="checkbox" checked={match.selectedForSlip!==false} onChange={e=>onChange({...match,selectedForSlip:e.target.checked})}/><span>Use</span></label><h3>{match.home || 'Home team'} <span className="versus">vs</span> {match.away || 'Away team'}</h3>
      <label className="field check set-aside"><input type="checkbox" checked={match.setAside ?? false}
        onClick={(event) => event.stopPropagation()} onChange={(event) => onChange({ ...match, setAside: event.target.checked })} /><span>Set aside</span></label>
      <span className="collapsed-events">{names.map((name) => { const event = match.events.find((item) => item.name === name); return <small key={name}>{name}: {event && event.multiplier > 1 ? formatMultiplier(event.multiplier) : '—'}</small>; })}{expectedProfit!==null&&<strong className={expectedProfit>=0?'good':'bad'}>{expectedProfit>=0?'+':''}{expectedProfit.toFixed(2)}%</strong>}</span>
      <button type="button" className="match-delete-icon" aria-label="Remove match" title="Remove match" onClick={(event)=>{event.preventDefault();event.stopPropagation();onRemove();}}>×</button></summary>
    {names.length > 0 && <div className="match-odds-tags">{names.map((name) => { const event = match.events.find((item) => item.name === name); return <span key={name}>{name} · {event && event.multiplier > 1 ? formatMultiplier(event.multiplier) : '—'}</span>; })}{expectedProfit!==null&&<strong className={expectedProfit>=0?'good':'bad'}>{expectedProfit>=0?'+':''}{expectedProfit.toFixed(2)}%</strong>}</div>}
    <div className="match-input-line">
      <TeamPicker label="Home team" value={match.home} teams={teams} sports={sports} otherSport={match.away.trim() ? (match.awaySport ?? match.sport) : undefined} onChange={(home) => onChange({ ...match, home })}
        onChooseTeam={(team) => chooseTeam('home', team)} onCreateTeam={onCreateTeam} />
      <TeamPicker label="Away team" value={match.away} teams={teams} sports={sports} otherSport={match.home.trim() ? (match.homeSport ?? match.sport) : undefined} onChange={(away) => onChange({ ...match, away })}
        onChooseTeam={(team) => chooseTeam('away', team)} onCreateTeam={onCreateTeam} />
      <label className="field multiplier-field"><span>Multipliers by outcome position</span>
        <div className="odds-input-row"><textarea rows={1} value={multiplierText} onChange={(event) => setMultiplierText(event.target.value)} placeholder="2.10 3.20,3.40" />
          {expectedProfit !== null && <small className={expectedProfit < 0 ? 'bad' : 'good'}>{expectedProfit >= 0 ? '+' : ''}{expectedProfit.toFixed(2)}%</small>}</div>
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
      <small className="muted compact">Separate multipliers with spaces (2.3 4.5 5.6) or commas (2.3, 4.5, , 5.6). Each number fills the next outcome; an empty comma group skips one. Up to 3 decimal places.</small>
    </div>
    
  </details>;
}

export function SlipsView({ onOpenSaved: _onOpenSaved }: { onOpenSaved: (result: SlipResult) => void }): JSX.Element {
  type DraftPayload = { result?: SlipResult; request: SlipRequest; extraRequests?: SlipRequest[]; replacesId?: string; combinedFromCount?: number };
  const [matches, setMatches] = useState<MatchInput[]>([]);
  const [teams, setTeams] = useState<TeamInfo[]>([]);
  const [sports, setSports] = useState<SportInfo[]>(DEFAULT_SPORTS);
  const [loaded, setLoaded] = useState(false);
  const [method, setMethod] = useState<Method>('Bonus');
  const [amount, setAmount] = useState('100');
  const [eventsPerSlip, setEventsPerSlip] = useState('1');
  const [minimum, setMinimum] = useState('1.01');
  const [summarize, setSummarize] = useState(false);
  const [extraSettings,setExtraSettings]=useState<{id:string;method:Method;amount:string;eventsPerSlip:string;minimum:string;summarize:boolean}[]>([]);
  const [matchShareOpen,setMatchShareOpen]=useState(false);
  const [matchTokenInput,setMatchTokenInput]=useState('');
  const [selectedSetIds,setSelectedSetIds]=useState<string[]>([]);
  const [status, setStatus] = useState('');
  const [isError, setIsError] = useState(false);
  const [result, setResult] = useState<SlipResult | null>(null);
  const [history, setHistory] = useState<LocalRecord<SavedSlip | DraftPayload>[]>([]);
  const [remoteHistory, setRemoteHistory] = useState<SlipResult[]>([]);
  const [activeDraft, setActiveDraft] = useState<string | null>(null);
  const [replacesId, setReplacesId] = useState<string | undefined>();
  const [creating, setCreating] = useState(false);
  const [globalOutcomes,setGlobalOutcomes]=useState<Record<string,string>>({});
  const [statusFilter,setStatusFilter]=useState('all');
  const [createdFrom,setCreatedFrom]=useState('');
  const [createdTo,setCreatedTo]=useState('');
  const [shareId,setShareId]=useState<string|null>(null);
  const [modifyTarget,setModifyTarget]=useState<LocalRecord<SavedSlip|DraftPayload>|null>(null);
  const [deleteTarget,setDeleteTarget]=useState<LocalRecord<SavedSlip|DraftPayload>|null>(null);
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
      const savedOutcomes=records.find(r=>r.id==='global-match-results');if(savedOutcomes&&savedOutcomes.payload&&typeof savedOutcomes.payload==='object')setGlobalOutcomes(savedOutcomes.payload as Record<string,string>);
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
  useEffect(()=>{
    if(!loaded)return; const token=new URLSearchParams(location.search).get('matches'); if(!token)return;
    try { const imported=decodeMatchToken(token);setMatches(current=>[...current,...imported]);if(!creating){const id=`draft-${crypto.randomUUID()}`,ts=new Date().toISOString();setActiveDraft(id);setCreating(true);void putRecord({id,kind:'slip-draft',createdAt:ts,updatedAt:ts,localOnly:true,payload:{request:{summarize:false,method:'Bonus',amount:100,minimumMultiplier:1.01,numberOfEventPerSlip:1,matches:imported}}}).then(refreshHistory);}say('Shared matches added to your current selection.'); }
    catch(e){say(e instanceof Error?e.message:String(e),true);}
    const url=new URL(location.href);url.searchParams.delete('matches');window.history.replaceState(null,'',url.pathname+url.search+url.hash);
  },[loaded]);
  useEffect(() => {
    if (!creating || !activeDraft || !loaded) return;
    const timer=window.setTimeout(()=>{
      const timestamp=new Date().toISOString();
      const request:SlipRequest={summarize,method,amount:Number(evaluateMathExpression(amount)??0),minimumMultiplier:Number(minimum),numberOfEventPerSlip:Number(eventsPerSlip),matches};
      void putRecord({id:activeDraft,kind:'slip-draft',createdAt:history.find(h=>h.id===activeDraft)?.createdAt??timestamp,updatedAt:timestamp,localOnly:true,payload:{request,extraRequests:extraSettings.map(x=>({summarize:x.summarize,method:x.method,amount:Number(evaluateMathExpression(x.amount)??0),minimumMultiplier:Number(x.minimum),numberOfEventPerSlip:Number(x.eventsPerSlip),matches})),...(result?{result}:{}),...(replacesId?{replacesId}:{})} satisfies DraftPayload}).then(refreshHistory);
    },400); return ()=>window.clearTimeout(timer);
  },[matches,method,amount,eventsPerSlip,minimum,summarize,extraSettings,result,creating,activeDraft,loaded]);
  useEffect(()=>{
    if(!creating||!loaded||matches.length===0)return;
    const timer=window.setTimeout(()=>{void allRecords().then(async records=>{for(const match of matches){if(!match.home.trim()&&!match.away.trim()&&!match.multiplierText?.replace(/[,\s]/g,''))continue;const id=`match-template-${match.id}`;const old=records.find(r=>r.id===id);const ts=new Date().toISOString();await putRecord({id,kind:'match-template',createdAt:old?.createdAt??ts,updatedAt:ts,localOnly:true,payload:match});}await refreshHistory();});},500);
    return ()=>window.clearTimeout(timer);
  },[matches,creating,loaded]);
  const saveTeam=(team:TeamInfo):void=>{const next=[...new Map([...teams,team].map(t=>[t.name.toLowerCase(),t])).values()];setTeams(next);const t=new Date().toISOString();void putRecord({id:'teams-catalog',kind:'teams',createdAt:t,updatedAt:t,payload:next});};
  const newDraft=async ():Promise<void>=>{const id=`draft-${crypto.randomUUID()}`;const ts=new Date().toISOString();setActiveDraft(id);setReplacesId(undefined);setMatches([]);setAmount('100');setMethod('Bonus');setEventsPerSlip('1');setMinimum('1.01');setSummarize(false);setExtraSettings([]);setResult(null);setCreating(true);await putRecord({id,kind:'slip-draft',createdAt:ts,updatedAt:ts,localOnly:true,payload:{request:{matches:[],amount:100,method:'Bonus',minimumMultiplier:1.01,numberOfEventPerSlip:1,summarize:false}}});await refreshHistory();};
  const editDraft=(record:LocalRecord<SavedSlip|DraftPayload>):void=>{const data=record.payload as DraftPayload;const request=data.request;setActiveDraft(record.id);setReplacesId(data.replacesId);setMatches(request.matches??[]);setAmount(String(request.amount??100));setMethod(request.method??'Bonus');setEventsPerSlip(String(request.numberOfEventPerSlip??1));setMinimum(String(request.minimumMultiplier??1.01));setSummarize(Boolean(request.summarize));setExtraSettings((data.extraRequests??[]).map((r,i)=>({id:String(i),method:r.method,amount:String(r.amount),eventsPerSlip:String(r.numberOfEventPerSlip),minimum:String(r.minimumMultiplier),summarize:r.summarize})));setResult(data.result??null);setCreating(true);};
  const create=async(forceNew=false):Promise<void>=>{try{
    const selected=matches.filter(m=>m.selectedForSlip!==false); if(!selected.length)throw new Error('Select at least one match for slip generation.');
    if(selected.some(m=>m.home.trim()&&m.away.trim()&&m.home.trim().toLocaleLowerCase()===m.away.trim().toLocaleLowerCase()))throw new Error('A team cannot play against itself.');
    validateMatchInputs(selected);
    const settings=[{method,amount,eventsPerSlip,minimum,summarize},...extraSettings];
    const requests:SlipRequest[]=settings.map(x=>{const parsed=evaluateMathExpression(x.amount);if(parsed===null||parsed<=0)throw new Error('Every parameter set needs a valid positive amount formula.');return {summarize:x.summarize,method:x.method,amount:parsed,minimumMultiplier:Number(x.minimum),numberOfEventPerSlip:Number(x.eventsPerSlip),matches:selected};});
    const generated:SlipResult[]=[];
    for(const request of requests){const hash=await slipRequestHash(request);let item:SlipResult|null=null;if(!forceNew)try{item=(await findCachedSlipSet(hash))?.result??null;}catch{/* generate offline */}if(!item){item=generateSlipSet(request,hash);cacheSlipSet(hash,item);}generated.push({...item,bonusParameterCount:request.method==='Bonus'&&request.amount>0?1:0,totalBonusAmount:request.method==='Bonus'&&request.amount>0?request.amount:0});}
    const firstRequest=requests[0]; if(!firstRequest)throw new Error('No slip parameter sets were provided.'); const merged=generated.length===1?generated[0]!:uniteResults(generated,{...firstRequest,matches:selected});
    setResult(merged);say(`Generated ${merged.slips.length} unique slips${generated.length>1?' from '+generated.length+' parameter sets':''}. This set is a draft until you save it.`);
  }catch(e){say(e instanceof Error?e.message:String(e),true);}};
  const generateNew=async():Promise<void>=>{
    if(activeDraft){const existing=history.find(h=>h.id===activeDraft);const previous:DraftPayload={request:{summarize,method,amount:Number(evaluateMathExpression(amount)??0),minimumMultiplier:Number(minimum),numberOfEventPerSlip:Number(eventsPerSlip),matches},extraRequests:extraSettings.map(x=>({summarize:x.summarize,method:x.method,amount:Number(evaluateMathExpression(x.amount)??0),minimumMultiplier:Number(x.minimum),numberOfEventPerSlip:Number(x.eventsPerSlip),matches})),...(result?{result}:{}),...(replacesId?{replacesId}:{})};const ts=new Date().toISOString();await putRecord({id:activeDraft,kind:'slip-draft',createdAt:existing?.createdAt??ts,updatedAt:ts,localOnly:true,payload:previous});}
    const id=`draft-${crypto.randomUUID()}`,ts=new Date().toISOString();setActiveDraft(id);setReplacesId(undefined);setResult(null);setCreating(true);await putRecord({id,kind:'slip-draft',createdAt:ts,updatedAt:ts,localOnly:true,payload:{request:{summarize,method,amount:Number(evaluateMathExpression(amount)??0),minimumMultiplier:Number(minimum),numberOfEventPerSlip:Number(eventsPerSlip),matches}}});await refreshHistory();await create(true);
  };
  const saveSet=async():Promise<void>=>{if(!result||!activeDraft)return;if(!window.confirm('Save this slip set to your account?'))return;const ts=new Date().toISOString();const id=`slip-${result.id}`;await putRecord({id,kind:'slip-set',createdAt:result.createdAt,updatedAt:ts,payload:{result,request:{summarize,method,amount:Number(evaluateMathExpression(amount)??0),minimumMultiplier:Number(minimum),numberOfEventPerSlip:Number(eventsPerSlip),matches},extraRequests:extraSettings.map(x=>({summarize:x.summarize,method:x.method,amount:Number(evaluateMathExpression(x.amount)??0),minimumMultiplier:Number(x.minimum),numberOfEventPerSlip:Number(x.eventsPerSlip),matches})),...(replacesId?{replacesId}:{})}});await deleteRecord(activeDraft);setCreating(false);setActiveDraft(null);setResult(null);say('Slip set saved.');await refreshHistory();if(navigator.onLine) void syncNow();};
  const saveChange=async(changed:SlipResult):Promise<void>=>{setResult(changed);if(!activeDraft)return;const rec=history.find(h=>h.id===activeDraft);const data=(rec?.payload??{}) as DraftPayload;const ts=new Date().toISOString();await putRecord({id:activeDraft,kind:'slip-draft',createdAt:rec?.createdAt??ts,updatedAt:ts,localOnly:true,payload:{...data,result:changed,replacesId}});};
  const openSaved=(record:LocalRecord<SavedSlip|DraftPayload>):void=>{if(record.kind==='slip-draft'){editDraft(record);return;}const saved=(record.payload as SavedSlip).result;const age=Date.now()-Date.parse(saved.createdAt);if(age<30*86400000){const draftId=`draft-${crypto.randomUUID()}`;setReplacesId(saved.id);setActiveDraft(draftId);setResult(saved);const request=(record.payload as SavedSlip).request;setMatches(request.matches??saved.matches??[]);setAmount(String(request.amount??100));setMethod(request.method??'Bonus');setEventsPerSlip(String(request.numberOfEventPerSlip??1));setMinimum(String(request.minimumMultiplier??1.01));setSummarize(Boolean(request.summarize));setExtraSettings(((record.payload as SavedSlip & {extraRequests?:SlipRequest[]}).extraRequests??[]).map((r,i)=>({id:String(i),method:r.method,amount:String(r.amount),eventsPerSlip:String(r.numberOfEventPerSlip),minimum:String(r.minimumMultiplier),summarize:r.summarize})));setCreating(true);const ts=new Date().toISOString();void putRecord({id:draftId,kind:'slip-draft',createdAt:ts,updatedAt:ts,localOnly:true,payload:{result:saved,request,replacesId:saved.id}});}};
  const savedRecords=[...history.filter(r=>r.kind==='slip-set'),...remoteHistory.filter(r=>!history.some(h=>h.kind==='slip-set'&&(h.payload as SavedSlip).result.id===r.id)).map(result=>({id:`remote-${result.id}`,kind:'slip-set' as const,createdAt:result.createdAt,updatedAt:result.createdAt,payload:{result,request:{} as SlipRequest}}))];
  const drafts=history.filter(r=>r.kind==='slip-draft');
  const promoteDraft = async (record: LocalRecord<SavedSlip|DraftPayload>): Promise<void> => {
    const data=record.payload as DraftPayload; if(!data.result) { editDraft(record); say('Generate the slips before saving this draft.'); return; }
    if(!window.confirm('Save this slip set to your account?')) return;
    const ts=new Date().toISOString(); const result=data.result;
    await putRecord({id:`slip-${result.id}`,kind:'slip-set',createdAt:result.createdAt,updatedAt:ts,payload:{result,request:data.request,extraRequests:data.extraRequests,...(data.replacesId?{replacesId:data.replacesId}:{})}});
    await deleteRecord(record.id); await refreshHistory(); say('Slip set saved.'); if(navigator.onLine) void syncNow();
  };
  const setRecords=[...drafts,...savedRecords];
  const filteredSets=setRecords.filter(record=>{
    const date=(record.kind==='slip-draft'?record.createdAt:(record.payload as SavedSlip).result.createdAt).slice(0,10);
    const archived=record.kind==='slip-set'&&Date.now()-Date.parse(record.createdAt)>=30*86400000;
    const status=record.kind==='slip-draft'?'draft':archived?'archived':'saved';
    return (statusFilter==='all'||statusFilter===status)&&(!createdFrom||date>=createdFrom)&&(!createdTo||date<=createdTo);
  }).sort((a,b)=>b.createdAt.localeCompare(a.createdAt));
  const resultRecords=setRecords.filter(r=>(r.kind==='slip-set'&&Date.now()-Date.parse(r.createdAt)<30*86400000)||Boolean((r.payload as DraftPayload).result)).map(record=>({record,result:record.kind==='slip-set'?(record.payload as SavedSlip).result:(record.payload as DraftPayload).result!}));
  const globalMatches=new Map<string,{outcomes:Set<string>; resultValue:string}>();
  for(const item of resultRecords){const r=item.result;for(const m of r.matches??[]){const name=`${m.home} vs ${m.away}`;const row=globalMatches.get(name)??{outcomes:new Set<string>(),resultValue:''};for(const event of m.outcomeNames?.length?m.outcomeNames:m.events.map(e=>e.name))row.outcomes.add(event);row.resultValue=row.resultValue||r.settledEvents?.[name]||'';globalMatches.set(name,row);}for(const slip of r.slips)for(const e of slip.events){const row=globalMatches.get(e.match)??{outcomes:new Set<string>(),resultValue:''};row.outcomes.add(e.event);row.resultValue=row.resultValue||r.settledEvents?.[e.match]||'';globalMatches.set(e.match,row);}}
  const sortedGlobalMatches=[...globalMatches.entries()].map(([name,value])=>[name,{...value,resultValue:globalOutcomes[name]??value.resultValue}] as const).sort((a,b)=>Number(Boolean(a[1].resultValue))-Number(Boolean(b[1].resultValue))||a[0].localeCompare(b[0]));
  const updateGlobalOutcome=async(name:string,event:string):Promise<void>=>{const next={...globalOutcomes};if(event)next[name]=event;else delete next[name];setGlobalOutcomes(next);const ts=new Date().toISOString();await putRecord({id:'global-match-results',kind:'match-results',createdAt:history.find(h=>h.id==='global-match-results')?.createdAt??ts,updatedAt:ts,payload:next});if(navigator.onLine)void syncNow();};
  const deleteSet=async(record:LocalRecord<SavedSlip|DraftPayload>):Promise<void>=>{const isDraft=record.kind==='slip-draft';const id=isDraft?record.id:(record.payload as SavedSlip).result.id;const localId=isDraft?record.id:`slip-${id}`;const local=history.find(h=>h.id===localId);if(!isDraft&&(record.id.startsWith('remote-')||local?.syncedAt)){const response=await fetch(`/api/sets/${encodeURIComponent(id)}`,{method:'DELETE',credentials:'same-origin'});if(!response.ok&&response.status!==404)throw new Error((await response.text())||`Could not delete slip set (${response.status}).`);}await deleteRecord(localId);await refreshHistory();setRemoteHistory(values=>values.filter(r=>r.id!==id));setDeleteTarget(null);say('Slip set deleted.');};
  const combineSelectedSets=async():Promise<void>=>{const selected=setRecords.filter(r=>selectedSetIds.includes(r.id));if(selected.length<2){say('Select at least two generated sets to combine.',true);return;}const results=selected.map(record=>{const data=record.payload as SavedSlip&{extraRequests?:SlipRequest[]}|DraftPayload;const result=record.kind==='slip-set'?(data as SavedSlip).result:(data as DraftPayload).result;if(!result)return null;return withSetMetadata(result,[data.request,...(data.extraRequests??[])]);}).filter((r):r is SlipResult=>r!==null);if(results.length<2){say('Each selected set must have generated slips.',true);return;}const firstSelected=selected[0]!;const base=(firstSelected.payload as DraftPayload|SavedSlip).request;const request={...base,matches:results.flatMap(r=>r.matches??[])} as SlipRequest;const merged=uniteResults(results,request);const id=`draft-${crypto.randomUUID()}`,ts=new Date().toISOString();await putRecord({id,kind:'slip-draft',createdAt:ts,updatedAt:ts,localOnly:true,payload:{request,result:merged}});setSelectedSetIds([]);await refreshHistory();say('Combined set created as a new draft; the source sets were kept.');};
  useEffect(()=>{void fetch('/api/sets').then(async r=>{if(r.ok)setRemoteHistory(await r.json() as SlipResult[])}).catch(()=>undefined)},[]);
  const copyShare=async(value:string):Promise<void>=>{try{await navigator.clipboard.writeText(value);say('Copied to clipboard.');setShareId(null);}catch{say('Clipboard access failed. Select and copy the share value manually.',true);}};
  const copyPlacedAmounts=async(slipResult:SlipResult):Promise<void>=>{const amounts=slipResult.slips.filter(slip=>slip.placed).flatMap(slip=>slip.flowEntries?.length?slip.flowEntries.map(entry=>entry.amount):[slip.stake]);if(!amounts.length){say('Mark at least one slip as Bet placed first.',true);return;}try{await navigator.clipboard.writeText(amounts.map(value=>String(Number(value.toFixed(2)))).join(', '));say(`Copied ${amounts.length} placed stake amount${amounts.length===1?'':'s'} in slip order.`);}catch{say('Clipboard access failed. Allow clipboard access and try again.',true);}};
  return <div className="slips-view">
    {!creating ? <><div className="slips-title"><div><span className="eyebrow">Your bet slip sets</span><h2>Slips</h2><p className="muted">Sets use status tags; filter them by status or creation date.</p></div><div className="sync-mini">{syncStatus.queued} pending sync</div></div>
      <div className="slip-set-filters"><label className="field"><span>Status</span><select value={statusFilter} onChange={e=>setStatusFilter(e.target.value)}><option value="all">All</option><option value="draft">Drafts</option><option value="saved">Saved</option><option value="archived">Archived</option></select></label><label className="field"><span>Created from</span><input type="date" value={createdFrom} onChange={e=>setCreatedFrom(e.target.value)}/></label><label className="field"><span>Created to</span><input type="date" value={createdTo} onChange={e=>setCreatedTo(e.target.value)}/></label></div>
      <details className="card settlement-panel global-results"><summary><strong>Set results · all open matches first</strong><small>{sortedGlobalMatches.filter(([,v])=>!v.resultValue).length} undecided</small></summary><p className="muted compact">Choose outcomes once here; they update every slip set containing that match.</p><div className="settlement-list">{sortedGlobalMatches.map(([name,data])=><label className={`field ${data.resultValue?'result-decided':''}`} key={name}><span>{name}{!data.resultValue&&<small>Open</small>}</span><select value={data.resultValue} onChange={e=>void updateGlobalOutcome(name,e.target.value)}><option value="">Not decided</option>{[...data.outcomes].map(outcome=><option key={outcome}>{formatOutcome(outcome)}</option>)}</select></label>)}</div></details>
      {filteredSets.length>1&&<div className="set-combine-toolbar"><button type="button" onClick={()=>setSelectedSetIds(filteredSets.map(r=>r.id))}>Select all sets</button><button type="button" onClick={()=>setSelectedSetIds([])}>Clear all</button><button type="button" className="primary" disabled={selectedSetIds.length<2} onClick={()=>void combineSelectedSets()}>Combine selected into a new draft ({selectedSetIds.length})</button></div>}
      {filteredSets.length?filteredSets.map(record=>{const isDraft=record.kind==='slip-draft';const data=isDraft?record.payload as DraftPayload:record.payload as SavedSlip;const slipResult=isDraft?data.result:(data as SavedSlip).result;const archived=!isDraft&&Date.now()-Date.parse(record.createdAt)>=30*86400000;const label=isDraft?'Draft':archived?'Archived':'Saved';return <details className="card set-list-card" key={record.id} onDoubleClick={e=>{if(e.detail===2)void (e.currentTarget as HTMLElement).requestFullscreen?.();}}><summary><label className="set-select-check" onClick={e=>e.stopPropagation()}><input type="checkbox" checked={selectedSetIds.includes(record.id)} onChange={e=>setSelectedSetIds(cur=>e.target.checked?[...cur,record.id]:cur.filter(id=>id!==record.id))}/><span>Combine</span></label><strong>{slipResult?.slips.length??0} slips · {slipResult?.matches?.length??0} matches</strong><span className={`status-tag ${label.toLowerCase()}`}>{label}</span>{(slipResult?.combinedFromCount??data.combinedFromCount??1)>1&&<span className="status-tag combined-tag">Combined · {slipResult?.combinedFromCount??data.combinedFromCount} sets</span>}<small>Created {new Date(record.createdAt).toLocaleString()}</small>{slipResult&&<small>Payout {money(slipResult.payout)} · Stake {money(slipResult.totalStake)}</small>}</summary>
        <div className="set-card-actions">{slipResult&&<button type="button" className="secondary-action" disabled={!slipResult.slips.some(s=>s.placed)} title="Copy one amount per placed bet, including each flow entry" onClick={()=>void copyPlacedAmounts(slipResult)}>Copy amounts placed in bets</button>}{isDraft?<><button className="icon-action" title="Modify draft" aria-label="Modify draft" onClick={()=>editDraft(record)}>✎</button>{slipResult&&<button className="icon-action" title="Save set" aria-label="Save set" onClick={()=>void promoteDraft(record)}>✓</button>}<button className="icon-action danger-action" title="Delete draft" aria-label="Delete draft" onClick={()=>setDeleteTarget(record)}>⌫</button></>:!archived&&<button className="icon-action" title="Modify set" aria-label="Modify set" onClick={()=>setModifyTarget(record)}>✎</button>}
          {!isDraft&&<><button className="icon-action danger-action" title="Delete set" aria-label="Delete set" onClick={()=>setDeleteTarget(record)}>⌫</button><div className="share-menu-wrap"><button className="icon-action" title="Share" aria-label="Share" onClick={()=>setShareId(shareId===record.id?null:record.id)}>↗</button>{shareId===record.id&&<div className="share-menu"><button onClick={()=>void copyShare(slipResult?.viewKey??'')}>Copy token</button><button onClick={()=>void copyShare(`${location.origin}${location.pathname}?view=${encodeURIComponent(slipResult?.viewKey??'')}`)}>Copy link</button></div>}</div></>}</div>
        {slipResult&&<ResultView result={{...withSetMetadata(slipResult,[data.request,...(data.extraRequests??[])],slipResult.combinedFromCount??data.combinedFromCount),settledEvents:{...(slipResult.settledEvents??{}),...globalOutcomes}}} readOnly />}</details>}) : <p className="muted">No slip sets match these filters.</p>}
      <button type="button" className="slips-fab" title="Create a new slip set" aria-label="Create a new slip set" onClick={()=>void newDraft()}>＋</button>
      {deleteTarget&&<div className="modal-backdrop" role="presentation" onMouseDown={e=>{if(e.target===e.currentTarget)setDeleteTarget(null);}}><section className="account-modal" role="dialog" aria-modal="true"><h2>Delete slip set?</h2><p>This permanently removes the set from this account and deletes its synced copy.</p><div className="set-card-actions"><button onClick={()=>setDeleteTarget(null)}>Cancel</button><button className="danger-action" onClick={()=>void deleteSet(deleteTarget).catch(e=>say(e instanceof Error?e.message:String(e),true))}>Delete set</button></div></section></div>}
      {modifyTarget&&<div className="modal-backdrop" role="presentation" onMouseDown={e=>{if(e.target===e.currentTarget)setModifyTarget(null);}}><section className="account-modal" role="dialog" aria-modal="true"><h2>Modify saved set?</h2><p>This opens the set in the builder. It will remain a draft until you save your changes.</p><div className="set-card-actions"><button onClick={()=>setModifyTarget(null)}>Cancel</button><button className="primary" onClick={()=>{openSaved(modifyTarget);setModifyTarget(null);}}>Modify set</button></div></section></div>}
    </> : <><div className="builder-heading"><button onClick={()=>{setCreating(false);setResult(null);}}>← Slips</button><div><h2>{replacesId?'Modify slip set':'Create slip set'}</h2><p className="muted">Unsaved work is retained as a draft on this device.</p></div></div>
      <div className="section-heading match-area-heading"><button type="button" className="section-toggle" aria-expanded={matchesOpen} onClick={()=>setMatchesOpen(o=>!o)}><span>{matchesOpen?'▾':'▸'} Matches</span></button><span className="count-badge">{matches.length}</span></div>
      {matchesOpen&&<><div className="match-selection-tools"><button type="button" onClick={()=>setMatches(current=>current.map(m=>({...m,selectedForSlip:true})))}>Select all</button><button type="button" onClick={()=>setMatches(current=>current.map(m=>({...m,selectedForSlip:false})))}>Clear all</button><div className="share-menu-wrap"><button type="button" onClick={()=>setMatchShareOpen(v=>!v)}>Share matches</button>{matchShareOpen&&<div className="share-menu"><button onClick={()=>void copyShare(encodeMatchToken(matches))}>Copy token</button><button onClick={()=>void copyShare(`${location.origin}${location.pathname}?matches=${encodeURIComponent(encodeMatchToken(matches))}#slips`)}>Copy link</button></div>}</div><input value={matchTokenInput} onChange={e=>setMatchTokenInput(e.target.value)} placeholder="Paste match token"/><button type="button" onClick={()=>{try{setMatches(cur=>[...cur,...decodeMatchToken(matchTokenInput.trim())]);setMatchTokenInput('');say('Shared matches added.');}catch(e){say(e instanceof Error?e.message:String(e),true);}}}>Add shared matches</button></div><p className="muted compact">Enter multipliers even before choosing teams to preview the payout or loss amount.</p>{matches.map((m,i)=><MatchEditor key={m.id} match={m} teams={teams} sports={sports} onCreateTeam={saveTeam} onChange={(v)=>setMatches(cur=>cur.map((x,j)=>j===i?v:x))} onRemove={()=>setMatches(cur=>cur.filter((_,j)=>j!==i))}/>) }<div className="match-add-tools"><select value="" aria-label="Load saved match" onChange={e=>{const item=history.find(h=>h.id===e.target.value);if(item)setMatches(cur=>[...cur,{...(item.payload as unknown as MatchInput),id:crypto.randomUUID()}]);}}><option value="">Load match…</option>{history.filter(h=>h.kind==='match-template').map(h=><option key={h.id} value={h.id}>{(h.payload as unknown as MatchInput).home||'Home'} vs {(h.payload as unknown as MatchInput).away||'Away'}</option>)}</select><button className="secondary-action add-match" onClick={()=>setMatches(cur=>[...cur,{id:crypto.randomUUID(),home:'',away:'',events:[],outcomeNames:[...DEFAULT_OUTCOMES],multiplierText:',,',selectedForSlip:true}])}>＋ Add match</button></div></>}
      <section className="card generation-card"><h3>Slip settings</h3>
        <div className="parameter-cards-grid">
          <div className="parameter-card">
            <h4>Parameter set 1</h4>
            <div className="parameter-fields">
              <label className="field"><span>Stake mode</span><select value={method} onChange={e=>setMethod(e.target.value as Method)}>{(['Bonus','Total','payout'] as const).map(v=><option key={v}>{v}</option>)}</select></label>
              <label className="field"><span>Amount</span><div className="formula-input-wrap"><input value={amount} onChange={e=>setAmount(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'){e.preventDefault();e.currentTarget.blur();}}} placeholder="100*(1+0.03)"/>{evaluateMathExpression(amount)!==null&&<small className="calc-preview">= {money(evaluateMathExpression(amount)!)}</small>}</div></label>
              <label className="field"><span>Matches per slip</span><input type="number" value={eventsPerSlip} onChange={e=>setEventsPerSlip(e.target.value)}/></label>
              <label className="field"><span>Minimum multiplier</span><input type="number" value={minimum} onChange={e=>setMinimum(e.target.value)}/></label>
              <label className="field check parameter-summarize"><input type="checkbox" checked={summarize} onChange={e=>setSummarize(e.target.checked)}/><span>Summarize slips</span></label>
            </div>
          </div>
          {extraSettings.map((x,i)=><div className="parameter-card" key={x.id}>
            <button type="button" className="parameter-remove" aria-label={`Remove parameter set ${i+2}`} title="Remove parameter set" onClick={()=>setExtraSettings(cur=>cur.filter((_,j)=>j!==i))}>×</button>
            <h4>Parameter set {i+2}</h4>
            <div className="parameter-fields">
              <label className="field"><span>Stake mode</span><select value={x.method} onChange={e=>setExtraSettings(cur=>cur.map((v,j)=>j===i?{...v,method:e.target.value as Method}:v))}>{(['Bonus','Total','payout'] as const).map(v=><option key={v}>{v}</option>)}</select></label>
              <label className="field"><span>Amount</span><div className="formula-input-wrap"><input value={x.amount} onChange={e=>setExtraSettings(cur=>cur.map((v,j)=>j===i?{...v,amount:e.target.value}:v))} onKeyDown={e=>{if(e.key==='Enter'){e.preventDefault();e.currentTarget.blur();}}}/>{evaluateMathExpression(x.amount)!==null&&<small className="calc-preview">= {money(evaluateMathExpression(x.amount)!)}</small>}</div></label>
              <label className="field"><span>Matches per slip</span><input type="number" value={x.eventsPerSlip} onChange={e=>setExtraSettings(cur=>cur.map((v,j)=>j===i?{...v,eventsPerSlip:e.target.value}:v))}/></label>
              <label className="field"><span>Minimum multiplier</span><input type="number" value={x.minimum} onChange={e=>setExtraSettings(cur=>cur.map((v,j)=>j===i?{...v,minimum:e.target.value}:v))}/></label>
              <label className="field check parameter-summarize"><input type="checkbox" checked={x.summarize} onChange={e=>setExtraSettings(cur=>cur.map((v,j)=>j===i?{...v,summarize:e.target.checked}:v))}/><span>Summarize slips</span></label>
            </div>
          </div>)}
        </div>
        <button type="button" onClick={()=>setExtraSettings(cur=>[...cur,{id:crypto.randomUUID(),method,amount,eventsPerSlip,minimum,summarize}])}>＋ Add parameter set</button>
        <div className="generation-actions"><button className="primary" onClick={()=>void create(true)}>{result?'Regenerate slips':'Generate slips'}</button>{result&&<><button type="button" onClick={()=>void generateNew()}>Generate new slips</button><button className="primary" onClick={()=>void saveSet()}>Save set</button></>}</div>
      </section>
      <div className={isError?'status bad':'status'} role="status">{status}</div>{result&&<ResultView result={result} onChange={c=>void saveChange(c).catch(e=>say(String(e),true))}/>}</>}
  </div>;
}
