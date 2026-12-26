import {createContext,useContext,useEffect,useState,type ReactNode} from 'react';
import {keyFor} from './matchResults';
import type {SlipResult} from './api';
import {stakeCopy} from './stakeDisplay';
import './ledgerLink.css';
type Account={id:string;name:string};
type Ticket={day:string;flows:number;id:string;account:string;setId:string;index:number;state:string;stake:string;payout:string};
type Slip=SlipResult['slips'][number];
type Link={enabled:boolean;ready:boolean;accounts:Account[];tickets:Ticket[];add:(ticket:Ticket)=>void};
const Context=createContext<Link|null>(null);
export const useLink=()=>useContext(Context);
export function LedgerProvider({children}:{children:ReactNode}){
  const [accounts,setAccounts]=useState<Account[]>([]);
  const [tickets,setTickets]=useState<Ticket[]>([]);
  const [enabled,setEnabled]=useState(false);
  const [ready,setReady]=useState(false);
  const [error,setError]=useState('');
  useEffect(()=>{
    let active=true;
    async function refresh(){
      try{
        const r=await fetch('/api/ledger/accounts',{cache:'no-store'});
        if(!r.ok)throw Error();
        const config=await r.json() as {enabled:boolean;accounts:Account[]};
        const response=config.enabled?await fetch('/api/ledger/tickets',{cache:'no-store'}):null;
        if(response&&!response.ok)throw Error();
        const history=response?await response.json() as Ticket[]:[];
        if(!active)return;
        setEnabled(config.enabled);setAccounts(config.accounts);setTickets(history);setReady(true);setError('');
      }catch{if(active){setReady(false);setError('Ledger link unavailable. Check your connection before placing a linked bet.')}}
    }
    void refresh();
    const timer=setInterval(()=>{if(!document.hidden)void refresh()},60000);
    window.addEventListener('online',refresh);
    return ()=>{active=false;clearInterval(timer);window.removeEventListener('online',refresh)};
  },[]);
  const add=(ticket:Ticket)=>setTickets(old=>[ticket,...old.filter(t=>t.id!==ticket.id)]);
  return <Context.Provider value={{enabled,ready,accounts,tickets,add}}>
    {error&&<p role="status" className="bad">{error}</p>}
    {children}
  </Context.Provider>
}
export function placement(result:SlipResult,slip:Slip,account:string){
  const actual=!!slip.flowEntries?.length;
  const flows=actual?slip.flowEntries!.map(f=>({stake:f.amount,odds:f.multiplier})):
    [{stake:Number(Number(stakeCopy(slip.stake)).toFixed(2)),odds:slip.multiplier}];
  const bonus=actual?Math.max(1,slip.accumulatorBonus||1):1;
  return {setId:result.id,index:slip.index,account,flows,bonus,
    picks:slip.events.map(e=>({key:keyFor(result,e.match),outcome:e.event}))};
}
const Selection=createContext<{account:string;busy:boolean;submit:(s:Slip)=>void}|null>(null);
export function useTickets(setId:string){
  return useContext(Context)?.tickets.filter(t=>t.setId===setId)??[];
}
export function LedgerSet({result,children,onChange}:{result:SlipResult;children:ReactNode;onChange?:(r:SlipResult)=>void}){
  const link=useContext(Context);
  const locked=link?.tickets.find(t=>t.setId===result.id);
  const key='ledger-account:'+localStorage.getItem('bet:active-account')+':'+result.id;
  const [selected,select]=useState(()=>localStorage.getItem(key)||'');
  const account=locked?.account??selected;
  const [busy,setBusy]=useState(false),[error,setError]=useState('');
  if(!link)return <>{children}</>;
  async function submit(slip:Slip){
    if(!link||!link.ready||!account||busy)return;
    const data=placement(result,slip,account);
    setBusy(true);setError('');
    try{
      const response=await fetch('/api/ledger/tickets',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});
      if(!response.ok)throw Error(response.status===409?'Placement already exists with different details. Check Ledger.':
        'Placement not confirmed. Check Ledger and retry the same slip.');
      const ticket=await response.json() as Ticket;
      link.add(ticket);
      onChange?.({...result,slips:result.slips.map(s=>s.index===slip.index?{...s,placed:true}:s)});
    }catch(e){setError(e instanceof Error?e.message:'Check Ledger for the placement.')}
    finally{setBusy(false)}
  }
  return <Selection.Provider value={{account,busy,submit}}>
    {link.enabled&&<div className="ledger-set">
      <label>Hans Ledger · betting account<select disabled={!!locked||busy} value={account} onChange={e=>{select(e.target.value);localStorage.setItem(key,e.target.value)}}>
      <option value="">Choose account for this set</option>
      {link.accounts.map(a=><option key={a.id} value={a.id}>{a.name} · {a.id.slice(-6)}</option>)}</select></label>
      <small>{link.accounts.length?'Bet placed records each flow, or the displayed stake if no flow exists. A win credits the full payout automatically.':'No betting account with permission to add records.'}</small>
      {error&&<p className="bad" role="alert">{error}</p>}
    </div>}
    {children}
  </Selection.Provider>
}
export function PlacementControl({result,slip,children}:{result:SlipResult;slip:Slip;children:ReactNode}){
  const link=useContext(Context),selection=useContext(Selection);
  if(!link||!selection||(!link.enabled&&link.ready))return <>{children}</>;
  const ticket=link.tickets.find(t=>t.setId===result.id&&t.index===slip.index);
  if(ticket)return <strong className="ledger-status">✓ {ticket.stake} XAF · {ticket.state}</strong>;
  if(slip.placed)return <small>Previously placed · unlinked</small>;
  const data=placement(result,slip,selection.account);
  const stake=data.flows.reduce((n,f)=>n+f.stake,0);
  const payout=data.flows.reduce((n,f)=>n+f.stake*f.odds*data.bonus,0);
  const disabled=!link.ready||selection.busy||!link.accounts.some(a=>a.id===selection.account)||result.locked||!(stake>0);
  return <label className="placed-check ledger-status"><input type="checkbox" checked={false} disabled={disabled}
      onChange={()=>selection.submit(slip)}/> Bet placed · {stake.toFixed(2)} XAF <small>Win +{payout.toFixed(2)} XAF</small></label>;
}
