import {useState} from 'react';
export type Period={from:string;to:string};
export const within=(day:string,p:Period)=>(!p.from||day>=p.from)&&(!p.to||day<=p.to);
const iso=(d:Date)=>d.toISOString().slice(0,10);
const move=(day:string,n:number)=>iso(new Date(Date.parse(day)+n*86400000));
export function BetDates({period,onChange,caption}:{period:Period;onChange:(p:Period)=>void;caption:string}){
 const today=iso(new Date());
 const [custom,open]=useState(false),[days,count]=useState('7'),[month,choose]=useState(today.slice(0,7));
 const [draft,set]=useState(period);
 const presets:[string,string,string][]=[['Today',today,today],['Last 2 days',move(today,-1),today],['This month',today.slice(0,8)+'01',today],['Last 30 days',move(today,-29),today],['This year',today.slice(0,5)+'01-01',today],['All dates','','']];
 const apply=(from:string,to:string)=>{onChange({from,to});open(false)};
 const {from,to}=period;
 function shift(direction:number,expand:boolean,shrink:boolean){
   const delta=direction*(1+(Date.parse(to)-Date.parse(from))/86400000);
   const left=expand?(direction<0?move(from,shrink?1:-1):from):move(from,delta);
   const right=expand?(direction>0?move(to,shrink?-1:1):to):move(to,delta);
   if(left<=right&&left>='1900-01-01'&&right<='9999-12-31')apply(left,right);
 }
 return <section className="card bet-dates">
  <small>{caption} · {from?from+' – '+to:'All dates'} · UTC</small>
  <div>{[-1,1].map(n=><button key={n} disabled={!from||!to} title="Shift period · Ctrl expands · Ctrl+Shift shrinks" onClick={e=>shift(n,e.ctrlKey,e.shiftKey)}>{n<0?'←':'→'}</button>)}
   {presets.map(([label,a,b])=><button key={label} aria-pressed={a===from&&b===to} className={a===from&&b===to?'primary':''} onClick={()=>apply(a,b)}>{label}</button>)}
   <button aria-expanded={custom} onClick={()=>{set({from:from||today,to:to||today});open(!custom)}}>Custom range</button></div>
  {custom&&<>
    <div><label>From<input type="date" value={draft.from} onChange={e=>set({...draft,from:e.target.value})}/></label>
    <label>To<input type="date" value={draft.to} onChange={e=>set({...draft,to:e.target.value})}/></label>
    <button disabled={!draft.from||!draft.to||draft.from>draft.to} onClick={()=>apply(draft.from,draft.to)}>Apply dates</button></div>
    <div><label>Last N days<input type="number" min="1" max="36500" value={days} onChange={e=>count(e.target.value)}/></label>
    <button disabled={!Number.isInteger(+days)||+days<1||+days>36500} onClick={()=>apply(move(today,1-Number(days)),today)}>Apply days</button>
    <label>Month<input type="month" value={month} onChange={e=>choose(e.target.value)}/></label>
    <button disabled={!/^\d{4}-(0[1-9]|1[012])$/.test(month)} onClick={()=>apply(month+'-01',iso(new Date(Date.UTC(+month.slice(0,4),+month.slice(5),0))))}>Apply month</button></div>
  </>}
 </section>
}
