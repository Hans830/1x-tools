import 'fake-indexeddb/auto';
import assert from 'node:assert/strict';
import { allRecords, clearSynced, markSynced, putRecord, type LocalRecord } from '../src/localStore';

function row(id: string, day: number, synced = true): LocalRecord {
  const time = new Date(Date.UTC(2026, 0, day)).toISOString();
  return {id, kind:'calculator', payload:id, updatedAt:time, createdAt:time, syncedAt:synced ? time : undefined};
}
const ids = async () => (await allRecords()).map(r => r.id).sort();
const pending = row('pending', 1, false);
await putRecord(pending);
await putRecord(row('old', 2));
await putRecord(row('new', 3));
assert.deepEqual(await ids(), ['new','pending']);
await putRecord({...pending, payload:'edited'});
await markSynced(['pending'], new Date().toISOString(), [pending]);
assert.equal(await clearSynced(), 1);
assert.deepEqual(await ids(), ['pending']);
await putRecord(row('a', 2, false));
await putRecord(row('b', 3, false));
assert.deepEqual(await ids(), ['a','b','pending']);
console.log('PASS: pruning and stale sync acknowledgements protect unsent edits');
