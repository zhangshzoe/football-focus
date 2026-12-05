import test from 'node:test';
import assert from 'node:assert/strict';
import {basketballWinningCode,settleBasketballRecord} from '../app/basketball/settlement.js';
import {BASKETBALL_RESULTS_URL,verifyBasketballResult} from '../app/basketball/results.js';
const provenance={sourceUrl:BASKETBALL_RESULTS_URL,fetchedAt:'2026-11-29T12:00:00+08:00'};
function match(id,key='mnl',line=null){
  const options=key==='wnm'?[{code:'w1',label:'主胜1-5',odd:4},{code:'w2',label:'主胜6-10',odd:5}]:[{code:'h',label:'主胜或大',odd:2},{code:key==='hilo'?'l':'a',label:'客胜或小',odd:3}];
  return {id,matchNum:`周六30${id}`,salesDate:'2026-11-28',kickoffAt:'2026-11-29T08:00:00+08:00',league:'美职篮',home:`主队${id}`,away:`客队${id}`,homeTeamId:`1${id}`,awayTeamId:`2${id}`,markets:{[key]:{key,line,options}}};
}
function record(key='mnl',line=null,multi=false){
  const matches=[match('1',key,line),match('2',key,line)];
  const legs=matches.map(m=>({matchId:m.id,matchNum:m.matchNum,home:m.home,away:m.away,kickoffAt:m.kickoffAt,marketKey:key,line,options:structuredClone(multi?m.markets[key].options:m.markets[key].options.slice(0,1))}));
  return {recordId:'basketball-2026-11-28-1700',status:'recorded',snapshot:{sport:'basketball',matches},plans:[{id:key,baseStake:multi?8:2,legs}]};
}
function result(match,homeScore=115,awayScore=110,voided=false){return verifyBasketballResult(match,[{matchId:Number(match.id),matchNumStr:match.matchNum,matchDate:match.salesDate,leagueNameAbbr:match.league,homeTeam:match.home,awayTeam:match.away,status:voided?0:2,finalScore:voided?'取消':`${awayScore}-${homeScore}`,mnl:{resultStatus:'',combinationDesc:homeScore>awayScore?'主胜':'客胜'}}],provenance);}
test('four markets use final including overtime, signed saved handicap, saved total and all margin boundaries',()=>{
  assert.equal(basketballWinningCode('mnl',null,115,110),'h');assert.equal(basketballWinningCode('mnl',null,110,115),'a');
  assert.equal(basketballWinningCode('hdc',-5.5,115,110),'a');assert.equal(basketballWinningCode('hdc',5.5,110,115),'h');assert.equal(basketballWinningCode('hdc',-4.5,115,110),'h');
  assert.equal(basketballWinningCode('hilo',224.5,115,110),'h');assert.equal(basketballWinningCode('hilo',225.5,115,110),'l');
  for(const [difference,bucket] of [[1,1],[5,1],[6,2],[10,2],[11,3],[15,3],[16,4],[20,4],[21,5],[25,5],[26,6],[70,6]]){
    assert.equal(basketballWinningCode('wnm',null,100+difference,100),`w${bucket}`);assert.equal(basketballWinningCode('wnm',null,100,100+difference),`l${bucket}`);
  }
  assert.equal(basketballWinningCode('hdc',5,110,115),null);assert.equal(basketballWinningCode('mnl',null,110,110),null);
});
test('pending does not count as a loss, but one known missed leg settles lost immediately',()=>{
  const r=record(),before=structuredClone(r),[first,second]=r.snapshot.matches;
  let plan=settleBasketballRecord(r,[]).plans[0];assert.equal(plan.status,'pending');assert.equal(plan.returnAmount,null);assert.equal(plan.profit,null);
  plan=settleBasketballRecord(r,[result(first,110,115)]).plans[0];assert.equal(plan.status,'lost');assert.equal(plan.returnAmount,0);assert.equal(plan.profit,-2);assert.equal(plan.legs[1].status,'pending');
  plan=settleBasketballRecord(r,[result(first),result(second)]).plans[0];assert.equal(plan.status,'won');assert.equal(plan.returnAmount,8);assert.equal(plan.profit,6);assert.deepEqual(r,before);
});
test('multi-select tickets expand original two-yuan bets and use saved odds, never result odds',()=>{
  const r=record('wnm',null,true),results=r.snapshot.matches.map(m=>({...result(m),winOdds:9999}));
  const plan=settleBasketballRecord(r,results).plans[0];assert.equal(plan.stake,8);assert.equal(plan.status,'won');assert.equal(plan.returnAmount,32);assert.equal(plan.profit,24);
  const hdc=record('hdc',-5.5),hdcPlan=settleBasketballRecord(hdc,hdc.snapshot.matches.map(m=>result(m))).plans[0];assert.equal(hdcPlan.status,'lost');assert.equal(hdcPlan.returnAmount,0);
});
test('official void uses SP1 for every original selection; all void returns the entire stake',()=>{
  const r=record('wnm',null,true),[first,second]=r.snapshot.matches;
  const one=settleBasketballRecord(r,[result(first,0,0,true),result(second)]).plans[0];assert.equal(one.status,'won');assert.equal(one.returnAmount,16);assert.equal(one.profit,8);
  const all=settleBasketballRecord(r,[result(first,0,0,true),result(second,0,0,true)]).plans[0];assert.equal(all.status,'void');assert.equal(all.returnAmount,8);assert.equal(all.profit,0);
});
test('tampered leg, result identity, unclear source or duplicate result stays conflict',()=>{
  const original=record(),results=original.snapshot.matches.map(m=>result(m));
  for(const mutate of [r=>r.plans[0].legs[0].home='other',r=>r.plans[0].legs[0].options[0].odd=99,r=>r.plans[0].legs[0].line=3.5,r=>r.snapshot.matches.push({...r.snapshot.matches[0]})]){
    const r=structuredClone(original);mutate(r);const plan=settleBasketballRecord(r,results).plans[0];assert.equal(plan.status,'conflict');assert.equal(plan.returnAmount,null);
  }
  for(const change of [{home:'other'},{salesDate:'2026-12-01'},{sourceUrl:'https://unknown.example/'},{outcome:'void',officialStatus:'2',officialFinalScore:'115-110'}])assert.equal(settleBasketballRecord(original,[{...results[0],...change},results[1]]).plans[0].status,'conflict');
  assert.equal(settleBasketballRecord(original,[...results,{...results[0],homeScore:999}]).plans[0].status,'conflict');
});
