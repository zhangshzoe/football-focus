import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {DatabaseSync} from 'node:sqlite';
import {ActualPurchaseSettlementStore} from '../app/actual-purchase-store.js';
import {settleActualPurchasesDue,actualPurchasesSettlementStatus} from '../app/actual-purchase-settlement.js';
import {validateActualPurchase,settleActualPurchase} from '../app/actual-purchases.js';
import {fixture} from './actual-purchases.test.mjs';
const NOW=Date.parse('2026-11-09T02:00:00Z');
async function setup(){const sqlite=new DatabaseSync(':memory:');for(const file of ['0008_majestic_prism.sql','0009_peaceful_warpath.sql'])sqlite.exec(await readFile(new URL('../drizzle/'+file,import.meta.url),'utf8'));const db={prepare(sql){return {bind(...args){return {async all(){return {results:sqlite.prepare(sql).all(...args)};},async run(){return sqlite.prepare(sql).run(...args);}};}};}};return {sqlite,store:new ActualPurchaseSettlementStore(db)};}
function ticket(index=1,date='2026-11-01'){
  const r=fixture();r.id=`12345678-1234-4234-8234-${String(index).padStart(12,'0')}`;
  r.originalPlan.items.forEach(item=>Object.assign(item,{salesDate:date,kickoffAt:date+'T12:00:00Z',home:'主队'+item.officialMatchId,away:'客队'+item.officialMatchId}));r.plan=structuredClone(r.originalPlan);return r;
}
function insert(sqlite,user,r){sqlite.prepare('INSERT INTO actual_purchases(user_id,id,purchased_at,payload_json,created_at) VALUES(?,?,?,?,?)').run(user,r.id,r.purchasedAt,JSON.stringify(r),r.purchasedAt);}
const results=(date,score='1:0')=>({results:['1','2'].map(id=>({officialMatchId:id,date,home:'主队'+id,away:'客队'+id,fullScore:score}))});
test('private persistent settlement, ack/version, correction and failure preservation',async()=>{
  const {sqlite,store}=await setup();try{
    const r=ticket();insert(sqlite,'alice',r);insert(sqlite,'bob',r);
    let summary=await settleActualPurchasesDue(store,'alice',{now:NOW,fetchResults:async date=>results(date)});assert.equal(summary.updated,1);
    const first=await store.get('alice',r.id);assert.equal(first.actualReturn,24);assert.equal(first.unread,true);assert.equal(await store.get('bob',r.id),null);
    assert.equal(await store.ack('alice',r.id,first.version),true);assert.equal((await store.get('alice',r.id)).unread,false);
    summary=await settleActualPurchasesDue(store,'alice',{now:NOW,fetchResults:async()=>{throw new Error('should use cache');}});assert.equal(summary.updated,0);assert.equal((await store.get('alice',r.id)).unread,false);
    await settleActualPurchasesDue(store,'alice',{now:NOW+3600001,fetchResults:async()=>{throw new Error('source failed');}});assert.equal((await store.get('alice',r.id)).actualReturn,24);
    await settleActualPurchasesDue(store,'alice',{now:NOW+7200002,fetchResults:async date=>results(date,'0:1')});assert.equal((await store.get('alice',r.id)).actualReturn,0);assert.equal((await store.get('alice',r.id)).unread,true);
    await settleActualPurchasesDue(store,'alice',{now:NOW+10800003,fetchResults:async date=>results(date)});const corrected=await store.get('alice',r.id);assert.equal(corrected.unread,true);assert.equal(await store.ack('alice',r.id,first.version),false);
    assert.equal((await actualPurchasesSettlementStatus(store,'bob')).settled,0);
  }finally{sqlite.close();}
});
test('three-date bound rotates failures, advances 25-ticket pages and never starves later dates',async()=>{
  const {sqlite,store}=await setup();try{
    for(let i=1;i<=27;i++)insert(sqlite,'a',ticket(i,`2026-11-0${1+(i%5)}`));
    const calls=[];const fetchResults=async date=>{calls.push(date);if(date==='2026-11-01')throw new Error('failed');return results(date);};
    const first=await settleActualPurchasesDue(store,'a',{now:NOW,fetchResults});assert.equal(calls.length,3);assert.ok(first.nextCursor);assert.ok(first.deferred);assert.equal(first.nextRun,true);
    const failed=await store.get('a',ticket(5).id);assert.equal(failed.sourceStatus,'failed');assert.equal(failed.checkedAt,null);assert.ok(failed.lastAttemptAt);
    const second=await settleActualPurchasesDue(store,'a',{cursor:first.nextCursor,now:NOW,fetchResults});assert.equal(second.nextCursor,null);
    const third=await settleActualPurchasesDue(store,'a',{now:NOW+1,fetchResults});assert.equal(third.nextCursor,first.nextCursor);
    assert.equal(new Set(calls).size,5);assert.equal(calls.filter(date=>date==='2026-11-01').length,1);
    assert.equal((await store.get('a',ticket(4).id)).actualReturn,24);
  }finally{sqlite.close();}
});
test('next-day eligibility and strict result identity',async()=>{
  const {sqlite,store}=await setup();try{
    const r=ticket();r.purchasedAt='2026-11-09T00:00:00Z';insert(sqlite,'a',r);
    assert.equal((await settleActualPurchasesDue(store,'a',{now:NOW,fetchResults:async d=>results(d)})).checked,0);
    await settleActualPurchasesDue(store,'a',{now:NOW,manual:true,fetchResults:async date=>({results:results(date).results.map(row=>({...row,home:'错误球队'}))})});assert.equal((await store.get('a',r.id)).actualReturn,null);

  }finally{sqlite.close();}
});
test('manual and screenshot freeze legitimate single/N-to-one ticket shapes',()=>{
  for(const entryMode of ['manual','screenshot']){
    const r=ticket();r.entryMode=entryMode;r.source={...r.source,sourceId:'manual-purchase-'+r.id,sourceKind:entryMode==='manual'?'self-selected':'screenshot',batch:entryMode==='manual'?'自选录入':'截图录入',planId:'manual-ticket'};
    r.plan.id=r.originalPlan.id='manual-ticket';r.plan.passName=r.originalPlan.passName='2串1';assert.equal(validateActualPurchase(r).entryMode,entryMode);
    r.plan.items[0].picks[0].odd=9;assert.throws(()=>validateActualPurchase(r));r.originalPlan=structuredClone(r.plan);r.plan.passName=r.originalPlan.passName='2串3';assert.throws(()=>validateActualPurchase(r));
  }
});
test('manual handicap needs a frozen known line, never derives handicap result from score',()=>{
  const r=ticket();r.entryMode='manual';Object.assign(r.source,{sourceId:'manual-purchase-'+r.id,sourceKind:'self-selected',batch:'自选录入',planId:'manual-ticket'});
  for(const plan of [r.plan,r.originalPlan]){plan.id='manual-ticket';plan.items[0].market='hhad';plan.items[0].picks=[{pick:'让胜',odd:2},{pick:'让平',odd:3}];}
  assert.throws(()=>validateActualPurchase(r),/盘口/);
  for(const plan of [r.plan,r.originalPlan])plan.items[0].handicap=-1;
  assert.equal(settleActualPurchase(r,results('2026-11-01').results).actualReturn,null);
  const official=results('2026-11-01').results;official[0].hhadResult='胜';
  assert.equal(settleActualPurchase(r,official).actualReturn,24);
  r.plan.items[0].handicap=1;assert.throws(()=>validateActualPurchase(r),/冻结/);
});
