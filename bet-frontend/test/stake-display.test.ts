import assert from 'node:assert/strict';
import { stakeCopy, stakeText } from '../src/stakeDisplay';
const values = new Map<string,string>();
Object.defineProperty(globalThis, 'localStorage', {configurable:true, value:{
  getItem:(key:string) => values.get(key) ?? null
}});
const stake = 1251.234567;
assert.equal(stakeCopy(stake),'1251.23');
values.set('bet:stake-exponent:anonymous','2');
assert.equal(stakeCopy(stake),'1300');
assert.equal(stakeText(stake), (1300).toLocaleString());
values.set('bet:active-account','other');
assert.equal(stakeCopy(stake),'1251.23');
values.set('bet:stake-exponent:other','-6');
assert.equal(stakeCopy(stake),'1251.234567');
console.log('PASS: stake precision, copy format and account isolation');
