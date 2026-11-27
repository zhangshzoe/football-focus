import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import ts from "typescript";
import {createElement} from "react";
import {renderToStaticMarkup} from "react-dom/server";
import {teamIdentity,teamNamesCompatible} from "../app/team-identity.js";
import {confirmedFixtureMapping,manualMappingScopeCompatible} from "../app/team-identity.js";

test("manual confirmation remains bound to fixture, names, time, league and expiry",()=>{
 const official={id:"周五003",officialMatchId:"test-003",salesDate:"2026-10-09",kickoffAt:"2026-10-10T00:30:00+08:00",home:"海登海姆",away:"凯泽",league:"德乙"};
 const external={CC_ID:"周五003",ID:"test-external-003",MATCH_TIME:"2026-10-10 00:30:00",HOST_NAME:"海登海姆",GUEST_NAME:"凯泽斯劳滕",LEAGUE_NAME_SIMPLY:"德乙"};
 const now=Date.parse("2026-10-09T12:00:00+08:00");
 const record={...official,externalId:external.ID,externalHome:external.HOST_NAME,externalAway:external.GUEST_NAME,externalTime:external.MATCH_TIME,externalLeague:external.LEAGUE_NAME_SIMPLY,confirmedAt:new Date(now).toISOString()};
 assert.equal(manualMappingScopeCompatible(official,external),true);
 assert.equal(confirmedFixtureMapping(official,external,[record],now),record);
 for(const change of [{CC_ID:"周五004"},{LEAGUE_NAME_SIMPLY:"德甲"},{MATCH_TIME:"2026-10-11 00:30:00"},{MATCH_TIME:"2026-10-10 02:00:00"},{HOST_NAME:official.away,GUEST_NAME:official.home},{ID:"changed-id"},{GUEST_NAME:"changed-team"}])assert.equal(confirmedFixtureMapping(official,{...external,...change},[record],now),null);
 assert.equal(confirmedFixtureMapping(official,external,[record],now+24*3600000+1),null);
 assert.equal(confirmedFixtureMapping(official,external,[],now),null);
});

const compile=(source,fileName="test.ts")=>{
 const js=ts.transpileModule(source,{fileName,compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX}}).outputText;
 return `data:text/javascript;base64,${Buffer.from(js).toString("base64")}`;
};

// Names and kickoff identities reproduce the 2026-09-14 feed mismatch.
// All odds below are synthetic fixtures, not saved betting or forecast data.
const fixtures=[
 ["002","国际图尔","瓦萨","图尔库国际","VPS瓦萨","芬超","2026-09-14 23:00:00"],
 ["003","科莫","帕尔马","科莫","帕尔马","意甲","2026-09-15 00:30:00"],
 ["004","都灵","罗马","都灵","罗马","意甲","2026-09-15 00:30:00"],
 ["005","佐加顿斯","盖斯","尤尔加登","哥德堡盖斯","瑞典超","2026-09-15 01:00:00"],
 ["006","博德闪耀","桑纳菲","博德闪耀","桑德菲杰","挪超","2026-09-15 01:00:00"],
 ["007","吉达国民","棉农","吉达国民","塔什干棉农","亚精英赛","2026-09-15 02:15:00"],
 ["008","国际米兰","乌迪内斯","国米","乌迪内斯","意甲","2026-09-15 02:45:00"],
 ["009","圣旺红星","梅斯","红星","梅斯","法乙","2026-09-15 02:45:00"],
 ["010","利兹联","纽卡斯尔","利兹联","纽卡斯尔联","英超","2026-09-15 03:00:00"],
 ["011","比利亚雷","贝蒂斯","比利亚雷亚尔","贝蒂斯","西甲","2026-09-15 03:00:00"],
 ["012","布拉加","埃斯托里","布拉加","埃斯托里尔","葡超","2026-09-15 03:45:00"],
 ["110","韦斯特罗","马尔默","瓦斯特拉斯","马尔默","瑞超","2026-09-19 21:00:00"],
 ["117","克里斯蒂","罗森博格","克里斯蒂安松","罗森博格","挪超","2026-09-19 22:00:00"],
 ["130","米拉索尔","博塔弗戈","米拉索","博塔弗戈","巴甲","2026-09-20 04:00:00"],
 ["201","伊朗亚","中国亚","伊朗U23","中国U23","亚运男足","2026-09-20 13:00:00"],
 ["202","町田泽维","柏太阳神","町田泽维亚","柏太阳神","日职","2026-09-20 16:00:00"],
 ["203","大阪钢巴","神户胜利","大阪钢巴","神户胜利船","日职","2026-09-20 16:00:00"],
 ["205","吉尔吉亚","日本亚","吉尔吉斯斯坦U23","日本U23","亚运男足","2026-09-20 18:30:00"],
 ["207","伍尔弗","西布罗姆","狼队","西布罗姆维奇","英冠","2026-09-20 19:00:00"],
 ["302","米尔顿","克劳利","米尔顿凯恩斯","克劳利","英锦标赛","2026-09-23 02:00:00"],
 ["303","诺茨郡","格里姆","诺茨郡","格林斯比","英锦标赛","2026-09-23 02:00:00"],
 ["304","维冈","布莱克浦","维冈竞技","布莱克浦","英锦标赛","2026-09-23 02:00:00"],
 ["401","中国亚","阿联酋亚","中国U23","阿联酋U23","亚运男足","2026-09-23 13:30:00"],
 ["402","日本亚","泰国亚","日本U23","泰国U23","亚运男足","2026-09-23 18:30:00"],
 ["403","西雅图","盐湖城","西雅图海湾人","皇家盐湖城","美职","2026-09-24 09:30:00"],
 ["407","日本亚","朝鲜亚","日本U23","朝鲜U23","亚运男足","2026-09-26 18:30:00"],
 ["409","赫拉克勒","维迪斯","赫拉克勒斯","维特斯","荷乙","2026-09-26 22:30:00"],
 ["419","纽约红牛","圣路易城","纽约红牛队","圣路易斯城","美职","2026-09-27 07:30:00"],
 ["420","费城","奥兰多","费城联合","奥兰多城","美职","2026-09-27 07:30:00"],
 ["425","洛城银河","科罗拉多","洛杉矶银河","科罗拉多急流","美职","2026-09-27 10:30:00"],
 ["802","库奥皮奥","AC奥卢","库普斯","奥卢","芬超","2026-10-09 00:00:00"],
 ["804","巴竞技","米竞技","巴拉纳竞技","米内罗竞技","巴甲","2026-10-09 07:00:00"],
 ["014","中国女","中国港女","中国香港女足","中国女足","亚运女足","2026-09-14 18:00:00"],
];

test("confirmed aliases match in context without weakening team or home/away identity",()=>{
 for(const [,home,away,externalHome,externalAway,league] of fixtures.slice(0,-1)){
  assert.equal(teamIdentity(home,league),teamIdentity(externalHome,league));
  assert.equal(teamIdentity(away,league),teamIdentity(externalAway,league));
 }
 assert.notEqual(teamIdentity("红星"),teamIdentity("圣旺红星"));
 assert.notEqual(teamIdentity("红星","塞超"),teamIdentity("圣旺红星","法乙"));
 assert.notEqual(teamIdentity("国米"),teamIdentity("迈阿密国际"));
 assert.notEqual(teamIdentity("中国女"),teamIdentity("中国港女"));
  assert.notEqual(teamIdentity("曼联"),teamIdentity("曼城"));
  assert.notEqual(teamIdentity("米拉索"),teamIdentity("博塔弗戈"));
  assert.equal(teamNamesCompatible("阿尔法竞技","阿尔法竞技队","测试联赛","测试联赛"),true);
  assert.equal(teamNamesCompatible("海港城","皇家海港城","测试联赛","测试联赛"),true);
  assert.equal(teamNamesCompatible("阿尔法竞技","贝塔竞技队","测试联赛","测试联赛"),false);
});

async function loadRoute(){
 const version=compile(await readFile(new URL("../app/prediction-version.ts",import.meta.url),"utf8"));
 const aliases=new URL("../app/team-identity.js",import.meta.url).href;
 const priors=new URL("../app/prematch-priors.js",import.meta.url).href;
 const source=(await readFile(new URL("../app/api/predictions/route.ts",import.meta.url),"utf8"))
  .replace('from "../../prediction-version"',`from ${JSON.stringify(version)}`)
  .replace('import {getPublishedCalibration,MIN_TEMPERATURE_CALIBRATION_MATCHES} from "../../calibration-service";','const getPublishedCalibration=async()=>null; const MIN_TEMPERATURE_CALIBRATION_MATCHES=30;')
  .replace(/from "(\.\.\/\.\.\/(?:prediction-model|prediction-input|asian-market)\.js)"/g,(_,path)=>`from ${JSON.stringify(new URL(path.replace("../../","../app/"),import.meta.url).href)}`)
  .replace('from "../../team-identity.js"',`from ${JSON.stringify(aliases)}`)
  .replace('from "../../prematch-priors.js"',`from ${JSON.stringify(priors)}`);
 return import(compile(source));
}

test("prediction API recovers every confirmed alias and explains the reversed fixture instead of dropping it",async()=>{
 const official=fixtures.map(([id,home,away,,,league,kickoff])=>({id:`周一${id}`,officialMatchId:`test-${id}`,salesDate:"2026-09-14",matchDate:kickoff.slice(0,10),time:kickoff.slice(11),kickoffAt:kickoff.replace(" ","T")+"+08:00",home,away,league,odds:[2.1,3.2,3.4],marketOdds:{"总进球数":[16,8,3.2,4,8,16,32,32]},sourceFetchedAt:new Date().toISOString(),marketEligibility:{}}));
 const external=fixtures.map(([id,,,home,away,league,kickoff])=>({ID:`test-feed-${id}`,CC_ID:`周一${id}`,HOST_NAME:home,GUEST_NAME:away,LEAGUE_NAME_SIMPLY:league,MATCH_TIME:kickoff,listOdds:[2,3,22].map(company=>({SOURCE_COMPANY_ID:company,COMPANY_NAME:`测试公司${company}`,WIN:2.1,SAME:3.2,LOST:3.4,HANDICAP:-.25,HOST:.9,GUEST:.9,DW_HANDICAP:2.5,BIG:.9,SMALL:.9,FIRST_WIN:2.2,FIRST_SAME:3.2,FIRST_LOST:3.3,FIRST_HANDICAP:-.25,FIRST_HOST:.9,FIRST_GUEST:.9,DW_FIRST_HANDICAP:2.5,FIRST_BIG:.9,FIRST_SMALL:.9}))}));
 const {POST}=await loadRoute(),originalFetch=globalThis.fetch;
 globalThis.fetch=async(url)=>{assert.equal(url,"https://plzx.zgzcw.com/odds/oyzs_ajax.action");return Response.json(external)};
 const predict=(matches,manualMappings=[])=>POST(new Request("http://localhost/api/predictions",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({matches,manualMappings})}));
 try{
  const response=await predict(official),result=await response.json();
  assert.equal(response.status,200);
  assert.deepEqual(result.coverage,{officialMatches:fixtures.length,predictedMatches:fixtures.length-1,unavailableMatches:1,pendingExternalMappings:1});
  assert.equal(result.reports.length,fixtures.length-1);
  for(const match of official.slice(0,-1)){
   const report=result.reports.find(item=>item.officialMatchId===match.officialMatchId);
   assert.ok(report,match.id);
   assert.equal(report.home,match.home);assert.equal(report.away,match.away);
   assert.equal(report.officialMappingStatus,"verified");
   assert.deepEqual(report.modelInput.official.totalOdds,[16,8,3.2,4,8,16,32,32]);
   assert.equal(report.marketTotalGoalProbabilities.length,8);
   assert.ok(Math.abs(report.marketTotalGoalProbabilities.reduce((a,b)=>a+b,0)-100)<1e-9);
   assert.equal(report.predictionId,result.predictionId);
   assert.equal(report.companies.length,3);
   assert.ok(report.scores.length>0);
  }
  assert.equal(result.unavailableOfficialMatches[0].officialMatchId,"test-014");
  assert.match(result.unavailableOfficialMatches[0].reason,/主客队顺序.*相反/);
  assert.equal(result.pendingVerification[0].candidateOfficialMatchIds.includes("test-014"),true);

  const variant={...official[0],away:"隔离简称"},candidate=external[0];
  const rejectedVariant=await (await predict([variant])).json();
  assert.equal(rejectedVariant.reports.length,0);
  assert.equal(rejectedVariant.unavailableOfficialMatches[0].externalCandidates[0].canConfirmNameMatch,true);
  const confirmation={officialMatchId:variant.officialMatchId,salesDate:variant.salesDate,kickoffAt:variant.kickoffAt,home:variant.home,away:variant.away,league:variant.league,externalId:candidate.ID,externalHome:candidate.HOST_NAME,externalAway:candidate.GUEST_NAME,externalTime:candidate.MATCH_TIME,externalLeague:candidate.LEAGUE_NAME_SIMPLY,confirmedAt:new Date().toISOString()};
  const confirmed=await (await predict([variant],[confirmation])).json();
  assert.equal(confirmed.reports.length,1);
  assert.equal(confirmed.reports[0].modelInput.manualMappingConfirmation.externalId,candidate.ID);
  assert.match(confirmed.reports[0].mappingReason,/人工确认/);
  const wrongTime=await (await predict([{...variant,kickoffAt:"2026-09-14T01:00:00+08:00"}],[confirmation])).json();
  assert.equal(wrongTime.reports.length,0);

  for(const changed of [
   {...official[0],kickoffAt:"2026-09-13T23:00:00+08:00"},
   {...official[0],kickoffAt:"2026-09-14T21:00:00+08:00"},
   {...official[0],home:official[0].away,away:official[0].home},
   {...official[0],away:"另一支球队"},
  ]){
   const rejected=await (await predict([changed,...official.slice(1)])).json();
   assert.equal(rejected.reports.some(row=>row.officialMatchId==="test-002"),false,"Alias recognition must not bypass other identity checks");
   assert.equal(rejected.unavailableOfficialMatches.some(row=>row.officialMatchId==="test-002"),true);
  }
  const ambiguous=await (await predict([...official,{...official[0],officialMatchId:"duplicate-match"}])).json();
  assert.equal(ambiguous.reports.some(row=>row.id==="周一002"),false);
  assert.match(ambiguous.pendingVerification.find(row=>row.displayId==="周一002").reason,/无法唯一确认/);
 }finally{globalThis.fetch=originalFetch}
});

test("Friday 003 Swedish aliases recover automatically without bypassing fixture identity",async()=>{
 // Reproduce real fixture identity; odds are synthetic test inputs, never saved forecasts.
 const official={id:"周五003",officialMatchId:"2042004",salesDate:"2026-10-16",matchDate:"2026-10-17",time:"01:00",kickoffAt:"2026-10-17T01:00:00+08:00",home:"布鲁马波",away:"佐加顿斯",league:"瑞超",odds:[2.1,3.2,3.4],marketOdds:{"总进球数":[16,8,3.2,4,8,16,32,32]},sourceFetchedAt:new Date().toISOString(),marketEligibility:{}};
 const external={ID:4467185,CC_ID:"周五003",HOST_NAME:"布洛马波卡纳",GUEST_NAME:"尤尔加登",LEAGUE_NAME_SIMPLY:"瑞典超",MATCH_TIME:"2026-10-17 01:00:00",listOdds:[2,3,22].map(company=>({SOURCE_COMPANY_ID:company,COMPANY_NAME:`测试公司${company}`,WIN:2.1,SAME:3.2,LOST:3.4,HANDICAP:-.25,HOST:.9,GUEST:.9,DW_HANDICAP:2.5,BIG:.9,SMALL:.9,FIRST_WIN:2.2,FIRST_SAME:3.2,FIRST_LOST:3.3,FIRST_HANDICAP:-.25,FIRST_HOST:.9,FIRST_GUEST:.9,DW_FIRST_HANDICAP:2.5,FIRST_BIG:.9,FIRST_SMALL:.9}))};
 const {POST}=await loadRoute(),originalFetch=globalThis.fetch;
 globalThis.fetch=async(url,options)=>{assert.equal(url,"https://plzx.zgzcw.com/odds/oyzs_ajax.action");assert.equal(options.body.get("issue"),"2026-10-16");return Response.json([external])};
 const predict=match=>POST(new Request("http://localhost/api/predictions",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({matches:[match],forceRefresh:true,manualMappings:[]})}));
 try{
  const response=await predict(official),result=await response.json();
  assert.equal(response.status,200);
  assert.deepEqual(result.coverage,{officialMatches:1,predictedMatches:1,unavailableMatches:0,pendingExternalMappings:0});
  assert.equal(result.unavailableOfficialMatches.length,0);
  const report=result.reports[0];
  assert.equal(report.officialMatchId,official.officialMatchId);
  assert.equal(report.home,official.home);assert.equal(report.away,official.away);
  assert.equal(report.kickoffAt,official.kickoffAt);
  assert.equal(report.officialMappingStatus,"verified");
  assert.match(report.mappingReason,/verified-zh-aliases-2026-10-16.1/);
  assert.equal(report.companies.length,3);
  assert.ok(report.marketTotalGoalProbabilities.every(Number.isFinite));
  assert.ok(Math.abs(report.marketTotalGoalProbabilities.reduce((sum,value)=>sum+value,0)-100)<1e-9);
  for(const changed of [
   {...official,home:official.away,away:official.home},
   {...official,kickoffAt:"2026-10-18T01:00:00+08:00"},
   {...official,kickoffAt:"2026-10-17T02:00:00+08:00"},
   {...official,home:"另一支球队"},
  ]){
   const rejected=await(await predict(changed)).json();
   assert.equal(rejected.reports.length,0);
   assert.equal(rejected.unavailableOfficialMatches.length,1);
  }
 }finally{globalThis.fetch=originalFetch}
});

test("coverage panel renders visible missing-match reasons and is wired into both forecast views",async()=>{
 const config=compile(await readFile(new URL("../app/prediction-config.ts",import.meta.url),"utf8"));
 const source=(await readFile(new URL("../app/components/PredictionCoverage.tsx",import.meta.url),"utf8")).replace('from "../prediction-config"',`from ${JSON.stringify(config)}`);
 const output=ts.transpileModule(source,{fileName:"Coverage.tsx",compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX}}).outputText.replace('from "react/jsx-runtime"',`from ${JSON.stringify(import.meta.resolve("react/jsx-runtime"))}`);
 const {default:Coverage}=await import(`data:text/javascript;base64,${Buffer.from(output).toString("base64")}`);
 const coverage={officialMatches:12,predictedMatches:11,unavailableMatches:1};
 const unavailableMatches=[{id:"周一014",officialMatchId:"test-014",league:"亚运女足",home:"中国女",away:"中国港女",kickoffAt:"2026-09-14T18:00:00+08:00",reason:"主客队顺序相反，暂停生成预测",externalCandidates:[{home:"中国香港女足",away:"中国女足"}]}];
 const html=renderToStaticMarkup(createElement(Coverage,{coverage,unavailableMatches,predictedCount:11,onRetry:()=>{}}));
 assert.match(html,/已生成 11 \/ 12 场预测/);
 assert.match(html,/重新抓取并核验/);
 assert.match(html,/周一014/);assert.match(html,/09\/14 18:00/);assert.match(html,/主客队顺序相反/);
 assert.match(html,/外围返回：中国香港女足 VS 中国女足/);
 assert.doesNotMatch(html,/确认同场并执行AI预测/);
 const confirmable=renderToStaticMarkup(createElement(Coverage,{coverage,predictedCount:11,onRetry:()=>{},unavailableMatches:[{...unavailableMatches[0],reason:"主客队名称尚未匹配",externalCandidates:[{displayId:"周一014",externalId:"test-feed",canConfirmNameMatch:true,home:"中国女",away:"中国香港女足"}]}]}));
 assert.match(confirmable,/确认同场并执行AI预测/);
 const missingCandidates=renderToStaticMarkup(createElement(Coverage,{coverage,predictedCount:9,onRetry:()=>{},unavailableMatches:[0,1,2].map(index=>({...unavailableMatches[0],officialMatchId:`missing-${index}`,reason:"主客队名称尚未匹配",externalCandidates:index===0?[]:index===1?[{canConfirmNameMatch:false}]:[{displayId:"different",canConfirmNameMatch:true}]}))}));
 assert.equal((missingCandidates.match(/class="prediction-confirm-match"/g)||[]).length,3,"Every name mismatch row retains a confirmation entry, even without a safe candidate");
 assert.doesNotMatch(html,/<details|hidden=/,"The missing match must be visible, not hidden behind an expansion");
 assert.equal(renderToStaticMarkup(createElement(Coverage,{predictedCount:0})),"");
 const complete=renderToStaticMarkup(createElement(Coverage,{coverage:{officialMatches:11,predictedMatches:11,unavailableMatches:0},predictedCount:11}));
 assert.match(complete,/全部场次已覆盖/);assert.doesNotMatch(complete,/<ul/);
 const [page,ai,market]=await Promise.all(["../app/page.tsx","../app/components/AiPredictionReport.tsx","../app/components/MarketPredictionTable.tsx"].map(path=>readFile(new URL(path,import.meta.url),"utf8")));
 assert.equal((page.match(/coverage=\{predictionCoverage\} unavailableMatches=\{unavailablePredictions\}/g)||[]).length,2);
 assert.match(page,/const unavailable=predictionMatches\.filter/);
 assert.match(page,/setPredictionCoverage\(null\);setUnavailablePredictions\(\[\]\)/);
 assert.match(ai,/<PredictionCoverage /);assert.match(market,/<PredictionCoverage /);
 assert.match(page,/await reviewPredictionWithAi\(data.version,reports\)/);
 assert.match(page,/row.officialMatchId===confirmedId/);
});
