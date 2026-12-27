import {useState} from 'react';
import {within,type Period} from './BetDates';
import {useLink,Accounts,AllocationList} from './LedgerLink';
import type {Tracked} from './Kickoff';
import {fixtureLabel} from './matchResults';

export type Section='overview'|'slips'|'matches'|'ledger';
const cash=(n:number)=>n.toLocaleString('en-US',{maximumFractionDigits:2});
const kickoff=(s:string)=>new Date(s).toLocaleString(undefined,{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
const stats=(rows:{stake:string;payout:string;state:string}[])=>{
  const wins=rows.filter(t=>t.state==='WIN recorded');
  const stakes=rows.filter(t=>t.state!=='BET queued').reduce((n,t)=>n+Math.round(+t.stake*100),0)/100;
  const paid=wins.reduce((n,t)=>n+Math.round(+t.payout*100),0)/100;
  return {wins:wins.length,paid,stakes};
};
export function Workspace({period,section,navigate,tracked,manual,sets,open,create,creating,pending}:{
  period:Period;section:Section;navigate:(s:Section)=>void;tracked:Tracked[];manual:Record<string,string>;
  sets:number;open:number;create:()=>void;creating:boolean;pending:number;
}){
 const link=useLink()!;
 const [search,find]=useState(''),[status,filter]=useState(''),[account,choose]=useState('');
 const [masked,hide]=useState(false);
 const overview=section==='overview';
 const inRange=link.tickets.filter(t=>within(t.day,period));
 const attention=inRange.filter(t=>t.state.includes('queued')||t.state.includes('Review'));
 const rows=inRange.filter(t=>!!t.account).filter(t=>overview||((!status||t.state===status)&&(!account||account===t.account)));
 const {wins,paid,stakes}=stats(rows);
 const amount=(n:number)=>masked?'••••':cash(n);
 const fixtures=tracked.filter(t=>within(t.game.kickoff.slice(0,10),period)).filter(({game:g})=>overview||[g.home,g.away,g.competition,g.sport].join(' ').toLowerCase().includes(search.toLowerCase()))
    .sort((a,b)=>Number(!!a.game.outcome)-Number(!!b.game.outcome)||a.game.kickoff.localeCompare(b.game.kickoff));
 const fixtureTable=<div className="work-table">
   <table><thead><tr><th>Match</th><th>Kickoff</th><th>Score</th><th>Result</th></tr></thead><tbody>
   {(overview?fixtures.slice(0,6):fixtures).map(({key,game:g})=><tr key={key}>
    <td><b>{g.home} vs {g.away}</b><small>{g.competition} · {g.sport}</small></td>
    <td>{kickoff(g.kickoff)}</td><td>{g.homeScore!=null&&g.awayScore!=null?g.homeScore+' – '+g.awayScore:'—'}</td>
    <td><span className={'work-tag '+(manual[key]??g.outcome?'paid':'')}>{(manual[key]??g.outcome)||'Pending'}</span><small>{key in manual?'Manual':'API · '+g.status}</small></td>
   </tr>)}</tbody></table>
   {!fixtures.length&&<p>No fixtures here yet. Add two teams to a slip and choose the match day.</p>}
 </div>;
 if(section==='matches')return <section className="card"><div className="work-row"><h3>Tracked fixtures · {fixtures.length}</h3>
   <input type="search" placeholder="Team, sport or competition" aria-label="Find fixture" value={search} onChange={e=>find(e.target.value)}/></div>
   {fixtureTable}</section>;
 if(section==='slips')return null;
 return <>
  <div className="work-row">
   <div><h2>{overview?'Betting overview':'Betting accounts'}</h2><small>{overview?'Linked bets · XAF':'Posted and pending transfers · XAF'}</small></div>
   <button onClick={()=>hide(!masked)}>{masked?'Show amounts':'Hide amounts'}</button>
   {overview&&<button className="primary" onClick={create}>{creating?'Continue set':'＋ New set'}</button>}
   {!overview&&<>
    <select value={account} onChange={e=>choose(e.target.value)} aria-label="Account"><option value="">All accounts</option>{link.accounts.map(a=><option key={a.id} value={a.id}>{a.name}</option>)}</select>
    <select value={status} onChange={e=>filter(e.target.value)} aria-label="Status"><option value="">All statuses</option>{[...new Set(link.tickets.map(t=>t.state))].map(s=><option key={s}>{s}</option>)}</select>
   </>}
  </div>
  {!overview&&link.enabled&&<><Accounts/>{!masked&&<AllocationList rows={inRange}/>}</>}
  {overview&&inRange.some(t=>!t.account)&&<button onClick={()=>navigate('ledger')}>Assign placed bets · {inRange.filter(t=>!t.account).length}</button>}
  <div className="work-metrics">
   <div><small>Posted stakes</small><strong>{amount(stakes)}</strong><small>{rows.length} linked amounts</small></div>
   <div><small>Win credits</small><strong>{amount(paid)}</strong><small>{wins} credited</small></div>
   <div><small>Net cash flow</small><strong className={paid<stakes?'bad':'good'}>{amount(paid-stakes)}</strong><small>Credits less stakes</small></div>
   <div><small>Awaiting results</small><strong>{rows.filter(t=>t.state==='Pending').length}</strong><small>Placed amounts</small></div>
  </div>
  {link.ready&&!link.enabled&&<p className="card">Ledger is not linked. You can still build slips and record results in Tools.</p>}
  {overview&&<>
   <div className="work-actions">
    <button onClick={()=>navigate('slips')}>Slip sets <b>{sets}</b></button>
    <button onClick={()=>navigate('matches')}>Undecided matches <b>{open}</b></button>
    <button onClick={()=>navigate('ledger')}>Needs attention <b className={attention.length?'bad':''}>{attention.length}</b></button>
   </div>
   {pending>0&&<p>{pending} local changes awaiting sync</p>}
   <section className="card"><div className="work-row"><h3>Fixtures</h3><button onClick={()=>navigate('matches')}>All matches →</button></div>{fixtureTable}</section>
  </>}
  <section className="card"><div className="work-row"><h3>{overview?'Recent bets':'Linked bets · '+rows.length}</h3>{overview&&<button onClick={()=>navigate('ledger')}>All transfers →</button>}</div>
  <div className="work-table"><table><thead><tr><th>Account / ticket</th><th>Date</th><th>Stake</th><th>Payout</th><th>Status</th></tr></thead>
  <tbody>{(overview?rows.slice(0,5):rows).map(t=><tr key={t.id}>
    <td><b>{link.accounts.find(a=>a.id===t.account)?.name||'Account unavailable'}</b><small>{t.id.slice(0,12)} · {t.flow?'Flow '+t.flow:t.flow===0?'Whole slip':'Legacy slip'}</small></td>
    <td>{t.day}</td><td>{amount(+t.stake)}</td><td>{amount(+t.payout)}<small>{t.state==='WIN recorded'?'Credited':'Potential'}</small></td>
    <td><span className={'work-tag '+(t.state==='WIN recorded'?'paid':attention.includes(t)?'attention':'')}>{t.state}</span></td>
  </tr>)}</tbody></table>{!rows.length&&<p>No linked bets in this view. Mark bets placed, then assign them to a betting account.</p>}</div></section>
 </>;
}
export function ResultArchive({outcomes}:{outcomes:Record<string,string>}){
 const [q,set]=useState('');
 const items=Object.entries(outcomes).filter(([k,v])=>v&&fixtureLabel(k).toLowerCase().includes(q.toLowerCase()));
 return <details className="card settlement-panel"><summary>Result archive · {items.length}</summary>
 <input type="search" aria-label="Search archive" placeholder="Search past results" value={q} onChange={e=>set(e.target.value)}/>
 <div className="settlement-list">{items.map(([k,v])=><p key={k}>{fixtureLabel(k)} · <b>{v}</b></p>)}</div></details>;
}
