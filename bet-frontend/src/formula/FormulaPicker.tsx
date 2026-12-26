import { useEffect, useState, type JSX } from 'react';
import { FormulaStore, type SavedFormula } from './FormulaStore';
import {loadLibrary,exchange,editable,cache,type Library} from './cloud';
import { FormulaHelp } from './FormulaHelp';
import { compileRanking, type RankingFormula, type ScoreInput } from './FormulaEvaluator';

interface Props {
  value?: RankingFormula;
  onChange: (formula?: RankingFormula) => void;
  sample?: ScoreInput | null;
}

const initial: RankingFormula = { version: 1, direction: 'max', expression: 'return set.profit' };
const same = (a: RankingFormula | undefined, b: RankingFormula | undefined): boolean =>
  a?.version === b?.version && a?.direction === b?.direction && a?.expression === b?.expression;
function snapshot(value: RankingFormula): RankingFormula {
  return { version: 1, direction: value.direction, expression: value.expression, name: value.name };
}
function message(error: unknown): string { return error instanceof Error ? error.message : String(error); }

/** One ranking choice for all parameter sets in the current draft. */
export function FormulaPicker({ value, onChange, sample }: Props): JSX.Element {
  const [formulas, setFormulas] = useState<SavedFormula[]>([]);
  const [editing, setEditing] = useState(false);
  const [showGuide, setShowGuide] = useState(false);
  const [editId, setEditId] = useState<string>();
  const [name, setName] = useState('');
  const [draft, setDraft] = useState<RankingFormula>(initial);
  const [status, setStatus] = useState('');
  const selected = value ? formulas.find(item => same(item, value)) : undefined;
  const [library,setLibrary]=useState<Library>();
  const [busy,setBusy]=useState(false);
  function accept(data:Library){
    cache(data);
    setLibrary(data);
    setFormulas(data.items);
  }
  async function refresh(){
    setBusy(true);
    try {accept(await loadLibrary());setStatus('');}
    catch(error){
      try {setFormulas(new FormulaStore().list());}catch { /* preserve unreadable originals */ }
      setLibrary(undefined);
      setStatus(message(error)+' Showing cached formulas.');
    } finally {setBusy(false);}
  }
  useEffect(()=>{void refresh();},[]);
  function open(item?: SavedFormula): void {
    setEditId(item?.id);
    setName(item?.name ?? '');
    setDraft(snapshot(item ?? value ?? initial));
    setStatus('');
    setEditing(true);
  }
  async function save() {
    if(!library||busy)return;
    try {
      setBusy(true);
      const store = editable(library);
      const saved = store.save(name, draft, editId);
      accept(await exchange(library.owner,{...library,items:store.list()}));
      onChange(snapshot(saved));
      setEditing(false);
      setStatus('Ranking formula saved to your account.');
    } catch (error) { setStatus(message(error)); } finally {setBusy(false);}
  }
  async function remove() {
    if(!library||busy)return;
    if (!selected || !window.confirm(`Delete "${selected.name}"?`)) return;
    try {
      setBusy(true);
      const store = editable(library);
      store.delete(selected.id);
      accept(await exchange(library.owner,{...library,items:store.list()}));
      onChange(undefined);
      setEditing(false);
      setStatus('Formula deleted. Previously saved requests retain their formula.');
    } catch (error) { setStatus(message(error)); } finally {setBusy(false);}
  }
  function validate(test: boolean): void {
    try {
      const evaluator = compileRanking(draft);
      if (!test || !sample) { setStatus('Formula is valid.'); return; }
      const {score: result, colors} = evaluator.evaluate(sample);
      if (evaluator.hasHighlights) {
        const positions = [...colors.keys()].sort((a,b) => a-b).map(i => i+1);
        const score = evaluator.visualOnly ? '' : `Score: ${result ?? 'N/A'}. `;
        setStatus(score + `Highlighted slips (${positions.length}): ${positions.slice(0,30).join(', ') || 'none'}${positions.length > 30 ? '…' : ''}`);
        return;
      }
      setStatus(result === null ? 'No score for the current result.' : `Score on current result: ${result}`);
    } catch (error) { setStatus(message(error)); }
  }
  const tabs = <nav aria-label="Formula sections" className="set-card-actions"
    style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 12 }}>
    <button type="button" className={!showGuide ? 'primary' : undefined}
      aria-pressed={!showGuide} onClick={() => setShowGuide(false)}>
      Formulas
    </button>
    <button type="button" className={showGuide ? 'primary' : undefined}
      aria-pressed={showGuide} onClick={() => setShowGuide(true)}>
      Formula guide
    </button>
  </nav>;

  if (showGuide) {
    return <section className="card" style={{ marginBottom: 12, padding: 12 }}>
      {tabs}
      <FormulaHelp/>
    </section>;
  }

  return <section className="card" style={{ marginBottom: 12, padding: 12 }}>
    {tabs}
    <label className="field">
      <span>Best-set criterion</span>
      <select value={selected?.id ?? (value ? '__snapshot__' : '')} onChange={event => {
        if (event.target.value === '__snapshot__') return;
        const chosen = formulas.find(f => f.id === event.target.value);
        onChange(chosen ? snapshot(chosen) : undefined);
        setEditing(false);
        setStatus('');
      }}>
        <option value="">Default (arbitrage multiplier)</option>
        {value && !selected && <option value="__snapshot__">Formula from saved request</option>}
        {formulas.map(item => <option key={item.id} value={item.id}>{item.name} · {item.direction === 'max' ? 'Max' : 'Min'}</option>)}
      </select>
    </label>
    <div className="set-card-actions">
      <button type="button" onClick={() => open()}>New formula</button>
      <button type="button" disabled={busy} onClick={()=>void refresh()}>{busy?'Syncing…':'Refresh formulas'}</button>
      <small>{library?'My formulas · all devices':'Local library'}</small>
      {value && <button type="button" onClick={() => open(selected)}>{selected ? 'Edit formula' : 'Save as formula'}</button>}
      {selected && <button type="button" disabled={!library||busy} onClick={remove}>Delete formula</button>}
    </div>
    {editing && <div style={{ display: 'grid', gap: 8, marginTop: 10 }}>
      <label className="field"><span>Name</span><input value={name} onChange={e => setName(e.target.value)} maxLength={100}/></label>
      <label className="field"><span>Objective</span><select value={draft.direction} onChange={e => setDraft(current => ({ ...current, direction: e.target.value === 'min' ? 'min' : 'max' }))}>
        <option value="max">Maximize</option><option value="min">Minimize</option>
      </select></label>
      <label className="field"><span>Formula</span><textarea rows={6} value={draft.expression} spellCheck={false} maxLength={4096}
        style={{ width: '100%', boxSizing: 'border-box', fontFamily: 'monospace' }}
        onChange={e => { setDraft(current => ({ ...current, expression: e.target.value })); setStatus(''); }}/></label>
      <button type="button" onClick={() => setShowGuide(true)}>
        Syntax and examples
      </button>
      <div className="set-card-actions">
        <button type="button" onClick={() => validate(false)}>Validate</button>
        <button type="button" disabled={!sample} onClick={() => validate(true)}>Test on current result</button>
        <button type="button" className="primary" disabled={!library||busy} onClick={save}>Save and select</button>
        <button type="button" onClick={() => { setEditing(false); setStatus(''); }}>Cancel</button>
      </div>
    </div>}
    {status && <small role="status">{status}</small>}
  </section>;
}
