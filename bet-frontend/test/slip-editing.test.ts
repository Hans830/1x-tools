import assert from 'node:assert/strict';
import { generateSlipSet } from '../src/domain';
import { attachLegacyPlan, changeSlipEvent, markBonusSlip, summarizeSelected } from '../src/slipEdits';
import type { MatchInput, SlipRequest, SlipResult } from '../src/api';
import { summarizeEventRows } from '../src/summarize';

const match = (id: string, odds: number[], setAside = false): MatchInput => ({
  id, home: id, away: 'Other ' + id, setAside, startTime:setAside?'2026-03-02T10:00':'2026-03-01T22:00',
  events: odds.map((multiplier,i) => ({name:'E'+i,multiplier}))
});
const matches = [match('A',[1.2,2.1]), match('B',[1.9,2.5]), match('C',[1.7,2.9]), match('D',[1.8,2.7],true)];
const req: SlipRequest = {matches, numberOfEventPerSlip:3, minimumMultiplier:1.6, amount:100, method:'Bonus', summarize:false};
const gen = (overrides: Partial<SlipRequest> = {}) => generateSlipSet({...req,...overrides},'test');
const key = (s: SlipResult['slips'][number]) => s.events.filter(e => !e.bonusMatch).map(e => e.match+':'+e.event).sort().join('|');
let count = 0;
const test = (name:string, fn:()=>void) => {fn(); count++; console.log('PASS:',name);};

test('Bonus mode selects the lowest eligible original slip both with and without summarization', () => {
  for (const summarize of [false,true]) {
    const result = gen({summarize});
    const bonus = result.slips.filter(s => s.bonusSlip);
    assert.equal(bonus.length,1);
    assert.equal(key(bonus[0]!), 'A vs Other A:E1|B vs Other B:E0|C vs Other C:E0');
    assert.equal(bonus[0]!.accumulatorBonus,undefined);
    assert.equal(bonus[0]!.stake,100);
    assert.equal(bonus[0]!.events.filter(e=>e.bonusMatch).length,1);
    assert.equal(bonus[0]!.events.length,4);
    assert.equal(result.stakePlans?.[0]?.method,'Bonus');
    assert.ok(result.slips.filter(s=>!s.bonusSlip).every(s=>!s.events.some(e=>e.bonusMatch)));
    if (!summarize) assert.ok(result.slips.filter(s=>!s.bonusSlip).every(s=>s.accumulatorBonus===1.03));
  }
});
test('non-Bonus summarize preserves reserved ticket but does not suppress accumulator or add aside', () => {
  for (const method of ['Total','payout'] as const) {
    for (const summarize of [true,false]) {
      const result = gen({method,summarize});
      assert.ok(result.slips.every(s=>!s.bonusSlip&&!s.events.some(e=>e.bonusMatch)));
      const reserved = result.slips.find(s=>key(s)==='A vs Other A:E1|B vs Other B:E0|C vs Other C:E0');
      assert.equal(reserved?.accumulatorBonus,1.03);
    }
  }
});
test('Bonus remains explicit even when no aside match is available',()=>{
  const result=gen({matches:matches.slice(0,3)});
  assert.equal(result.slips.filter(s=>s.bonusSlip).length,1);
  assert.equal(result.slips.find(s=>s.bonusSlip)?.accumulatorBonus,undefined);
});
test('ineligible subsets are skipped in both comparator modes',()=>{
  const result=gen({matches:[match('low',[1.1,1.2]),...matches],minimumMultiplier:1.6});
  assert.ok(result.slips.every(s=>s.events.every(e=>!e.match.startsWith('low vs'))));
  assert.throws(()=>gen({minimumMultiplier:99}),/minimum multiplier/);
});
test('summarization preserves exactly the original regular outcome coverage',()=>{
  const full=gen(), reduced=gen({summarize:true});
  assert.ok(reduced.slips.length<full.slips.length);
  for(const original of full.slips) {
    const covering=reduced.slips.filter(s=>s.events.filter(e=>!e.bonusMatch).every(e=>original.events.some(o=>o.match===e.match&&o.event===e.event)));
    assert.equal(covering.length,1);
  }
});
test('manual summarization only replaces selected slips and restakes by each mode',()=>{
  for(const method of ['Total','payout','Bonus'] as const){
    const original=gen({method});
    const selected=original.slips.filter(s=>!s.bonusSlip&&s.events.some(e=>e.match.startsWith('A vs')&&e.event==='E0')&&s.events.some(e=>e.match.startsWith('B vs')&&e.event==='E0'));
    assert.equal(selected.length,2);
    const changed=summarizeSelected(original,selected.map(s=>s.index));
    assert.equal(changed.slips.length,original.slips.length-1);
    const untouched=original.slips.filter(s=>!selected.includes(s));
    untouched.forEach(s=>assert.deepEqual(changed.slips.find(n=>n.index===s.index),s));
    const merged=changed.slips.find(s=>!original.slips.some(o=>o.index===s.index))!;
    assert.equal(merged.events.length,2);
    assert.ok(merged.stake>0);
    if(method==='payout') assert.ok(merged.payout>=99.99);
    if(method==='Total') assert.ok(Math.abs(changed.totalStake-req.amount)<0.1);
    assert.equal(changed.manuallyEdited,true);
    assert.equal(changed.totalStake,changed.slips.reduce((n,s)=>n+s.stake,0));
  }
});
test('manual bonus designation shifts the aside event and suppresses accumulator',()=>{
  const original=gen();
  const next=original.slips.find(s=>!s.bonusSlip&&s.events.every(e=>e.multiplier>=1.6))!;
  const changed=markBonusSlip(original,next.index);
  assert.equal(changed.slips.filter(s=>s.bonusSlip).length,1);
  const bonus=changed.slips.find(s=>s.bonusSlip)!;
  assert.equal(bonus.index,next.index);
  assert.equal(bonus.accumulatorBonus,undefined);
  assert.equal(bonus.stake,100);
  assert.equal(bonus.events.filter(e=>e.bonusMatch).length,1);
  assert.ok(changed.slips.find(s=>s.index===original.slips.find(o=>o.bonusSlip)!.index)?.accumulatorBonus===1.03);
});
test('manual no-accumulator bonus can be toggled in non-Bonus modes',()=>{
  const original=gen({method:'payout'});
  const slip=original.slips[0]!;
  const changed=markBonusSlip(original,slip.index);
  const bonus=changed.slips.find(s=>s.index===slip.index)!;
  assert.equal(bonus.bonusSlip,true);
  assert.equal(bonus.accumulatorBonus,undefined);
  const restored=markBonusSlip(changed,slip.index);
  assert.equal(restored.slips.find(s=>s.index===slip.index)?.accumulatorBonus,1.03);
  assert.equal(restored.slips.find(s=>s.index===slip.index)?.multiplier,slip.multiplier);
});
test('add/remove events recomputes odds, stake, payout and protects recorded tickets',()=>{
  const original=gen({method:'payout'});
  const slip=original.slips[0]!;
  const added={match:'Extra match',event:'Home win',multiplier:2};
  const changed=changeSlipEvent(original,slip.index,added,'add');
  assert.equal(changed.slips[0]!.events.length,4);
  assert.ok(changed.slips[0]!.multiplier>slip.multiplier);
  assert.ok(changed.slips[0]!.stake<slip.stake);
  const restored=changeSlipEvent(changed,slip.index,added,'remove');
  assert.equal(restored.slips[0]!.multiplier,slip.multiplier);
  assert.throws(()=>changeSlipEvent(original,slip.index,slip.events[0]!,'add'),/one outcome/);
  const placed={...original,slips:original.slips.map(s=>s===slip?{...s,placed:true}:s)};
  assert.throws(()=>changeSlipEvent(placed,slip.index,added,'add'),/placed slip/);
  assert.throws(()=>markBonusSlip({...original,locked:true},slip.index),/locked/);
  const flow={...original,slips:original.slips.map(s=>s===slip?{...s,flowEntries:[{amount:2,multiplier:3}]}:s)};
  assert.throws(()=>changeSlipEvent(flow,slip.index,added,'add'),/recorded stakes/);
});
test('incomplete selected outcome family and empty tickets are not summarized',()=>{
  const e=(match:string,event:string,multiplier=2)=>({match,event,multiplier});
  const rows=[[e('A','home'),e('B','home')],[e('A','draw'),e('B','home')]];
  assert.deepEqual(summarizeEventRows(rows,[{match:'A',outcomes:['home','draw','away']}]),rows);
  const only=[[e('A','home')],[e('A','away')]];
  assert.deepEqual(summarizeEventRows(only,[{match:'A',outcomes:['home','away']}]),only);
});
test('combined parameter groups never summarize across incompatible policies',()=>{
  const a=gen({method:'Total'}), b=gen({method:'payout'});
  const combined={...a,stakePlans:[{...a.stakePlans![0]!,id:'a'},{...b.stakePlans![0]!,id:'b'}],
    slips:[...a.slips.map(s=>({...s,stakePlanId:'a'})),...b.slips.map(s=>({...s,index:s.index+a.slips.length,stakePlanId:'b'}))]};
  const candidate=(group:string)=>combined.slips.filter(s=>s.stakePlanId===group&&s.events.some(e=>e.match.startsWith('A vs')&&e.event==='E0')&&s.events.some(e=>e.match.startsWith('B vs')&&e.event==='E0'));
  assert.throws(()=>summarizeSelected(combined,[candidate('a')[0]!.index,candidate('b')[1]!.index]),/No complete set/);
  const changed=summarizeSelected(combined,[...candidate('a'),...candidate('b')].map(s=>s.index));
  assert.equal(changed.slips.length,combined.slips.length-2);
  assert.equal(changed.slips.filter(s=>s.stakePlanId==='a').length,a.slips.length-1);
  assert.equal(changed.slips.filter(s=>s.stakePlanId==='b').length,b.slips.length-1);
});
test('legacy single sets recover original method while combined sets need explicit policy',()=>{
  const original=gen();
  const legacy={...original,stakePlans:undefined,slips:original.slips.map(s=>({...s,stakePlanId:undefined,bonusSlip:undefined}))};
  assert.equal(attachLegacyPlan(legacy,req).stakePlans?.[0]?.method,'Bonus');
  assert.ok(!attachLegacyPlan({...legacy,combinedFromCount:2},req).stakePlans);
  assert.ok(attachLegacyPlan({...legacy,combinedFromCount:2},req,true).stakePlans);
});
console.log(`${count} slip-editing test groups passed.`);
