import {useEffect,useRef,useState} from 'react';
import type {MatchInput} from './api';
import './kickoff.css';

export interface Game {id:number;sport:string;home:string;away:string;competition:string;kickoff:string;status:string;homeScore:number|null;awayScore:number|null;outcome:string|null}
export interface Tracked {key:string;game:Game}
type Answer={message:string;candidates:Game[];startTime:string|null};
const today=()=>{const d=new Date();return new Date(+d-d.getTimezoneOffset()*60000).toISOString().slice(0,10)};
function Picker({type,value,label,change}:{type:'date'|'time';value:string;label:string;change:(v:string)=>void}){
  return <label onClick={e=>{
    const input=e.currentTarget.querySelector('input')!;
    input.focus();
    try{input.showPicker?.()}catch{/* native input remains keyboard accessible */}
  }}><span>{label}</span><input aria-label={label} type={type} value={value} onChange={e=>change(e.target.value)}/></label>
}
export function Kickoff({match,onChange}:{match:MatchInput;onChange:(m:MatchInput)=>void}){
  const latest=useRef({match,onChange});latest.current={match,onChange};
  const day=match.startTime?.slice(0,10)||match.fixtureDay||today();
  const time=match.startTime?.slice(11,16)||'';
  const [message,setMessage]=useState('');
  const [options,setOptions]=useState<Game[]>([]);
  const [attempt,retry]=useState(0);
  const choice=useRef<number|null>(null);
  const linked=useRef('');
  const identity=JSON.stringify([match.sport,match.home,match.away,day,time]);
  function change(d:string,t:string){
    linked.current='';
    onChange({...match,fixtureDay:d,startTime:t?d+'T'+t:undefined});
  }
  useEffect(()=>{
    if(linked.current===identity)return;
    const controller=new AbortController();
    const selected=choice.current;choice.current=null;
    setOptions([]);setMessage('');
    if(!match.home.trim()||!match.away.trim()||!match.sport)return;
    if(!/^(football|soccer|basketball|volleyball|baseball)$/i.test(match.sport)){
      setMessage('Manual results for this sport');return;
    }
    const search=async()=>{
      try{
        setMessage('Finding fixture…');
        const res=await fetch('/api/fixtures/lookup',{method:'POST',signal:controller.signal,
          headers:{'Content-Type':'application/json'},body:JSON.stringify({sport:match.sport,home:match.home,away:match.away,
            day,time,zone:Intl.DateTimeFormat().resolvedOptions().timeZone,choice:selected})});
        if(!res.ok)throw Error(res.status===503?'Automatic lookup needs a server API key':res.status===429?'Daily lookup limit reached':'Lookup unavailable · manual entry works');
        const answer=await res.json() as Answer;
        if(controller.signal.aborted)return;
        const game=answer.candidates[0];
        if(!answer.startTime||!game){setMessage(answer.message);setOptions(answer.candidates);return}
        const current=latest.current;
        linked.current=JSON.stringify([match.sport,match.home,match.away,day,answer.startTime.slice(11,16)]);
        setMessage(['Linked',game.competition,game.outcome?game.homeScore+'–'+game.awayScore:game.status].filter(Boolean).join(' · '));
        if(!time)current.onChange({...current.match,fixtureDay:day,startTime:answer.startTime});
        window.dispatchEvent(new Event('fixture-linked'));
      }catch(e){if(!controller.signal.aborted)setMessage(e instanceof Error?e.message:'Lookup failed')}
    };
    const timer=setTimeout(()=>void search(),selected?0:800);
    return ()=>{clearTimeout(timer);controller.abort()};
  },[identity,attempt]);
  useEffect(()=>{const run=()=>{if(linked.current!==identity)retry(x=>x+1)};window.addEventListener('online',run);return()=>window.removeEventListener('online',run)},[identity]);
  return <div className="fixture-picker">
    <Picker type="date" label="Match day" value={day} change={d=>change(d||today(),time)}/>
    <Picker type="time" label="Kickoff" value={time} change={t=>change(day,t)}/>
    {time&&<button type="button" onClick={()=>change(day,'')} title="Clear time and search this day">Clear</button>}
    {match.home&&match.away&&<button type="button" onClick={()=>{linked.current='';retry(x=>x+1)}}>Find</button>}
    <small role="status">{message||'Leave time empty for automatic lookup.'}</small>
    {options.map(g=><button type="button" key={g.id} onClick={()=>{choice.current=g.id;retry(x=>x+1)}}>
      {new Date(g.kickoff).toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'})} · {g.competition} · #{g.id}</button>)}
  </div>;
}
