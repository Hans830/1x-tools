import PeriodPicker from './PeriodPicker';
import './period.css';
export type Period={from:string;to:string};
export const within=(day:string,p:Period)=>(!p.from||day>=p.from)&&(!p.to||day<=p.to);
const iso=(d:Date)=>d.toISOString().slice(0,10);
export function BetDates({period,onChange,caption}:{period:Period;onChange:(p:Period)=>void;caption:string}){
 const today=iso(new Date());
 return <section className="card bet-dates">
 <small>{caption} · {period.from?period.from+' – '+period.to:'All dates'} · UTC</small>
 <PeriodPicker range={period.from&&period.to?period:{from:today,to:today}} onChange={onChange}/>
 <button type="button" aria-pressed={!period.from} onClick={()=>onChange({from:'',to:''})}>All dates</button>
 </section>
}
