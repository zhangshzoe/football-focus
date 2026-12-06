import test from 'node:test';
import assert from 'node:assert/strict';
import {splitWaitingResults} from '../app/result-waiting.js';

test('separate future and early match periods without hiding conflicts or inventing results',()=>{
  const day='2026-12-06', start='2026-12-07T00:30:00+08:00';
  const row={salesDate:day,officialMatchId:'1',reason:'source_not_returned'};
  const snapshots=[{date:day,matches:[{officialMatchId:'1',kickoffAt:start}]}];
  const split=(mins,rows=[row])=>splitWaitingResults(rows,snapshots,Date.parse(start)+mins*60000);
  assert.match(split(-1).waiting[0].label,/未到/);
  assert.match(split(100).waiting[0].label,/等待终场/);
  assert.deepEqual(split(105).missing,[row]);
  for(const reason of ['postponed','identity_conflict'])assert.equal(split(1,[{...row,reason}]).missing.length,1);
  snapshots.push({date:day,matches:[{officialMatchId:'1',kickoffAt:'2026-12-06T19:15:00+08:00'}]});
  assert.deepEqual(split(-1).missing,[row]);
});
