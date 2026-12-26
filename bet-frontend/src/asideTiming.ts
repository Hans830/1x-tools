import type {MatchInput} from './api';

const hour=3600000;
const describe=(ms:number)=>new Date(ms).toLocaleString(undefined,{month:'short',day:'numeric',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
function kickoff(m:MatchInput){
  if(!m.startTime||!/^\d{4}-\d\d-\d\dT\d\d:\d\d/.test(m.startTime))return NaN;
  const d=new Date(m.startTime);
  if(!/(Z|[+-]\d\d:\d\d)$/i.test(m.startTime)){
    const wall=new Date(+d-d.getTimezoneOffset()*60000);
    if(!Number.isFinite(+wall)||wall.toISOString().slice(0,16)!==m.startTime.slice(0,16))return NaN;
  }
  return +d;
}
export function asideTiming(matches:readonly MatchInput[]){
  const active=matches.filter(m=>m.selectedForSlip!==false);
  const aside=active.filter(m=>m.setAside);
  const regular=active.filter(m=>!m.setAside);
  if(!aside.length)return {hint:'',error:''};
  const rule='Set aside · 7–36 hours after every regular kickoff, strictly after 09:00 local time.';
  if(!regular.length)return {hint:rule,error:'Select a regular match first.'};
  const missing=regular.find(m=>!Number.isFinite(kickoff(m)));
  if(missing)return {hint:rule,error:'Enter or look up the kickoff for '+missing.home+' vs '+missing.away+'.'};
  const times=regular.map(kickoff);
  const min=Math.max(...times)+7*hour,max=Math.min(...times)+36*hour;
  if(min>max)return {hint:rule,error:'Regular kickoffs are more than 29 hours apart. No common window exists.'};
  let first=new Date(min);
  if(first.getHours()<9||(first.getHours()===9&&first.getMinutes()===0))first.setHours(9,1,0,0);
  if(+first>max)return {hint:rule,error:'No qualifying kickoff after 09:00 falls in the shared window.'};
  const hint=rule+' Window: '+describe(+first)+' – '+describe(max)+'.';
  for(const m of aside){
    const t=kickoff(m),d=new Date(t),name=m.home+' vs '+m.away;
    if(!Number.isFinite(t))return {hint,error:'Enter or look up the set-aside kickoff for '+name+'.'};
    if(t<min||t>max)return {hint,error:name+' must start 7–36 hours after every regular match.'};
    if(d.getHours()<9||(d.getHours()===9&&d.getMinutes()===0))
      return {hint,error:name+' must start after 09:00.'};
  }
  return {hint,error:''};
}
