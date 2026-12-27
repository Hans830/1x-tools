import type {Period} from './BetDates'
export function ledgerChart(ticket:{id:string,account:string|null,day:string},period:Period){
 const origin=import.meta.env.VITE_LEDGER_URL||'https://1x-ledger.tailf012bf.ts.net/'
 const range={from:period.from||ticket.day,to:period.to||ticket.day}
 return origin.split('#')[0]+'#statistics?'+new URLSearchParams({...range,account:ticket.account!,ticket:ticket.id})
}

