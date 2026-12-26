import {FormulaStore,type SavedFormula} from './FormulaStore';
export type Library={owner:string;revision:number|null;items:SavedFormula[]};
const account=()=>localStorage.getItem('bet:active-account');
export async function exchange(owner:string, payload?:Library):Promise<Library>{
  if(!owner||owner!==account()) throw Error('Sign in again to sync formulas.');
  const response=await fetch('/api/formulas',{cache:'no-store',...(payload?{
    method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)
  }:{})});
  if(!response.ok) throw Error(response.status===409?'Formulas changed elsewhere. Refresh formulas before saving.':'Formula sync unavailable. Check your connection and refresh formulas.');
  const data:Library=await response.json();
  if(data.owner!==owner||owner!==account()||!Array.isArray(data.items))throw Error('Refresh to reconnect your formula library.');
  return data;
}
export function cache(data:Library){
  if(data.owner!==account())throw Error('Account changed. Reload this page.');
  const key='bet:ranking-formulas:v1:'+encodeURIComponent(data.owner);
  localStorage.setItem(key,JSON.stringify(data.items));
  localStorage.setItem(key+':imported','yes');
}
export async function loadLibrary(){
  const owner=account()??'';
  const remote=await exchange(owner);
  if(localStorage.getItem('bet:ranking-formulas:v1:'+encodeURIComponent(owner)+':imported'))return remote;
  const items=remote.items.slice();
  for(const old of new FormulaStore().list()){
    if(items.some(f=>f.direction===old.direction&&f.expression===old.expression))continue;
    items.push(items.some(f=>f.id===old.id)?{...old,id:crypto.randomUUID()}:old);
  }
  return items.length===remote.items.length?remote:exchange(owner,{...remote,items});
}
export function editable(data:Library){
  let raw=JSON.stringify(data.items);
  return new FormulaStore({getItem:key=>key==='bet:active-account'?data.owner:raw,setItem:(_,value)=>{raw=value;}});
}
