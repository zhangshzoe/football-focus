import test from 'node:test';
import assert from 'node:assert/strict';
import {collectManualMatches,matchTicketLeg,makeManualPurchase} from '../app/manual-purchase.js';
import {validateActualPurchase,settleActualPurchase} from '../app/actual-purchases.js';
const match=(id,code,date='2026-11-08')=>({officialMatchId:id,matchId:code,salesDate:date,matchDate:date,kickoffAt:`${date}T09:00:00Z`,home:`主队${id}`,away:'客队',handicap:'-1'});
test('catalog uses actual IDs and sales dates; OCR never resolves ambiguous codes',()=>{
  const a=match('101','周日001'),b=match('102','周日001'),older=match('101','周日001','2026-11-01');
  const rows=collectManualMatches({official:[a,b,older,{...a,isMock:true}]});
  assert.equal(rows.length,3);assert.equal(matchTicketLeg({matchCode:'周日001'},rows,'2026-11-08'),null);
  assert.equal(matchTicketLeg({matchCode:'周日001'},rows,'2026-11-01').officialMatchId,'101');
  assert.equal(matchTicketLeg({matchCode:'周日001',home:'错误球队'},rows,'2026-11-01'),null);
});

test('confirmed photographed handicap is frozen and settles using that line',()=>{
  const input={id:'12345678-1234-4234-8234-123456789012',entryMode:'screenshot',date:'2026-11-08',purchasedAt:'2026-11-08T01:00:00Z',multiplier:50,amount:100,legs:[{match:match('101','周日001'),market:'hhad',handicap:'+1',picks:[{pick:'让平',odd:3.2}]}]};
  const record=validateActualPurchase(makeManualPurchase(input));assert.equal(record.plan.items[0].handicap,'1');
  assert.equal(record.plan.items[0].handicapSource,'ticket-confirmed');
  const evidence={officialMatchId:'101',date:'2026-11-08',fullScore:'0:1',handicap:'-1',hhadResult:'负'};
  assert.equal(settleActualPurchase(record,[evidence]).actualReturn,320);
  assert.equal(settleActualPurchase(record,[{...evidence,fullScore:''}]).actualReturn,null,'mismatched upstream line cannot settle ticket');
  assert.equal(settleActualPurchase(record,[{...evidence,fullScore:'',handicap:'+1',hhadResult:'平'}]).actualReturn,320);
});
test('manual purchase locks verified identities and whole-ticket amount; confirmed one-leg loss settles ticket',()=>{
  const make=()=>({id:'12345678-1234-4234-8234-123456789012',entryMode:'manual',date:'2026-11-08',purchasedAt:'2026-11-08T01:00:00Z',multiplier:10,amount:'40',legs:[{match:match('101','周日001'),market:'had',picks:[{pick:'胜',odd:2},{pick:'平',odd:3}]},{match:match('102','周日002'),market:'halfFull',picks:[{pick:'胜胜',odd:2.5}]}]});
  const input=make(), record=validateActualPurchase(makeManualPurchase(input));
  assert.equal(record.stake,40);assert.equal(record.entryMode,'manual');assert.equal(record.source.sourceKind,'self-selected');
  assert.equal(record.plan.id,'manual-ticket');
  input.legs[0].picks[0].odd=99;assert.equal(record.plan.items[0].picks[0].odd,2);
  assert.equal(settleActualPurchase(record,[{officialMatchId:'101',date:'2026-11-08',hadResult:'负',fullScore:'0:1'}]).actualReturn,0);
  assert.throws(()=>makeManualPurchase({...make(),amount:100}),/票面金额/);
  const missing=make();missing.legs[0].match=null;assert.throws(()=>makeManualPurchase(missing),/匹配/);
  const wrongDay=make();wrongDay.date='2026-11-09';assert.throws(()=>makeManualPurchase(wrongDay),/匹配/);
  const dup=make();dup.legs[1].match=dup.legs[0].match;assert.throws(()=>makeManualPurchase(dup),/重复/);
  const photo=make();photo.entryMode='screenshot';photo.legs=[{match:{...match('101','周日001'),handicap:'-1'},market:'hhad',picks:[{pick:'让平',odd:3}]}];photo.amount='20';
  assert.throws(()=>makeManualPurchase(photo),/票面让球/,'an unread photo handicap cannot inherit the catalog line');
  photo.legs[0].handicap='+1';assert.equal(makeManualPurchase(photo).plan.items[0].handicap,'1');
});
