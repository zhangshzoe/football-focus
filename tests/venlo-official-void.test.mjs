import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {isTerminalResult,resultIdentityMatches,buildResultRecoveryQueue,resultCandidateDates} from "../app/result-recovery.js";
import {settlePurchasePlan} from "../app/purchase-plan-engine.js";
import ts from "typescript";
import {createRequire} from "node:module";
import {renderToStaticMarkup} from "react-dom/server";

test("2043058 official invalid declaration closes original ticket without importing a replay score",async()=>{
 const evidence=JSON.parse(await readFile(new URL("../data/analysis/venlo-2043058-official-void.json",import.meta.url),"utf8"));
 const {result}=evidence;
 const match={officialMatchId:"2043058",salesDate:"2026-11-27",kickoffAt:"2026-11-28T03:00:00+08:00",home:"芬洛",away:"瓦尔韦克",league:"荷乙"};
 assert.equal(evidence.officialEvidence.sectionsNo999,"无效场次");
 assert.equal(evidence.officialEvidence.isCancel,0);
 assert.equal(isTerminalResult(result),true);
 assert.equal(resultIdentityMatches(result,match),true);
 assert.deepEqual(buildResultRecoveryQueue([{match,snapshot:{date:match.salesDate}}],[result]),[]);
 assert.deepEqual(resultCandidateDates(match),["2026-11-27","2026-11-28"]);
 assert.equal(resultIdentityMatches({...result,date:"2026-12-09",status:"settled",fullScore:"2:1"},match),false);
 assert.equal(isTerminalResult({...result,sourcePage:"https://www.vvv-venlo.nl/nieuws/announcement"}),false);
 const plan={id:"venlo",status:"pending",stake:2,items:[{matchId:"周五004",officialMatchId:"2043058",salesDate:"2026-11-27",kickoffAt:match.kickoffAt,market:"had",pick:"胜",odd:2.38}]};
 const settled=settlePurchasePlan(plan,[result]);
 assert.equal(settled.status,"void_won");
 assert.equal(settled.items[0].settlementOdd,1);
 assert.equal(settled.simulatedReturn,2);
});

test("archive void rows show exclusion labels across prediction views and reject accidental scores",async()=>{
 const source=await readFile(new URL("../app/components/PredictionArchive.tsx",import.meta.url),"utf8");
 const helpers=source.slice(source.indexOf("const isVoidResult="),source.indexOf("const accuracyText="));
 const views=source.slice(source.indexOf("function FocusedPredictionView("),source.indexOf("const readSnapshots="));
 const code=ts.transpileModule(`${helpers}\n${views}\nexport {validFullScore,FocusedPredictionView,HalfFullPredictionView};`,{compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX}}).outputText;
 const exports={};
 new Function("exports","require","ranked","predictionScores","halfFullActual",code)(exports,createRequire(import.meta.url),points=>points||[],()=>[],()=>{throw new Error("void must not evaluate half/full");});
 const evidence=JSON.parse(await readFile(new URL("../data/analysis/venlo-2043058-official-void.json",import.meta.url),"utf8"));
 const result={...evidence.result,fullScore:"0:0",halfScore:"0:0"};
 assert.equal(exports.validFullScore(result),null);
 assert.deepEqual(exports.validFullScore({...result,status:"settled"}),[0,0]);
 const props={rows:[{match:{id:"周五004",home:"芬洛",away:"瓦尔韦克",league:"荷乙",time:"03:00"},result}],loading:false,snapshotDate:"2026-11-27"};
 const statsBody=source.split("const stats=useMemo(()=>{")[1].split("},[selected,resultFor]);")[0];
 const stats=new Function("selected","resultFor","uniqueArchiveMatchRows","validFullScore",statsBody)({matches:[props.rows[0].match]},()=>result,rows=>rows,exports.validFullScore);
 assert.equal(stats.total,0);
 assert.equal(stats.goalTotal,0);
 assert.equal(stats.halfFullTotal,0);
 for(const view of ["score","had","hhad","total"]){
  const html=renderToStaticMarkup(exports.FocusedPredictionView({...props,view}));
  assert.match(html,/体彩无效场次 · 不计入命中率/);
  assert.doesNotMatch(html,/未命中|0:0/);
 }
 const html=renderToStaticMarkup(exports.HalfFullPredictionView(props));
 assert.match(html,/体彩无效场次 · 不计入命中率/);
 assert.match(html,/可核验样本<\/small><b>0 场/);
});
