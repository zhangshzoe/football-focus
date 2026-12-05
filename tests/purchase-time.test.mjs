import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizePurchaseTime,purchaseTimeLabel,purchaseTimeSortKey} from '../app/purchase-time.js';
import {makeManualPurchase} from '../app/manual-purchase.js';
import {validateActualPurchase} from '../app/actual-purchases.js';
import {draftFromActualPurchase} from '../app/actual-purchase-copy.js';
const value=()=>makeManualPurchase({id:'12345678-1234-4234-8234-123456789012',entryMode:'manual',date:'2026-11-08',purchasedAt:'2026-11-08',purchasedAtPrecision:'date',multiplier:1,amount:2,legs:[{match:{officialMatchId:'101',matchId:'周日001',salesDate:'2026-11-08',kickoffAt:'2026-11-08T09:00:00Z',home:'主队',away:'客队'},market:'had',picks:[{pick:'胜',odd:1.8}]}]});
test('explicit date precision survives validation and copy without adding a time',()=>{
 const saved=validateActualPurchase(value());assert.equal(saved.purchasedAt,'2026-11-08');assert.equal(saved.purchasedAtPrecision,'date');
 assert.match(purchaseTimeLabel(saved),/2026-11-08（仅记录日期，时分未知）/);
 const draft=draftFromActualPurchase(saved);assert.equal(draft.purchasedAt,saved.purchasedAt);assert.equal(draft.purchasedAtPrecision,'date');
 assert.equal(draft.copiedFrom.purchasedAtPrecision,'date');
 const copy=validateActualPurchase(makeManualPurchase({...draft,id:'12345678-1234-4234-8234-123456789013',entryMode:'manual'}));
 assert.equal(copy.copiedFrom.purchasedAt,'2026-11-08');assert.equal(copy.copiedFrom.purchasedAtPrecision,'date');
});
test('date precision rejects missing, invalid and fabricated timestamps while legacy datetime is unchanged',()=>{
 for(const date of ['','2026-02-30','2026-11-08T00:00:00Z'])assert.throws(()=>normalizePurchaseTime(date,'date'),/购买日期无效/);
 assert.throws(()=>normalizePurchaseTime('2026-11-08'),/购买时间无效/);
 assert.throws(()=>normalizePurchaseTime('2026-11-08T01:00:00Z','unknown'),/精度/);
 const timed={...value(),purchasedAt:'2026-11-08T01:00:00Z'};delete timed.purchasedAtPrecision;
 const saved=validateActualPurchase(timed);assert.equal(saved.purchasedAt,'2026-11-08T01:00:00.000Z');assert.equal(saved.purchasedAtPrecision,undefined);
 assert.doesNotMatch(purchaseTimeLabel(saved),/时分未知/);
});
test('ledger order uses Beijing day for mixed date-only and timestamp records',()=>{
 const records=[{id:'prior',purchasedAt:'2026-11-07',purchasedAtPrecision:'date'},{id:'date',purchasedAt:'2026-11-08',purchasedAtPrecision:'date'},{id:'early',purchasedAt:'2026-11-07T16:30:00Z'},{id:'late',purchasedAt:'2026-11-08T12:00:00Z'}];
 assert.deepEqual(records.sort((a,b)=>purchaseTimeSortKey(b).localeCompare(purchaseTimeSortKey(a))).map(r=>r.id),['late','early','date','prior']);
});
