import officialIdentitySupplement from '../data/result-supplements/2026-12-06-official-identity.json' with {type:'json'};
import {applyVerifiedFixtureSupplement} from '../app/verified-fixture-supplement.js';
import test from "node:test";
import assert from "node:assert/strict";
import { archiveResultDateRange, createArchiveResultSync, sameArchiveResult, flagPendingArchiveResults, filterPendingArchiveResults, resolvedArchiveResultCorrections } from "../app/archive-result-sync.js";

const result = (date, extra = {}) => ({
  date, id: "周二001", matchId: "official-1", home: "主队", away: "客队",
  fullScore: "2:1", halfScore: "1:0", handicap: "0", ...extra,
});
const response = (results, status = 200, error = "") => ({
  ok: status === 200, status, json: async () => ({ results, error }),
});
const dayFromUrl = url => new URL(url, "https://example.test").searchParams.get("date");

test("old history stays queryable and future or invalid dates are rejected", async () => {
  assert.deepEqual(archiveResultDateRange("2026-10-21"), { earliest: "0001-01-01", today: "2026-10-21" });
  assert.equal(archiveResultDateRange("2024-03-01").earliest, "0001-01-01");
  const called = [];
  const sync = createArchiveResultSync(async url => {
    called.push(dayFromUrl(url));
    return response([]);
  });
  const value = await sync(["2026-09-20", "2026-09-21", "2026-09-22", "2026-10-21", "2026-10-22", "bad"], "2026-10-21");
  assert.deepEqual(called, ["2026-09-20", "2026-09-21", "2026-09-22", "2026-10-21"]);
  assert.deepEqual(value.outOfRangeDates, []);
});

test("one old date and one failing response cannot discard successful recent results", async () => {
  const called = [];
  const sync = createArchiveResultSync(async url => {
    const day = dayFromUrl(url);
    called.push(day);
    if (day === "2026-10-20") return response([], 502, "上游暂不可用");
    return response([result(day)]);
  });
  const value = await sync(["2026-09-20", "2026-10-19", "2026-10-20"], "2026-10-21");
  assert.deepEqual(called, ["2026-09-20", "2026-10-19", "2026-10-20"]);
  assert.deepEqual(value.results.map(item => item.date), ["2026-09-20", "2026-10-19"]);
  assert.deepEqual(value.errors, ["2026-10-20：上游暂不可用"]);
  assert.deepEqual(value.retryableDates, ["2026-10-20"]);
  const repeated = await sync(["2026-09-20", "2026-10-19", "2026-10-20"], "2026-10-21");
  assert.equal(repeated.requested, 0);
  assert.deepEqual(repeated.errors, value.errors, "a cache-triggered render must retain the date failure");
  assert.equal(called.length, 3);
});

test("overlapping effects share in-flight dates and never repeat automatic empty requests", async () => {
  let complete;
  const barrier = new Promise(resolve => { complete = resolve; });
  let requests = 0;
  const sync = createArchiveResultSync(async () => {
    requests++;
    await barrier;
    return response([]);
  });
  const first = sync(["2026-10-20", "2026-10-20"], "2026-10-21");
  const second = sync(["2026-10-20"], "2026-10-21");
  assert.equal(requests, 1);
  complete();
  const [one, two] = await Promise.all([first, second]);
  assert.deepEqual(one.retryableDates, ["2026-10-20"]);
  assert.equal(two.requested, 0);
  await sync(["2026-10-20"], "2026-10-21");
  assert.equal(requests, 1);
});

test("explicit retry refreshes failures and empty responses while preserving successful dates", async () => {
  const counts = new Map();
  const sync = createArchiveResultSync(async url => {
    const day = dayFromUrl(url), count = (counts.get(day) || 0) + 1;
    counts.set(day, count);
    if (count === 1 && day === "2026-10-19") throw new Error("网络断开");
    if (count === 1 && day === "2026-10-20") return response([]);
    return response([result(day)]);
  });
  const days = ["2026-10-18", "2026-10-19", "2026-10-20"];
  const initial = await sync(days, "2026-10-21");
  assert.equal(initial.results.length, 1);
  assert.deepEqual(initial.retryableDates, days.slice(1));
  const retried = await sync(days.slice(1), "2026-10-21", true);
  assert.equal(retried.results.length, 2);
  assert.deepEqual(retried.errors, []);
  assert.deepEqual(retried.retryableDates, []);
  assert.deepEqual([...counts.values()], [1, 2, 2]);
});

test("explicit retry can complete a date that already returned some other matches", async () => {
  let requests = 0;
  const sync = createArchiveResultSync(async () => response([
    result("2026-10-20"),
    ...(++requests > 1 ? [result("2026-10-20", { matchId: "official-2" })] : []),
  ]));
  assert.equal((await sync(["2026-10-20"], "2026-10-21")).results.length, 1);
  assert.equal((await sync(["2026-10-20"], "2026-10-21", true)).results.length, 2);
  assert.equal(requests, 2);
});

test("only actual scores with rigorous match identities enter the archive", async () => {
  const match = { id: "周二001", officialMatchId: "official-1" };
  assert.equal(sameArchiveResult(result("2026-10-20"), match, "2026-10-20"), true);
  assert.equal(sameArchiveResult(result("2026-10-20", { matchId: "other" }), match, "2026-10-20"), false);
  assert.equal(sameArchiveResult(result("2026-10-20", { matchId: undefined }), match, "2026-10-20"), false);
  assert.equal(sameArchiveResult(result("2026-10-20", { fullScore: "" }), match, "2026-10-20"), false);
  assert.equal(sameArchiveResult(result("2026-10-20"), { id: "周二001" }, "2026-10-19"), false);
  assert.equal(sameArchiveResult(result("2026-10-20"), { id: "周二001" }, "2026-10-20"), true);
  const sync = createArchiveResultSync(async () => response([
    result("2026-10-20"), result("2026-10-20", { fullScore: "—" }),
  ]));
  assert.equal((await sync(["2026-10-20"], "2026-10-21")).results.length, 1);
});


test("identity quarantine rejects exact-ID results and removes stale browser/correction cache entries without changing sources",()=>{
 const original=[{date:"2026-09-27",matches:[{id:"001",officialMatchId:"2041731",sourceRecordKey:"original-evidence"},{id:"002",officialMatchId:"safe"}]}];
 const before=JSON.stringify(original),conflicts=[{officialMatchId:"2041731",archiveAway:"仁川联",resultAway:"仁川联队"}];
 const flagged=flagPendingArchiveResults(original,conflicts),match=flagged[0].matches[0];
 assert.equal(match.resultIdentityPending,true);assert.equal(match.sourceRecordKey,"original-evidence");assert.equal(sameArchiveResult(result("2026-09-27",{matchId:"2041731"}),match,"2026-09-27"),false);
 const stale=result("2026-09-27",{matchId:"2041731"}),safe=result("2026-09-27",{matchId:"safe"});
 const cache={"official|2041731":stale,"legacy-cached-key":stale,"official|safe":safe};
 assert.deepEqual(filterPendingArchiveResults(cache,flagged),{"official|safe":safe});assert.equal(cache["official|2041731"],stale);assert.equal(JSON.stringify(original),before);
 const otherDate={date:"2026-09-28",matches:[{id:"001",officialMatchId:"2041731"}]};assert.equal(flagPendingArchiveResults([...flagged,otherDate])[1].matches[0].resultIdentityPending,true);
});

test("snapshot API quarantines bundled and supplemental results in every view without changing evidence",async()=>{
 const {readFile}=await import("node:fs/promises");
 const {transpileModule,ModuleKind,ScriptTarget}=await import("typescript");
 const {mergeResultRecoveryQueues}=await import("../app/result-recovery.js");
 const blocked=["2041642","2041644","key-only"];
 const index={snapshots:[],purchasePlanSnapshots:[],resultSync:{identityResolutions:["safe",...blocked].map(officialMatchId=>({officialMatchId,verifiedAt:"2026-11-05T18:00:00Z",sourcePage:"https://www.sporttery.cn/jc/"})),identityConflicts:blocked.map(officialMatchId=>({officialMatchId})),recoveryQueue:[]},resultCache:{
  "official|2041642":{matchId:"2041642",fullScore:"9:9"},
  "legacy-alias":{officialMatchId:"2041644",fullScore:"3:2"},
  "official|key-only":{matchId:"unrelated",fullScore:"0:0"},
  "official|safe":{matchId:"safe",fullScore:"1:0"},
  "official|supplement-safe":{matchId:"supplement-safe",fullScore:"2:1",sourcePage:"https://official.fixture/results",resultFetchedAt:"2026-10-26T02:00:00.000Z"},
 }};
 const supplement={results:[{matchId:"2041642",fullScore:"2:0"},{matchId:"supplement-safe",fullScore:"2:1"}]};
 const september={results:[{matchId:"2041644",fullScore:"3:2"}]};
 const before=JSON.stringify({index,supplement,september});
 const paths=[new URL("../app/api/prediction-snapshots/route.ts",import.meta.url)];
 for(const path of paths){
  const original=await readFile(path,"utf8");
  const code=original.replace(/^import .*;\r?$/gm,"")
   .replace(/^const bundledIndexFiles=.*;\r?$/m,"const bundledIndexFiles={fixture:fixtureIndex};")
   .replace(/^const bundledIndexParts=.*;\r?$/m,"const bundledIndexParts={};");
  const compiled=transpileModule(code,{compilerOptions:{module:ModuleKind.CommonJS,target:ScriptTarget.ES2022}}).outputText;
  let diskIndexReads=0;
  const scope={exports:{},fixtureIndex:index,officialIdentityResults:{},applyVerifiedFixtureSupplement,venloOfficialVoid:{result:{}},bundledIndexParts:{},
   readHandoffProjection:async baseline=>({index:baseline,status:"fixture-baseline",error:null}),
   process:{env:{FOOTBALL_FOCUS_CAPTURE:"1"},cwd:()=>"/isolated-fixture"},
   readFile:async()=>{diskIndexReads++;return JSON.stringify(index)},readdir:async()=>[],join:(...parts)=>parts.join("/"),
   NextResponse:{json:payload=>payload},recoveredResults:supplement,september22Results:september,
   mergeResultRecoveryQueues,buildResultRecoveryQueue:()=>[],flagPendingArchiveResults,filterPendingArchiveResults,resolvedArchiveResultCorrections,
   applyDailyReviewSnapshots:items=>items,mergeSourceSnapshots:(one,two)=>[...one,...two],mergeDailyDisplaySnapshots:items=>items,
   buildArchiveRecoverySnapshots:()=>[],selectOfficialDecisionRows:()=>[],rawSnapshotFileParts:()=>null,
   deduplicatePurchasePlans:plans=>plans,mergeSnapshotRecords:(one,two)=>[...one,...two],dailyReviewSnapshots:items=>items,
  };
  new Function(...Object.keys(scope),compiled)(...Object.values(scope));
  for(const view of ["","sources","recommendations"]){
   const response=await scope.exports.GET(new Request(`http://isolated.invalid/api/prediction-snapshots${view?`?view=${view}`:""}`));
   if(view==="sources"){
    assert(response instanceof Response,"Sources must exercise the real streaming response");
    assert(response.body instanceof ReadableStream);
    assert.equal(response.headers.get("Content-Type"),"application/json");
    assert.equal(response.headers.get("Cache-Control"),"no-store, max-age=0");
   }
   const payload=response instanceof Response?await response.json():response;
   assert.equal(payload.error,undefined,`${path.pathname}: ${payload.error}`);
   assert.equal(payload.persistenceStatus,"fixture-baseline");
   assert.deepEqual(Object.keys(payload.resultCache).sort(),["official|safe","official|supplement-safe"],`${path.pathname} ${view}`);
   assert.deepEqual(payload.resultCache["official|supplement-safe"],index.resultCache["official|supplement-safe"],"index evidence fields must survive older same-score supplements in every view");
   if(!view){
    assert.deepEqual(payload.resultResolvedIdentityIds,["safe"]);
    assert.deepEqual(Object.keys(payload.resultCorrections),["official|safe","official|supplement-safe"]);
    assert.deepEqual(payload.resultCorrections["official|supplement-safe"],index.resultCache["official|supplement-safe"],"client corrections must preserve the same complete verified result");
   }
  }
  if(original.includes('FOOTBALL_FOCUS_CAPTURE'))assert.equal(diskIndexReads,3,"local capture must still read the current on-disk index");
  const replayed={snapshots:[],purchasePlanSnapshots:[],resultCache:{},resultSync:{identityConflicts:officialIdentitySupplement.resolvedConflicts,recoveryQueue:officialIdentitySupplement.results.map(result=>({...result,dates:[result.date],reason:'identity_conflict'}))}};
  const replayScope={...scope,exports:{},fixtureIndex:replayed,officialIdentityResults:officialIdentitySupplement,readFile:async()=>JSON.stringify(replayed)};
  new Function(...Object.keys(replayScope),compiled)(...Object.values(replayScope));
  for(const view of ['', 'sources','recommendations','model-comparison-results']){
   const response=await replayScope.exports.GET(new Request(`http://isolated.invalid/api/prediction-snapshots${view?`?view=${view}`:''}`));
   const payload=response instanceof Response?await response.json():response;
   assert.equal(payload.error,undefined);
   for(const result of officialIdentitySupplement.results){
    const key='official|'+result.officialMatchId;
    assert.equal(payload.resultCache[key]?.fullScore,result.fullScore,view);
    assert.equal(payload.resultCorrections[key]?.fullScore,result.fullScore,view);
    assert(payload.resultResolvedIdentityIds.includes(result.officialMatchId),view);
    assert(!payload.resultIdentityPendingIds.includes(result.officialMatchId),view);
   }
  }

 }
 assert.equal(JSON.stringify({index,supplement,september}),before,"quarantine never edits original evidence");
});


test("verified fixture corrections replace stale browser scores and missing half scores only for resolved IDs", () => {
 const server={"official|1":result("2026-11-04",{officialMatchId:"1"}),"official|2":result("2026-11-04",{officialMatchId:"2"}),"official|3":result("2026-11-04",{officialMatchId:"3"})};
 const resolutions=["1","2","3"].map(officialMatchId=>({officialMatchId,verifiedAt:"2026-11-05T18:00:00Z",sourcePage:officialMatchId==="2"?"https://cp.zgzcw.com/dc/getKaijiangFootBall.action":"https://webapi.sporttery.cn/gateway/uniform/football/getMatchHeadV1.qry"}));
 const conflicts=[{officialMatchId:"3"}];
 const corrections=resolvedArchiveResultCorrections(server,resolutions,conflicts);
 const local={"official|1":{...server["official|1"],fullScore:""},"official|2":{...server["official|2"],fullScore:"0:0",halfScore:""},"official|3":{...server["official|3"],fullScore:"0:0"}};
 const merged={...server,...local,...corrections};
 assert.equal(merged["official|1"].fullScore,"2:1");
 assert.equal(merged["official|2"].halfScore,"1:0");
 assert.equal(corrections["official|3"],undefined);
 const original=[{date:"2026-11-04",matches:["1","2","3","4"].map(officialMatchId=>({officialMatchId,resultIdentityPending:true,scores:[{score:"1:1",probability:20}]}))}];
 const before=structuredClone(original);
 const snapshots=flagPendingArchiveResults(original,conflicts,Object.keys(corrections).map(key=>key.slice(9)));
 assert.deepEqual(snapshots[0].matches.map(match=>match.resultIdentityPending),[false,false,true,true]);
 assert.deepEqual(original,before,"resolution must not mutate original prediction snapshots");
 assert.deepEqual(snapshots[0].matches.map(match=>match.scores),original[0].matches.map(match=>match.scores));
 assert.deepEqual(Object.keys(filterPendingArchiveResults(merged,snapshots)),["official|1","official|2"]);
 assert.equal(flagPendingArchiveResults(original,conflicts,["3"])[0].matches[2].resultIdentityPending,true,"active conflicts override resolutions");
});

test("correction whitelist requires recorded verification, trusted source and a valid matching cache result", () => {
 const verified={officialMatchId:"1",verifiedAt:"2026-11-05T18:00:00Z",sourcePage:"https://www.sporttery.cn/jc/"};
 const cache={"official|1":result("2026-11-04",{officialMatchId:"1"})};
 for(const change of [{verifiedAt:""},{sourcePage:"https://example.com/"},{officialMatchId:"2"}])assert.deepEqual(resolvedArchiveResultCorrections(cache,[{...verified,...change}]),{});
 assert.deepEqual(resolvedArchiveResultCorrections({"official|1":{...cache["official|1"],fullScore:""}},[verified]),{});
});
