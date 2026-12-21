import {describe, expect, it} from 'vitest';
import {matchKey, uniqueMatches, refreshRequest} from '../src/sharedMatches';
import type {MatchInput, SlipRequest} from '../src/api';
const a: MatchInput = {id:'a',home:'X',away:'Z',events:[{name:'Home win',multiplier:2}]};
const b = {...a,id:'b',setAside:true};
const request: SlipRequest = {matches:[b],method:'Total',amount:20,minimumMultiplier:1.2,numberOfEventPerSlip:1,summarize:false};
describe('shared match odds', () => {
    it('deduplicates independently created fixtures', () => expect(uniqueMatches([a,b])).toHaveLength(1));
    it('refreshes odds while preserving constituent settings', () => {
        const refreshed = refreshRequest(request,{[matchKey(a)]:{events:[{name:'Home win',multiplier:3},{name:'Draw',multiplier:4}]}});
        expect(refreshed.matches[0]?.events).toEqual([{name:'Home win',multiplier:3}]);
        expect(refreshed.matches[0]?.setAside).toBe(true);
        expect(refreshed.amount).toBe(20);
    });
});
