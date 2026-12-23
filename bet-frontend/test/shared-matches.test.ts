import assert from 'node:assert/strict';
import { matchKey, uniqueMatches, refreshRequest } from '../src/sharedMatches';
import type { MatchInput, SlipRequest } from '../src/api';

const a: MatchInput = { id:'a', home:'X', away:'Z', events:[{name:'Home win', multiplier:2}] };
const b = {...a, id:'b', home:' x ', setAside:true};
const reverse = {...a, id:'c', home:'Z', away:'X', selectedForSlip:false};
assert.deepEqual(uniqueMatches([a,b,reverse]), [b,reverse]);
const request: SlipRequest = {matches:[b,reverse], method:'Total', amount:20, minimumMultiplier:1.2,
  numberOfEventPerSlip:1, summarize:false};
const updated = refreshRequest(request, {
  [matchKey(a)]:{events:[{name:'Home win',multiplier:3},{name:'Draw',multiplier:4}]}
});
assert.deepEqual(updated.matches, [{...b, events:[{name:'Home win',multiplier:3}], multiplierText:undefined}]);
assert.equal(updated.amount,20);
assert.equal(b.events[0]?.multiplier,2);
console.log('PASS: shared odds preserve selections, settings and original data');
