import {ledgerChart} from '../src/ledgerChart'
const ticket={id:'a-b-c',account:'abc',day:'2026-12-03'}
for(const period of [{from:'2026-12-01',to:'2026-12-30'},{from:'',to:''}]){
 const url=new URL(ledgerChart(ticket,period))
 const params=new URLSearchParams(url.hash.slice(12))
 if(url.search||!url.hash.startsWith('#statistics?')||params.get('ticket')!==ticket.id||
    params.get('account')!==ticket.account||params.get('from')!==(period.from||ticket.day)||
    params.get('to')!==(period.to||ticket.day))throw Error('Incorrect Ledger handoff')
}
console.log('Ledger ticket link passed')
