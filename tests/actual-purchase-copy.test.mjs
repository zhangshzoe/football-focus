import test from 'node:test';
import assert from 'node:assert/strict';
import {draftFromActualPurchase} from '../app/actual-purchase-copy.js';
import {makeManualPurchase} from '../app/manual-purchase.js';
import {validateActualPurchase} from '../app/actual-purchases.js';
const ids=['12345678-1234-4234-8234-123456789012','12345678-1234-4234-8234-123456789013','12345678-1234-4234-8234-123456789014'];
const original=()=>validateActualPurchase(makeManualPurchase({id:ids[0],entryMode:'manual',date:'2026-11-08',purchasedAt:'2026-11-08T01:00:00Z',multiplier:2,amount:4,note:'原票',legs:[{match:{officialMatchId:'000123',matchId:'周日001',salesDate:'2026-11-08',kickoffAt:'2026-11-08T09:00:00Z',home:'主队',away:'客队',handicap:'-1'},market:'hhad',handicap:'+1',picks:[{pick:'让平',odd:3.2}]}]}));
const save=(draft,id)=>validateActualPurchase(makeManualPurchase({...draft,id,entryMode:'manual'}));
test('copy is detached, editable and frozen as a new independent ticket',()=>{
  const record=original(),snapshot=structuredClone(record),draft=draftFromActualPurchase(record);
  assert.equal(draft.legs[0].match.key,'2026-11-08|000123');
  assert.equal(draft.purchasedAt,record.purchasedAt);assert.equal(draft.legs[0].handicap,'1');
  draft.legs[0].picks[0]={pick:'让胜',odd:2.1};draft.note='新票';
  const saved=save(draft,ids[1]);draft.legs[0].picks[0].odd=99;
  assert.deepEqual(record,snapshot);assert.equal(saved.plan.items[0].picks[0].odd,2.1);
  assert.equal(saved.source.sourceKind,'self-selected');assert.equal(saved.source.sourceId,`manual-purchase-${ids[1]}`);
  assert.equal(saved.copiedFrom.recordId,ids[0]);assert.deepEqual(saved.originalPlan,saved.plan);
});
test('copy of a copy retains bounded root provenance and immediate parent identity',()=>{
  const root=original(),second=save(draftFromActualPurchase(root),ids[1]),third=save(draftFromActualPurchase(second),ids[2]);
  assert.equal(third.copiedFrom.recordId,ids[1]);assert.deepEqual(third.copiedFrom.source,root.source);
  assert.deepEqual(Object.keys(third.copiedFrom).sort(),['purchasedAt','recordId','source']);
});
test('settlement and legacy fields never enter editable draft',()=>{
  const record=original(),item=record.plan.items[0];
  item.result='胜';item.unread=true;item.settlementState='won';item.picks[0].settlementOdd=99;
  item.resultIdentityPending=true;
  item.pick=item.picks[0].pick;item.odd=item.picks[0].odd;delete item.picks;
  record.source.result='secret';record.settlement={status:'won'};
  const draft=draftFromActualPurchase(record),encoded=JSON.stringify(draft);
  for(const key of ['settlement','unread','secret'])assert.equal(encoded.includes(key),false);
  assert.deepEqual(draft.legs[0].picks,[{pick:'让平',odd:3.2}]);
  assert.equal(draft.legs[0].match.resultIdentityPending,true);
});
test('lineage rejects reused IDs, broken timestamps, sources and recommendation records',()=>{
  const record=original(),copy=save(draftFromActualPurchase(record),ids[1]);
  for(const change of [{recordId:ids[1]},{purchasedAt:'bad'},{source:{...copy.copiedFrom.source,sourceKind:'unknown'}}])assert.throws(()=>validateActualPurchase({...copy,copiedFrom:{...copy.copiedFrom,...change}}),/复制来源/);
  assert.throws(()=>validateActualPurchase({...copy,entryMode:'recommendation'}),/复制来源/);
  const dirty=structuredClone(copy);dirty.copiedFrom.source.nested={secret:true};dirty.copiedFrom.nested={secret:true};
  assert.deepEqual(validateActualPurchase(dirty).copiedFrom,copy.copiedFrom);
});
