import assert from 'node:assert/strict';
import { FormulaEvaluator } from '../src/formula/FormulaEvaluator';
import { generateSlipSet } from '../src/domain';
import { refreshFilterOutput, markBonusSlip } from '../src/slipEdits';
import { mergeIdenticalSlips } from '../src/combineSlips';
import type { SlipRequest } from '../src/api';

const sample = {slips:[6,5,7].map((events,i) => ({
  events:Array(events).fill({}), stake:[4,3,7][i]!, payout:28, multiplier:4
}))};
const run = (source:string) => new FormulaEvaluator(source).evaluate(sample);
const expression = `longSlips = set.slips.filter(events > 5)
highlight(longSlips);
slip = set.slips.maxBy(stake)
highlight(slip, rgb(255, 128, 0));`;
assert.deepEqual([...run(expression).colors], [[0,'#2563eb'],[2,'#ff8000']]);
assert.equal(run(expression + '\nreturn set.profit').score,14);
assert.equal(run('highlight(set.slips.minBy(stake), "#ABC")').colors.get(1),'#aabbcc');
assert.equal(run('highlight(set.slips,"rgb(2, 100, 8)")').colors.get(2),'#026408');
assert.equal(run('highlight(set.slips.maxBy(payout))').colors.size,1);
console.log('PASS: single and multiple highlights, RGB, hex, overlap and ranking');
const missing = 'x=set.slips.filter(events>9).minBy(stake); highlight(x); highlight(set.slips.filter(events>9));';
assert.deepEqual(run(missing+'return 12'),{score:12,colors:new Map()});
assert.equal(run(missing+'return x.stake').score,null);
for (const invalid of ['highlight(1)','highlight(set)','highlight()','highlight(set.slips, "red;display:none")',
  'highlight(set.slips,rgb(256,0,0))','highlight(set.slips,"#deadbeef")','highlight(set.slips, "#123", 4)',
  'highlight(set.slips.maxBy(stake).selections)','return 1; highlight(set.slips)','x = set.slips']) {
  assert.throws(()=> new FormulaEvaluator(invalid), invalid);
}
console.log('PASS: missing targets, invalid calls and unsafe colors');
const request:SlipRequest = {method:'Total',amount:200,minimumMultiplier:1.5,summarize:false,
  numberOfEventPerSlip:2,matches:[1,2,3].map(i=>({id:String(i),home:'H'+i,away:'A'+i,
  events:[{name:'Home win',multiplier:1.5+i/5},{name:'Draw',multiplier:3}]}))};
const plain=generateSlipSet(request,'a');
const visual=generateSlipSet({...request,rankingFormula:{version:1,direction:'min',
  expression:'highlight(set.slips.maxBy(stake)); highlight(set.slips.filter(slip.bonusSlip), "#f00")'}},'b');
assert.deepEqual(visual.slips.map(({highlightColor,...slip})=>slip),plain.slips);
assert.equal(visual.filterOutput?.visualOnly,true);
assert.equal(visual.slips.filter(s=>s.highlightColor).length,1);
const saved=JSON.parse(JSON.stringify(visual));
assert.deepEqual(refreshFilterOutput(saved).slips,visual.slips);
const edited=markBonusSlip(visual,visual.slips[1]!.index);
assert.equal(edited.slips[1]?.highlightColor,'#ff0000');
const updated=refreshFilterOutput({...visual,slips:visual.slips.map((s,i)=>({...s,stake:i+1}))});
assert.equal(updated.slips.at(-1)?.highlightColor,'#2563eb');
assert.equal(updated.slips.filter(s=>s.highlightColor).length,1);
const merged=mergeIdenticalSlips([plain.slips[1]!,{...plain.slips[1]!,highlightColor:'#ff0000'}]);
assert.equal(merged.slips[0]?.highlightColor,'#ff0000');
console.log('PASS: default generation, save/load, editing, re-highlighting and merging');
