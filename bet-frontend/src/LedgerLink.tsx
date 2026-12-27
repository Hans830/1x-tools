import {createContext,useContext,useEffect,useState,type ReactNode} from 'react';
import {keyFor} from './matchResults';
import type {SlipResult} from './api';
import {stakeCopy} from './stakeDisplay';
import './ledgerLink.css';
type Account={id:string;name:string;canEdit:boolean};
export type Ticket={day:string;flows:number;id:string;account:string|null;setId:string;index:number;state:string;stake:string;payout:string;order:number|null;flow:number|null;version:number};
type Slip=SlipResult['slips'][number];
type Link={enabled:boolean;ready:boolean;busy:boolean;accounts:Account[];selected:string[];tickets:Ticket[];
  send:(path:string,data:unknown)=>Promise<boolean>};
const Context=createContext<Link|null>(null);
export const useLink=()=>useContext(Context);
const sorted=(rows:Ticket[])=>rows.slice().sort((a,b)=>b.day.localeCompare(a.day)||(b.order??0)-(a.order??0));
export function LedgerProvider({children}:{children:ReactNode}){
  const [accounts,setAccounts]=useState<Account[]>([]);
  const [selected,select]=useState<string[]>([]);
  const [tickets,setTickets]=useState<Ticket[]>([]);
  const [enabled,setEnabled]=useState(false);
  const [ready,setReady]=useState(false);
  const [busy,wait]=useState(false);
  const [error,setError]=useState('');
  const owner=localStorage.getItem('bet:active-account')??'';
  const headers={'Content-Type':'application/json','X-Bet-Account':owner};
  useEffect(()=>{
    if(busy)return;
    let active=true;
    async function refresh(){
      try{
        const r=await fetch('/api/ledger/accounts',{cache:'no-store',headers});
        if(!r.ok)throw Error();
        const config=await r.json();
        const response=config.enabled?await fetch('/api/ledger/tickets',{cache:'no-store',headers}):null;
        if(response&&!response.ok)throw Error();
        const history=response?await response.json() as Ticket[]:[];
        if(!active)return;
        setEnabled(config.enabled);setAccounts(config.accounts);select(config.selected??[]);setTickets(sorted(history));setReady(true);setError(old=>old.startsWith("Account sync unavailable")?"":old);
      }catch{if(active){setReady(false);setError("Account sync unavailable. Check your connection and the shared backend secret.")}}
    }
    void refresh();
    const timer=setInterval(()=>{if(!document.hidden)void refresh()},20000);
    window.addEventListener('online',refresh);
    return ()=>{active=false;clearInterval(timer);window.removeEventListener('online',refresh)};
  },[busy,owner]);
  async function send(path:string,data:unknown){
    if(!ready||busy)return false;
    wait(true);setError('');
    try{
      const r=await fetch('/api/ledger/'+path,{method:'POST',headers,body:JSON.stringify(data)});
      if(!r.ok)throw Error(r.status===409?'Another change was recorded. Review the refreshed amounts.':
        r.status===403?'Check your betting account permissions.':'Could not save. Check the amount and account, then refresh.');
      const result=await r.json();
      if(path==='accounts')select(result);else setTickets(sorted(result));
      return true;
    }catch(e){setError(e instanceof Error?e.message:'Check connection');return false}
    finally{wait(false)}
  }
  return <Context.Provider value={{enabled,ready,accounts,tickets,selected,send,busy}}>
    {!ready&&!busy&&<small role="status">Connecting to betting accounts…</small>}
    {error&&<div role="alert" className="card bad">{error} <button onClick={()=>setError('')}>Dismiss</button></div>}
    {children}
  </Context.Provider>
}
export function placement(result:SlipResult,slip:Slip){
  const split=!!slip.flowEntries?.length;
  const flows=split?slip.flowEntries!.map(f=>({stake:f.amount,odds:f.multiplier})):
    [{stake:Number(Number(stakeCopy(slip.stake)).toFixed(2)),odds:slip.multiplier}];
  return {setId:result.id,index:slip.index,flows,split,bonus:split?Math.max(1,slip.accumulatorBonus||1):1,
    times:split?slip.flowEntries!.map(f=>f.placedAt??0):[0],
    picks:slip.events.map(e=>({key:keyFor(result,e.match),outcome:e.event}))};
}
export function useTickets(setId:string){
  return useLink()?.tickets.filter(t=>t.setId===setId)??[];
}
const label=(a:Account)=>a.name+' · '+a.id.slice(-6);
export function Accounts(){
  const link=useLink()!;
  const [expanded,expand]=useState(!link.selected.length);
  if(!link.enabled)return null;
  return <details className="card bet-accounts" open={expanded} onToggle={e=>expand(e.currentTarget.open)}>
    <summary>My betting accounts · {link.accounts.filter(a=>link.selected.includes(a.id)).length} selected</summary>
    <p>Choose the accounts available for new assignments. Existing bets stay on their original accounts.</p>
    {!link.accounts.length&&<p>No active betting accounts with Add permission.</p>}
    {link.accounts.map(a=><label key={a.id}><input type="checkbox" checked={link.selected.includes(a.id)}
      disabled={link.busy||!link.ready} onChange={e=>void link.send('accounts',e.target.checked?[...link.selected,a.id]:link.selected.filter(x=>x!==a.id))}/>{label(a)}</label>)}
  </details>
}
export function Assignment({rows,title}:{rows:Ticket[];title:string}){
  const link=useLink()!;
  const [chosen,set]=useState<string[]>([]);
  const [account,pick]=useState('');
  const [editing,edit]=useState('');
  const [value,change]=useState('');
  const [review,show]=useState(false);
  const options=link.accounts.filter(a=>link.selected.includes(a.id));
  const pending=rows.filter(t=>!t.account);
  const selected=pending.filter(t=>chosen.includes(t.id));
  const total=selected.reduce((sum,t)=>sum+Math.round(+t.stake*100),0)/100;
  const target=options.find(a=>a.id===account);
  if(!rows.length)return null;
  const disabled=link.busy||!link.ready;
  return <details className="card assign-panel">
    <summary>{title} · {rows.length} · {pending.length} unassigned</summary>
    {pending.length>0&&<div className="work-row"><button onClick={()=>{show(false);set(selected.length===pending.length?[]:pending.map(t=>t.id))}}>
      {selected.length===pending.length?'Clear selection':'Select all unassigned'}</button>
      <button className="primary" disabled={!selected.length||disabled} onClick={()=>show(!review)}>Set to betting account</button></div>}
    {review&&selected.length>0&&<div className="ledger-set">
      <label>Betting account<select value={account} onChange={e=>pick(e.target.value)}>
        <option value="">Choose account</option>{options.map(a=><option key={a.id} value={a.id}>{label(a)}</option>)}</select></label>
      <strong>{selected.length} bets · {total.toFixed(2)} XAF</strong>
      <button className="primary" disabled={disabled||!target} onClick={async()=>{
        if(await link.send('assign',{account,versions:Object.fromEntries(selected.map(t=>[t.id,t.version]))})){set([]);show(false)}
      }}>Confirm assignment</button>
      {!options.length&&<small>Choose accounts under My betting accounts first.</small>}
    </div>}
    {rows.slice().reverse().map(t=>{
      const a=link.accounts.find(x=>x.id===t.account);
      return <div key={t.id} className="assign-row">
        <label>{!t.account&&<input type="checkbox" checked={chosen.includes(t.id)} onChange={e=>{show(false);set(e.target.checked?[...chosen,t.id]:chosen.filter(id=>id!==t.id))}}/>}
        <span>{t.setId.slice(0,8)} · Slip #{t.index+1}{t.flow?' · Flow '+t.flow:''}
        <small>{t.order?new Date(Math.floor(t.order/1000)).toLocaleString():t.day}</small></span></label>
        <span><b>{t.stake} XAF</b><small>Payout {t.payout}</small></span>
        <span>{a?label(a):t.account?'Linked account':''}<small>{t.state}</small></span>
        {t.order&&(!t.account||a?.canEdit)&&!t.state.includes('queued')&&!t.state.includes('Review')&&
          (editing===t.id?<form onSubmit={async e=>{e.preventDefault();if(await link.send('amend',{id:t.id,version:t.version,amount:value}))edit('')}}>
            <input aria-label="Correct stake" type="number" step=".01" min=".01" required value={value} onChange={e=>change(e.target.value)}/>
            <button disabled={disabled}>Save stake</button><button type="button" onClick={()=>edit('')}>Cancel</button></form>
            :<button onClick={()=>{edit(t.id);change(t.stake);show(false)}}>Edit</button>)}
      </div>
    })}
  </details>
}
export function AllocationList({rows}:{rows:Ticket[]}){
  return <><Assignment rows={rows.filter(t=>!!t.flow)} title="Flows"/>
    <Assignment rows={rows.filter(t=>t.flow===0)} title="Slips without flows"/></>
}
const Selection=createContext<((s:Slip)=>void)|null>(null);
export function LedgerSet({result,children,onChange}:{result:SlipResult;children:ReactNode;onChange?:(r:SlipResult)=>void}){
  const link=useLink();
  const rows=useTickets(result.id);
  if(!link?.enabled)return <>{children}</>;
  async function submit(slip:Slip){
    if(await link!.send('placements',placement(result,slip)))
      onChange?.({...result,slips:result.slips.map(s=>s.index===slip.index?{...s,placed:true}:s)});
  }
  return <Selection.Provider value={submit}>
    <Accounts/>
    <AllocationList rows={rows}/>
    {children}
  </Selection.Provider>
}
export function PlacementControl({result,slip,children}:{result:SlipResult;slip:Slip;children:ReactNode}){
  const link=useLink(),submit=useContext(Selection);
  const rows=useTickets(result.id).filter(t=>t.index===slip.index);
  if(!link||(!link.enabled&&link.ready))return <>{children}</>;
  if(rows.length)return <strong className="ledger-status">✓ Placed · {rows.filter(t=>t.account).length}/{rows.length} assigned</strong>;
  const data=placement(result,slip);
  const stake=data.flows.reduce((n,f)=>n+f.stake,0);
  const invalid=data.flows.some(f=>!(f.stake>0)||Number(f.stake.toFixed(2))!==f.stake);
  return <button className="ledger-status" disabled={!link.ready||link.busy||!submit||invalid||!!result.locked}
    onClick={()=>submit?.(slip)}>{invalid?'Check stake · 2 decimals max':slip.placed?'Import placed slip': 'Bet placed'} · {stake.toFixed(2)} XAF</button>
}
