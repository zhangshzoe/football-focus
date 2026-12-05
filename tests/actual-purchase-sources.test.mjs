import test from 'node:test';
import assert from 'node:assert/strict';
import {collectPurchaseSources,loadActualPurchaseResults} from '../app/actual-purchase-sources.js';

test('purchasing includes all modules and batches, deduplicates copies, never imports unavailable plans',()=>{
  const set=id=>({snapshotId:id,date:'2026-10-01',generatedAt:'2026-10-01T09:00:00Z',plans:[{id:'total-double-3',status:'pending',items:[{}]},{id:'daily-best-2',status:'unavailable',items:[]}]});
  const morning=set('morning'), evening=set('evening');
  const rows=collectPurchaseSources({archive:{purchasePlanSnapshots:[{planSet:morning},{planSet:evening}]},locals:[morning]});
  assert.equal(rows.length,2);assert.deepEqual(rows.map(row=>row.sourceId),['morning','evening']);
  assert.ok(rows.every(row=>row.plan.id==='total-double-3'));
});
test('historical results include old purchases and explicit refresh checks corrections while failures retain cache',async()=>{
  const records=[{plan:{items:[{officialMatchId:'1',salesDate:'2026-09-01',kickoffAt:'2026-09-01T12:00:00Z'}]}}];
  const cached=[{officialMatchId:'1',date:'2026-09-01',fullScore:'0:1'}],calls=[];
  const options={now:Date.parse('2026-11-08T10:00:00Z'),fetcher:async url=>{calls.push(url);return {ok:true,json:async()=>({results:[{...cached[0],fullScore:'1:0',status:'corrected'}]})};}};
  await loadActualPurchaseResults(records,cached,options);assert.equal(calls.length,0);
  const fresh=await loadActualPurchaseResults(records,cached,{...options,refresh:true});
  assert.equal(calls.length,1);assert.equal(fresh.results[0].fullScore,'1:0');
  const failed=await loadActualPurchaseResults(records,cached,{...options,refresh:true,fetcher:async()=>{throw Error('unavailable');}});
  assert.deepEqual(failed.results,cached);assert.deepEqual(failed.failedDates,['2026-09-01']);
});
test('overnight matches query both sales date and Shanghai kickoff date',async()=>{
  const dates=[];
  await loadActualPurchaseResults([{source:{date:'2026-11-01'},plan:{items:[{officialMatchId:'10',salesDate:'2026-11-01',kickoffAt:'2026-11-01T20:00:00Z'}]}}],[],{now:Date.parse('2026-11-08T10:00:00Z'),fetcher:async url=>{dates.push(url.split('=')[1]);return {ok:true,json:async()=>({results:[]})};}});
  assert.deepEqual(dates.sort(),['2026-11-01','2026-11-02']);
});
