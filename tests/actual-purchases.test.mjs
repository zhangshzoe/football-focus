import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import { validateActualPurchase, settleActualPurchase } from '../app/actual-purchases.js';
export const fixture = () => {
  const plan={id:'had-safe-2',status:'pending',items:['1','2'].map(officialMatchId=>({officialMatchId,salesDate:'2026-11-01',market:'had',picks:[{pick:'胜',odd:2},{pick:'平',odd:3}]}))};
  return {id:'12345678-1234-4234-8234-123456789012',purchasedAt:'2026-11-01T01:00:00Z',note:'',source:{sourceId:'batch-1',sourceKind:'archive',batch:'1700',capturedAt:'2026-11-01T00:00:00Z',date:'2026-11-01',planId:plan.id,planTitle:'test'},originalPlan:structuredClone(plan),plan,multiplier:3,stake:24};
};
const result=(id,more={})=>({officialMatchId:id,date:'2026-11-01',fullScore:'1:0',...more});
test('locks actual odds, validates immutable selections and amounts',()=>{
  const r=fixture();r.plan.items[0].picks[0].odd=2.5;
  assert.equal(settleActualPurchase(r,[result('1'),result('2')]).actualReturn,30);
  assert.equal(r.originalPlan.items[0].picks[0].odd,2);
  for(const change of [r=>r.multiplier=1.5,r=>r.stake=25,r=>r.plan.items[0].picks[0].pick='负',r=>r.plan.items[0].picks[0].odd=Infinity,r=>r.originalPlan.items[1].officialMatchId='1']){const bad=fixture();change(bad);assert.throws(()=>validateActualPurchase(bad));}
});
test('pending unknown, early loss, void confirmation and full refund',()=>{
  const r=fixture();assert.equal(settleActualPurchase(r,[]).actualReturn,null);
  assert.equal(settleActualPurchase(r,[result('1',{fullScore:'0:1'})]).actualReturn,0);
  assert.equal(settleActualPurchase(r,[result('1',{status:'void'}),result('2')]).actualReturn,null);
  const cancelled=id=>result(id,{status:'void',voidRule:'odds_one'});
  assert.equal(settleActualPurchase(r,[cancelled('1'),cancelled('2')]).actualReturn,24);
  assert.equal(settleActualPurchase(r,[cancelled('1'),cancelled('2')]).status,'refunded');
  assert.equal(settleActualPurchase(r,[cancelled('1'),result('2')]).actualReturn,24);
});
test('identity quarantine, invalid outcomes and unsafe returns stay pending',()=>{
  const r=fixture(),results=[result('1'),result('2')];
  assert.equal(settleActualPurchase(r,results,{pendingIds:['1']}).actualReturn,null);
  assert.equal(r.plan.items[0].resultIdentityPending,undefined);
  assert.equal(settleActualPurchase(r,[result('1',{fullScore:'',hadResult:'garbage'}),result('2')]).actualReturn,null);
  for(const p of [r.plan,r.originalPlan])p.items[0].market='hhad';
  for(const p of [r.plan,r.originalPlan])p.items[0].picks=[{pick:'让胜',odd:2},{pick:'让平',odd:3}];
  assert.equal(settleActualPurchase(r,[result('1',{hhadResult:'garbage胜'}),result('2')]).actualReturn,null);
  const huge=fixture();huge.plan.items[0].picks[0].odd=1e300;
  const settled=settleActualPurchase(huge,results);
  assert.equal(settled.status,'amount_pending');assert.equal(settled.actualReturn,null);assert.equal(settled.simulatedReturn,null);
  const boundary=fixture();boundary.plan.items[0].picks[0].odd=1e13;boundary.multiplier=100;boundary.stake=800;
  assert.equal(settleActualPurchase(boundary,results).status,'amount_pending');
});
test('immutable-form ticket and legacy selections normalize without losing choices',async()=>{
  const snapshot={planSet:{plans:[{...fixture().originalPlan,title:'合成不可变票面'}]}};
  const original=snapshot.planSet.plans.find(p=>p.status !== 'unavailable');
  const r=fixture();r.originalPlan=structuredClone(original);r.plan=structuredClone(original);r.source.planId=original.id;r.source.planTitle=original.title;r.stake=2*original.items.reduce((n,i)=>n*i.picks.length,1)*r.multiplier;
  r.plan.items[0].picks[0].odd=2.17;
  assert.equal(validateActualPurchase(r).plan.items[0].picks[0].odd,2.17);
  const legacy=fixture();for(const p of [legacy.plan,legacy.originalPlan])for(const item of p.items){item.pick='胜';item.odd=2;delete item.picks;}
  legacy.stake=6;legacy.plan.items[0].picks=[{pick:'胜',odd:2.5}];
  assert.equal(validateActualPurchase(legacy).originalPlan.items[0].picks[0].odd,2);
  assert.equal(settleActualPurchase(legacy,[result('1'),result('2')]).actualReturn,30);
});
test('invalid score stays pending, half/full needs fields, corrected results re-evaluate',()=>{
  const r=fixture();r.originalPlan.items[0].market=r.plan.items[0].market='score';
  for(const p of [r.plan,r.originalPlan])p.items[0].picks=[{pick:'1:0',odd:2},{pick:'0:0',odd:3}];
  assert.equal(settleActualPurchase(r,[result('1',{scoreResult:'garbage',fullScore:''}),result('2')]).actualReturn,null);
  r.plan.status=r.originalPlan.status='lost';
  assert.equal(settleActualPurchase(r,[result('1',{status:'corrected'}),result('2')]).actualReturn,24);
  for(const p of [r.plan,r.originalPlan]){p.items[0].market='halfFull';p.items[0].picks=[{pick:'胜胜',odd:2},{pick:'平胜',odd:3}];}
  assert.equal(settleActualPurchase(r,[result('1'),result('2')]).actualReturn,null);
  assert.equal(settleActualPurchase(r,[result('1',{halfFullResult:'胜胜'}),result('2')]).actualReturn,24);
});
