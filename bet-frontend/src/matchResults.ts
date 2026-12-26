import type {MatchInput, SlipResult} from './api';
import {allRecords, putRecord, type LocalRecord} from './localStore';

export type Outcomes = Record<string,string>;
export interface Change {id:string; updatedAt:string; payload:unknown}
export function fixtureKey(name:string,m?:MatchInput):string {
  const start=m?.startTime?.trim();
  if (!start) return name;
  const time=/T.*(Z|[+-]\d\d:\d\d)$/i.test(start)&&Number.isFinite(Date.parse(start))
    ? new Date(start).toISOString() : start;
  return JSON.stringify([name,time,m?.sport?.trim().toLowerCase()||'']);
}
export function fixtureLabel(key:string):string {
  if(key.startsWith('['))try{
    const fields:unknown=JSON.parse(key);
    if(Array.isArray(fields))return fields.filter(Boolean).join(' · ');
  }catch{ /* legacy team name */ }
  return key;
}
export function keyFor(result:SlipResult,name:string):string {
  return fixtureKey(name,result.matches?.find(m=>m.home+' vs '+m.away===name));
}
const automatic=new WeakMap<Outcomes,Set<string>>();
export function withFeed(feed:Outcomes,manual:Outcomes):Outcomes {
  const values={...feed,...manual};
  automatic.set(values,new Set(Object.keys(feed).filter(key=>!Object.hasOwn(manual,key))));
  return values;
}
export function fromFeed(values:Outcomes|undefined,key:string){
  return !!values&&automatic.get(values)?.has(key);
}
export function forSet(result:SlipResult,values:Outcomes):Outcomes {
  const settled={...result.settledEvents};
  const feed=new Set<string>();
  automatic.set(settled,feed);
  const names=new Set(result.slips.flatMap(s=>s.events.map(e=>e.match)));
  for(const match of result.matches??[])names.add(match.home+' vs '+match.away);
  for(const name of names){
    const key=keyFor(result,name);
    if(fromFeed(values,key))feed.add(name);
    const value=values[key];
    if(typeof value==='string')settled[name]=value;
  }
  return settled;
}
export function combine(rows:Change[]):Outcomes {
  const result:Outcomes=Object.create(null);
  for(const row of [...rows].sort((a,b)=>Date.parse(a.updatedAt)-Date.parse(b.updatedAt)||a.id.localeCompare(b.id))){
    if(!row.payload||typeof row.payload!=='object'||Array.isArray(row.payload))continue;
    for(const [key,value] of Object.entries(row.payload))if(typeof value==='string')result[key]=value;
  }
  return result;
}
let lastInput=0;
export function resultRecord(key:string,event:string):LocalRecord {
  lastInput=Math.max(Date.now(),lastInput+1);
  const ts=new Date(lastInput).toISOString();
  return {id:'outcome:'+crypto.randomUUID(),kind:'match-results',createdAt:ts,updatedAt:ts,payload:{[key]:event}};
}
const cacheId='outcome-history-cache';
export async function restoreResults(owner:string|null,remote:boolean):Promise<Outcomes|undefined>{
  const current=()=>owner===localStorage.getItem('bet:active-account');
  if(remote&&owner){
    const response=await fetch('/api/match-results',{cache:'no-store'});
    if(!response.ok)throw Error('Result history unavailable. Local results are still available.');
    const data:Change[]=await response.json();
    if(!current()||!Array.isArray(data))return;
    const ts=new Date().toISOString();
    await putRecord({id:cacheId,kind:'match-results',createdAt:ts,updatedAt:ts,syncedAt:ts,localOnly:true,payload:data});
  }
  if(!current())return;
  const records=(await allRecords()).filter(r=>r.kind==='match-results');
  const archive=records.find(r=>r.id===cacheId)?.payload;
  const changes:Change[]=Array.isArray(archive)?archive:[];
  return current()?combine([...changes,...records.filter(r=>r.id!==cacheId)]):undefined;
}
