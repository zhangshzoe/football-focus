import test from 'node:test';
import assert from 'node:assert/strict';
import {BASKETBALL_RESULTS_URL,parseBasketballResultsPage,verifyBasketballResult,fetchBasketballResults} from '../app/basketball/results.js';
// Synthetic fixtures of fields verified in the official public renderer, NOT a
// claimed capture of the currently blocked official JSON endpoint.
const match=()=>({id:'123',matchNum:'周六301',salesDate:'2026-11-28',kickoffAt:'2026-11-29T08:00:00+08:00',league:'美职篮',home:'奇才',away:'凯尔特人',homeTeamId:'30',awayTeamId:'16',homeTeamAbbName:'奇才',homeTeamAllName:'华盛顿奇才',awayTeamAbbName:'凯尔特人',awayTeamAllName:'波士顿凯尔特人'});
const row=()=>({matchId:123,matchDate:'2026-11-28',matchNumStr:'周六301',leagueNameAbbr:'美职篮',homeTeam:'奇才',allHomeTeam:'华盛顿奇才',awayTeam:'凯尔特人',allAwayTeam:'波士顿凯尔特人',status:2,finalScore:'110-115',mnl:{resultStatus:'',combinationDesc:'主胜',winOdds:'1.50'},wnm:{resultStatus:'',combinationDesc:'主胜1-5',winOdds:'4.20'}});
const provenance={sourceUrl:BASKETBALL_RESULTS_URL,fetchedAt:'2026-11-29T12:00:00+08:00'};
const payload=(rows=[row()],pages=1)=>({errorCode:'0',value:{matchResult:rows,pages,lastUpdateTime:'2026-11-29 12:00:00'}});
test('official page nesting and AWAY-HOME final score require published outcome cross-check',()=>{
  assert.equal(parseBasketballResultsPage(payload()).rows.length,1);
  const result=verifyBasketballResult(match(),[row()],provenance);
  assert.equal(result.status,'verified');assert.equal(result.outcome,'final');assert.equal(result.homeScore,115);assert.equal(result.awayScore,110);assert.equal(result.matchDate,'2026-11-28');
  assert.equal(verifyBasketballResult(match(),[{...row(),finalScore:'115-110'}],provenance).status,'conflict');
});
test('wrong identity, date, league, reversed teams and conflicting rows are quarantined',()=>{
  for(const change of [{matchNumStr:'周六302'},{matchDate:'2026-12-01'},{leagueNameAbbr:'欧篮联'},{homeTeam:'凯尔特人',allHomeTeam:'波士顿凯尔特人',awayTeam:'奇才',allAwayTeam:'华盛顿奇才'},{homeTeamId:99}])assert.equal(verifyBasketballResult(match(),[{...row(),...change}],provenance).status,'conflict');
  assert.equal(verifyBasketballResult(match(),[row(),{...row(),finalScore:'111-115'}],provenance).status,'conflict');
  assert.equal(verifyBasketballResult(match(),[{...row(),matchId:999}],provenance).status,'pending');
});
test('pending, suspended and unknown states never become losses; cancellation requires explicit official evidence',()=>{
  for(const status of [1,3])assert.equal(verifyBasketballResult(match(),[{...row(),status}],provenance).status,'pending');
  assert.equal(verifyBasketballResult(match(),[{...row(),status:9}],provenance).status,'conflict');
  const cancel=verifyBasketballResult(match(),[{...row(),status:0,finalScore:'取消'}],provenance);assert.equal(cancel.status,'verified');assert.equal(cancel.outcome,'void');
  assert.equal(verifyBasketballResult(match(),[{...row(),status:0}],provenance).status,'conflict');
  assert.equal(verifyBasketballResult(match(),[{...row(),status:1,finalScore:'无效场次'}],provenance).status,'conflict');
  assert.equal(verifyBasketballResult(match(),[{...row(),finalScore:'',mnl:{},wnm:{}}],provenance).status,'pending');
  assert.equal(verifyBasketballResult(match(),[{...row(),mnl:{},wnm:{}}],provenance).status,'pending');
});
test('source pagination is read completely, with official provenance and no post-match odds in normalized output',async()=>{
  const calls=[];
  const results=await fetchBasketballResults({matches:[match()],now:()=>Date.parse(provenance.fetchedAt),fetcher:async url=>{calls.push(url);return Response.json(payload(calls.length===1?[]:[row()],2));}});
  assert.equal(calls.length,2);assert.equal(new URL(calls[1]).searchParams.get('pageNo'),'2');assert.equal(new URL(calls[0]).searchParams.get('matchBeginDate'),'2026-11-28');
  assert.equal(results[0].status,'verified');assert.equal(results[0].sourceUrl,BASKETBALL_RESULTS_URL);assert.equal(results[0].winOdds,undefined);
});
test('HTTP 567, non-JSON and broken schemas stay pending with explicit source error and no retry',async()=>{
  for(const fetcher of [async()=>new Response('blocked',{status:567}),async()=>new Response('<html>error</html>'),async()=>Response.json({value:{}})]){
    let calls=0;
    const results=await fetchBasketballResults({matches:[match()],now:Date.parse(provenance.fetchedAt),fetcher:async(...args)=>{calls++;return fetcher(...args);}});
    assert.equal(calls,1);assert.equal(results[0].status,'pending');assert.equal(results[0].homeScore,null);assert.match(results[0].reason,/未完成核验/);
  }
  const missingPages=payload(Array.from({length:30},row));delete missingPages.value.pages;assert.throws(()=>parseBasketballResultsPage(missingPages),/分页/);
});
test('JSON body deadline cancels the upstream request and returns pending rather than hanging',async()=>{
  let signal;
  const results=await fetchBasketballResults({matches:[match()],now:Date.parse(provenance.fetchedAt),timeoutMs:5,fetcher:async(_url,options)=>{signal=options.signal;return {ok:true,json:()=>new Promise(()=>{})};}});
  assert.equal(results[0].status,'pending');assert.match(results[0].reason,/超时/);assert.equal(signal.aborted,true);
});
test('failed later pagination does not promote an incompletely searched result to verified',async()=>{
  let calls=0;
  const results=await fetchBasketballResults({matches:[match()],now:Date.parse(provenance.fetchedAt),fetcher:async()=>++calls===1?Response.json(payload([row()],2)):new Response('denied',{status:567})});
  assert.equal(calls,2);assert.equal(results[0].status,'pending');assert.equal(results[0].homeScore,null);
});
