import {readHandoffProjection} from "../../cloud-handoff/runtime.js";
import {readdir,readFile} from "node:fs/promises";
import {join} from "node:path";
import {NextResponse} from "next/server";
import {selectOfficialDecisionRows} from "../../snapshot-decision-policy.js";
import {buildArchiveRecoverySnapshots} from "../../archive-recovery.js";
import {deduplicatePurchasePlans} from "../../purchase-plan-engine.js";
import recoveredResults from "../../../data/result-supplements/2026-09-23-24.json";

import officialIdentityResults from "../../../data/result-supplements/2026-12-06-official-identity.json";
import venloOfficialVoid from "../../../data/analysis/venlo-2043058-official-void.json";
import {applyVerifiedFixtureSupplement} from "../../verified-fixture-supplement.js";
import {flagPendingArchiveResults,filterPendingArchiveResults,resolvedArchiveResultCorrections} from "../../archive-result-sync.js";
import {buildResultRecoveryQueue,mergeResultRecoveryQueues} from "../../result-recovery.js";

export const dynamic="force-dynamic";

type RawReport={
 sourceFetchedAt?:string;marketTotalGoalProbabilities?:number[];dataQuality?:unknown;
 id?:string;officialMatchId?:string;salesDate?:string;kickoffAt?:string;homeTeamId?:string;awayTeamId?:string;homeTeamCode?:string;awayTeamCode?:string;officialMappingStatus?:string;marketEligibility?:Record<string,unknown>;league?:string;time?:string;matchDate?:string;home?:string;away?:string;matchStatus?:string;isMock?:boolean;sourceUpdatedAt?:string;
 predictionId?:string;inputSnapshotId?:string;baseModelVersion?:string;calibrationVersion?:string;predictionGeneratedAt?:string;fullScoreDistribution?:Array<{score?:string;probability?:number}>;shadowFullScoreDistribution?:Array<{score?:string;probability?:number}>;shadowHadProbabilities?:Array<{score?:string;probability?:number}>;scores?:Array<{score?:string;probability?:number}>;oddsScores?:Array<{score?:string;probability?:number}>;marketProbabilities?:number[];intelligenceScores?:Array<{score?:string;probability?:number}>;intelligenceCoverage?:number;appliedIntelligenceWeight?:number;aiSummary?:string;aiRisk?:string;probabilities?:{home?:number;draw?:number;away?:number};expectedGoals?:{home?:number;away?:number};
 layers?:{oddsBaseline?:{fullScoreDistribution?:Array<{score?:string;probability?:number}>;probabilities?:{home?:number;draw?:number;away?:number}};intelligenceOutput?:{scores?:Array<{score?:string;probability?:number}>;coverage?:number;summary?:string;risk?:string;evidence?:unknown[]};fusionOutput?:{fullScoreDistribution?:Array<{score?:string;probability?:number}>;probabilities?:{home?:number;draw?:number;away?:number};hhad?:number[];totalGoals?:number[];halfFull?:number[]}};inputHash?:string;parameters?:unknown;
 marketSignal?:{modeledHhad?:number[];modeledTotalGoals?:number[];modeledHalfFull?:number[];officialHandicap?:string;rawProbabilities?:number[]};consensus?:{agreement?:string};missingCompanies?:unknown[];companies?:unknown[];
};
type RawSnapshot={schemaVersion?:number;recordType?:string;snapshotId?:string;immutable?:boolean;predictionId?:string;version?:unknown;scheduledAt?:string;capturedAt?:string;upstreamUpdatedAt?:string;scheduledTime?:string;sourceFetchedAt?:string;decisionTiming?:string;reports?:RawReport[];aiProvider?:string;purchasePlans?:unknown;inputHash?:string;officialMatches?:unknown[]};
type CaptureEvidence={startedAt?:string;completedAt?:string;captureTiming?:string;includedInStrictEvaluation?:boolean;qualityStatus?:string;cutoffStatus?:string;sourceCoverage?:unknown};
type Supplement={recordId?:string;kind?:"ai-review"|"purchase-plans"|"result-correction";baseSnapshotId?:string;inputPredictionId?:string;outputPredictionId?:string;createdAt?:string;aiCompletedAt?:string;decisionTiming?:string;includedInPreMatchEvaluation?:boolean;provider?:string;version?:unknown;reports?:RawReport[];plans?:unknown};
type RawPurchaseSnapshot=CaptureEvidence & {recordType?:string;immutable?:boolean;snapshotId?:string;scheduledAt?:string;capturedAt?:string;sourceFetchedAt?:string;predictionId?:string;contentHash?:string;previousSnapshotId?:string;planSet?:{plans?:unknown[];[key:string]:unknown}};

const directory=join(process.cwd(),"data","prediction-snapshots");
const purchaseDirectory=join(process.cwd(),"data","purchase-plan-snapshots");
// 线上 Worker 只加载预先生成的紧凑索引。原始快照和 AI 补充文件仍完整保留在
// data/prediction-snapshots 供本地审计，但不得逐个 eager import 到 128MB Worker。
const bundledIndexFiles=import.meta.glob<{snapshots?:unknown[];resultCache?:Record<string,unknown>;purchasePlanSnapshots?:unknown[]}>("../../../data/generated-prediction-snapshot-index.json",{eager:true,import:"default"});
const toPurchaseSnapshot=(record:RawPurchaseSnapshot)=>record.recordType==="purchase-plan-snapshot"&&record.immutable===true&&record.snapshotId&&record.planSet?.plans?.length?{snapshotId:record.snapshotId,scheduledAt:record.scheduledAt,capturedAt:record.capturedAt,startedAt:record.startedAt,completedAt:record.completedAt,captureTiming:record.captureTiming,includedInStrictEvaluation:record.includedInStrictEvaluation,qualityStatus:record.qualityStatus,cutoffStatus:record.cutoffStatus,sourceCoverage:record.sourceCoverage,sourceFetchedAt:record.sourceFetchedAt,predictionId:record.predictionId,contentHash:record.contentHash,previousSnapshotId:record.previousSnapshotId,planSet:{...record.planSet,snapshotId:record.snapshotId,contentHash:record.contentHash}}:null;
// Serve a deduplicated projection; immutable on-disk snapshots remain unchanged.
const withoutDuplicateTickets=(snapshot:Record<string,unknown>)=>{
 const planSet=snapshot.planSet;
 if(!planSet||typeof planSet!=="object"||!Array.isArray((planSet as {plans?:unknown[]}).plans))return snapshot;
 return {...snapshot,planSet:{...planSet,plans:deduplicatePurchasePlans((planSet as {plans:unknown[]}).plans)}};
};
async function readPurchaseSnapshotsFromDisk(){
 try{
  const names=(await readdir(purchaseDirectory)).filter(name=>name.endsWith(".json"));
  return (await Promise.all(names.map(async name=>{
   try{return toPurchaseSnapshot(JSON.parse(await readFile(join(purchaseDirectory,name),"utf8")) as RawPurchaseSnapshot)}catch{return null}
  }))).filter((record):record is NonNullable<ReturnType<typeof toPurchaseSnapshot>>=>record!==null);
 }catch{return [] as Array<NonNullable<ReturnType<typeof toPurchaseSnapshot>>>}
}
const labelFor=(slot:string)=>`${slot.slice(0,2)}:${slot.slice(2)}批次`;
const number=(value:unknown)=>Number.isFinite(Number(value))?Number(value):0;
const withDerivedTotalGoals=<T extends {fullScore?:string;totalGoalsResult?:string}>(result:T)=>{
 if(result.totalGoalsResult)return result;
 const score=/^(\d{1,2}):(\d{1,2})$/.exec(String(result.fullScore||"").trim());
 if(!score)return result;
 const goals=Number(score[1])+Number(score[2]);
 return {...result,totalGoalsResult:goals>=7?"7+":String(goals),totalGoalsResultBasis:"derived_from_verified_full_score"};
};

function toSnapshot(raw:RawSnapshot & CaptureEvidence,fileName:string,supplements:Supplement[]=[]){
 const matched=fileName.match(/^(\d{4}-\d{2}-\d{2})_((?:[01]\d|2[0-3])[0-5]\d)(?:\.raw)?\.json$/);
 if(!matched||!Array.isArray(raw.reports))return null;
 const [date,slot]=matched.slice(1);
 const snapshotId=raw.snapshotId||`${date}-${slot}`;
 const linked=supplements.filter(record=>record.baseSnapshotId===snapshotId).sort((a,b)=>String(a.createdAt||"").localeCompare(String(b.createdAt||"")));
 const ai=linked.filter(record=>record.kind==="ai-review"&&record.includedInPreMatchEvaluation===true&&Array.isArray(record.reports)).at(-1);
 const reports=ai?.reports||raw.reports;
 const plan=linked.filter(record=>record.kind==="purchase-plans"&&record.includedInPreMatchEvaluation===true).at(-1);
 const scheduledAt=String(raw.scheduledAt||`${date}T${slot.slice(0,2)}:${slot.slice(2)}:00+08:00`);
 return {
  startedAt:raw.startedAt,completedAt:raw.completedAt,captureTiming:raw.captureTiming,includedInStrictEvaluation:raw.includedInStrictEvaluation,
  snapshotId,immutable:raw.immutable===true,schemaVersion:raw.schemaVersion||1,predictionId:ai?.outputPredictionId||raw.predictionId,basePredictionId:raw.predictionId,version:ai?.version||raw.version,date,scheduledAt,capturedAt:String(raw.capturedAt||""),upstreamUpdatedAt:String(raw.upstreamUpdatedAt||raw.sourceFetchedAt||""),sourceFetchedAt:String(raw.sourceFetchedAt||raw.capturedAt||scheduledAt),aiCompletedAt:String(ai?.aiCompletedAt||""),decisionTiming:ai?.decisionTiming||raw.decisionTiming||"unknown",scheduleLabel:`${labelFor(slot).replace("批次","")} 计划批次，${raw.capturedAt?new Date(raw.capturedAt).toLocaleTimeString("zh-CN",{timeZone:"Asia/Shanghai",hour:"2-digit",minute:"2-digit",hour12:false}):"--:--"} 实际完成`,storageOrigin:"server",aiProvider:ai?.provider||raw.aiProvider||"",purchasePlans:plan?.plans||raw.purchasePlans,inputHash:raw.inputHash||"",supplements:linked.map(({reports,...record})=>({...record,hasReports:Boolean(reports?.length)})),
  matches:reports.filter(report=>report.id&&report.home&&report.away).map(report=>({
   marketTotalGoalProbabilities:report.marketTotalGoalProbabilities,dataQuality:report.dataQuality,
   predictionId:String(report.predictionId||raw.predictionId||""),inputSnapshotId:String(report.inputSnapshotId||""),baseModelVersion:String(report.baseModelVersion||""),calibrationVersion:String(report.calibrationVersion||""),predictionGeneratedAt:String(report.predictionGeneratedAt||raw.capturedAt||""),fullScoreDistribution:(report.layers?.fusionOutput?.fullScoreDistribution||report.fullScoreDistribution||report.scores||[]).map(point=>({score:String(point.score||""),probability:number(point.probability)})).filter(point=>point.score),expectedGoals:{home:number(report.expectedGoals?.home),away:number(report.expectedGoals?.away)},appliedIntelligenceWeight:number(report.appliedIntelligenceWeight),id:String(report.id),officialMatchId:String(report.officialMatchId||""),salesDate:String(report.salesDate||""),kickoffAt:String(report.kickoffAt||""),homeTeamId:String(report.homeTeamId||""),awayTeamId:String(report.awayTeamId||""),homeTeamCode:String(report.homeTeamCode||""),awayTeamCode:String(report.awayTeamCode||""),officialMappingStatus:String(report.officialMappingStatus||""),marketEligibility:report.marketEligibility,league:String(report.league||""),time:String(report.time||""),matchDate:String(report.matchDate||report.time||""),home:String(report.home),away:String(report.away),matchStatus:String(report.matchStatus||""),isMock:Boolean(report.isMock),
   oddsScores:(report.layers?.oddsBaseline?.fullScoreDistribution||report.oddsScores||[]).map(point=>({score:String(point.score||""),probability:number(point.probability)})).filter(point=>point.score),marketHadProbabilities:(()=>{const values=report.layers?.oddsBaseline?.probabilities;return values?[{score:"胜",probability:number(values.home)},{score:"平",probability:number(values.draw)},{score:"负",probability:number(values.away)}]:Array.isArray(report.marketProbabilities)&&report.marketProbabilities.length===3?["胜","平","负"].map((score,index)=>({score,probability:number(report.marketProbabilities?.[index])})):Array.isArray(report.marketSignal?.rawProbabilities)&&report.marketSignal.rawProbabilities.length===3?["胜","平","负"].map((score,index)=>({score,probability:number(report.marketSignal?.rawProbabilities?.[index])})):[]})(),
   intelligenceScores:(report.layers?.intelligenceOutput?.scores||report.intelligenceScores||[]).map(point=>({score:String(point.score||""),probability:number(point.probability)})).filter(point=>point.score),intelligenceCoverage:number(report.layers?.intelligenceOutput?.coverage??report.intelligenceCoverage),aiSummary:String(report.layers?.intelligenceOutput?.summary||report.aiSummary||""),aiRisk:String(report.layers?.intelligenceOutput?.risk||report.aiRisk||""),
   combinedScores:(report.layers?.fusionOutput?.fullScoreDistribution||report.fullScoreDistribution||report.scores||[]).map(point=>({score:String(point.score||""),probability:number(point.probability)})).filter(point=>point.score),shadowFullScoreDistribution:(report.shadowFullScoreDistribution||[]).map(point=>({score:String(point.score||""),probability:number(point.probability)})).filter(point=>point.score),shadowHadProbabilities:(report.shadowHadProbabilities||[]).map(point=>({score:String(point.score||""),probability:number(point.probability)})).filter(point=>point.score),inputHash:String(report.inputHash||report.inputSnapshotId||""),parameters:report.parameters,
   hadProbabilities:[{score:"胜",probability:number(report.layers?.fusionOutput?.probabilities?.home??report.probabilities?.home)},{score:"平",probability:number(report.layers?.fusionOutput?.probabilities?.draw??report.probabilities?.draw)},{score:"负",probability:number(report.layers?.fusionOutput?.probabilities?.away??report.probabilities?.away)}],
   hhadProbabilities:Array.isArray(report.marketSignal?.modeledHhad)&&report.marketSignal.modeledHhad.length===3?["让胜","让平","让负"].map((score,index)=>({score,probability:number(report.marketSignal?.modeledHhad?.[index])})):undefined,
   totalGoalProbabilities:Array.isArray(report.marketSignal?.modeledTotalGoals)?["0球","1球","2球","3球","4球","5球","6球","7+球"].map((score,index)=>({score,probability:number(report.marketSignal?.modeledTotalGoals?.[index])})):undefined,
   halfFullProbabilities:Array.isArray(report.marketSignal?.modeledHalfFull)?["胜胜","胜平","胜负","平胜","平平","平负","负胜","负平","负负"].map((score,index)=>({score,probability:number(report.marketSignal?.modeledHalfFull?.[index])})):undefined,handicap:String(report.marketSignal?.officialHandicap||""),
   confidence:report.consensus?.agreement==="较一致"?82:64,completeness:Math.max(1,10-(report.missingCompanies?.length||0)),singleModel:true,sourceFetchedAt:String(report.sourceFetchedAt||raw.sourceFetchedAt||raw.capturedAt||""),generatedAt:String(raw.capturedAt||"")
  }))
 };
}

export async function GET(request:Request){
 try{
  const view=new URL(request.url).searchParams.get("view");
  const durableProjection=await readHandoffProjection(Object.values(bundledIndexFiles)[0]||{});
  const bundledIndex=durableProjection.index as {resultSync?:{identityConflicts?:Array<Record<string,unknown>>;identityResolutions?:Array<Record<string,unknown>>;recoveryQueue?:Array<Record<string,unknown>>};snapshots?:Array<Record<string,unknown>>;resultCache?:Record<string,unknown>;purchasePlanSnapshots?:Array<Record<string,unknown>>};
  const bundledSnapshots=Array.isArray(bundledIndex.snapshots)?bundledIndex.snapshots:[];
  const bundledMigratedSnapshots=bundledSnapshots.filter(snapshot=>snapshot.storageOrigin==="migrated-browser");
  const officialProjection=applyVerifiedFixtureSupplement(bundledIndex,officialIdentityResults);
  const identityConflicts=officialProjection.identityConflicts;
  const bundledResultCache={...officialProjection.resultCache,...(venloOfficialVoid.result?.officialMatchId?{"official|2043058":venloOfficialVoid.result}:{})};
  const verifiedResultCache=Object.fromEntries(recoveredResults.results.map(result=>[`official|${result.matchId}`,withDerivedTotalGoals(result)]));
  const recoveryIdentityIds=identityConflicts.map((row:Record<string,unknown>)=>String(row.officialMatchId||row.matchId||"")).filter(Boolean);
  const resultCache=filterPendingArchiveResults({...verifiedResultCache,...bundledResultCache},[{matches:recoveryIdentityIds.map((officialMatchId:string)=>({officialMatchId,resultIdentityPending:true}))}]);
  const resolvedCorrections=resolvedArchiveResultCorrections(resultCache,officialProjection.identityResolutions,identityConflicts);
  const resultResolvedIdentityIds=Object.keys(resolvedCorrections).map(key=>key.slice(9));
  const resultCorrections={...resolvedCorrections,...Object.fromEntries(Object.keys(verifiedResultCache).filter(key=>key in resultCache).map(key=>[key,resultCache[key]])),...(resultCache["official|2043058"]?{"official|2043058":resultCache["official|2043058"]}:{})};
  const resultRecoveryQueue=mergeResultRecoveryQueues(bundledIndex.resultSync?.recoveryQueue||[],[],Object.values(resultCache),recoveryIdentityIds);
  const resultProjection={resultCache,resultCorrections,resultResolvedIdentityIds,resultRecoveryQueue,resultIdentityPendingIds:recoveryIdentityIds};
  if(view==="model-comparison-results")return NextResponse.json(resultProjection,{headers:{"Cache-Control":"no-store, max-age=0"}});
  const bundledPurchaseSnapshots=Array.isArray(bundledIndex.purchasePlanSnapshots)?bundledIndex.purchasePlanSnapshots:[];
  const diskPurchaseSnapshots=await readPurchaseSnapshotsFromDisk();
  const purchasePlanSnapshots=Array.from(new Map([...bundledPurchaseSnapshots,...diskPurchaseSnapshots].filter(record=>record&&typeof record==="object"&&"snapshotId" in record).map(record=>[String(record.snapshotId),record])).values()).map(withoutDuplicateTickets).sort((a,b)=>String(b.capturedAt||"").localeCompare(String(a.capturedAt||"")));
  if(view==="purchase-matches"){
    const date=new URL(request.url).searchParams.get("date") || "";
    if(!/^\d{4}-\d{2}-\d{2}$/.test(date))return NextResponse.json({error:"请选择有效销售日"},{status:400});
    const {collectManualMatches}=await import("../../manual-purchase.js");
    const matches=collectManualMatches({archive:{snapshots:bundledSnapshots,purchasePlanSnapshots}}).filter(match=>match.salesDate===date);
    return NextResponse.json({matches},{headers:{"Cache-Control":"no-store, max-age=0"}});
  }
  if(view==="recommendations")return NextResponse.json({snapshots:[],purchasePlanSnapshots,...resultProjection,persistenceStatus:durableProjection.status,persistenceError:durableProjection.error||null,storage:diskPurchaseSnapshots.length?"disk+bundle-index":"bundle-index"},{headers:{"Cache-Control":"no-store, max-age=0"}});
  let disk:Array<ReturnType<typeof toSnapshot>>=[];
  try{
   const allNames=await readdir(directory),supplementNames=allNames.filter(name=>name.includes(".supplement."));
   const diskSupplements=(await Promise.all(supplementNames.map(async name=>{try{return JSON.parse(await readFile(join(directory,name),"utf8")) as Supplement}catch{return null}}))).filter(Boolean) as Supplement[];
   const names=allNames.filter(name=>/^\d{4}-\d{2}-\d{2}_(?:[01]\d|2[0-3])[0-5]\d(?:\.raw)?\.json$/.test(name));
   disk=await Promise.all(names.map(async name=>{
   try{return toSnapshot(JSON.parse(await readFile(join(directory,name),"utf8")) as RawSnapshot,name,diskSupplements);}catch{return null}
   }));
  }catch{/* Worker 运行时使用已打包快照；Node 运行时额外读取最新磁盘文件。 */}
  const diskSnapshots=Array.from(new Map(disk.filter(Boolean).map(snapshot=>[snapshot!.snapshotId,snapshot])).values()).sort((a,b)=>String(b!.capturedAt||b!.sourceFetchedAt).localeCompare(String(a!.capturedAt||a!.sourceFetchedAt)));
  const sourceSnapshots=diskSnapshots.length?diskSnapshots:bundledSnapshots;
  if(view==="sources")return Response.json({snapshots:flagPendingArchiveResults(sourceSnapshots,identityConflicts,resultResolvedIdentityIds),...resultProjection,purchasePlanSnapshots,persistenceStatus:durableProjection.status,persistenceError:durableProjection.error||null},{headers:{"Cache-Control":"no-store, max-age=0"}});
  const decisionRows=selectOfficialDecisionRows(sourceSnapshots);
  const snapshots=Array.from(new Set(decisionRows.map(row=>row.salesDate))).map(date=>{
   const rows=decisionRows.filter(row=>row.salesDate===date).sort((a,b)=>String(a.match.id).localeCompare(String(b.match.id),"zh-CN",{numeric:true}));
   const completedAt=rows.map(row=>row.capturedAt).sort().at(-1)||"";
   return{snapshotId:`${date}-official-decision-v1`,immutable:true,schemaVersion:3,predictionId:`decision-${date}-v1`,date,scheduledAt:"",capturedAt:completedAt,sourceFetchedAt:completedAt,upstreamUpdatedAt:completedAt,decisionTiming:"pre_match",scheduleLabel:`每日正式复盘 · ${rows.length}场（按规定决策时点合并）`,storageOrigin:"server",matches:rows.map(row=>({...row.match,decisionTargetAt:row.targetAt,selectedSnapshotId:row.snapshot.snapshotId,selectedScheduledAt:row.scheduledAt,selectedCapturedAt:row.capturedAt,decisionPolicy:"latest_not_after_official_target_v1"}))};
  }).sort((a,b)=>b.date.localeCompare(a.date));
  const snapshotKey=(snapshot:Record<string,unknown>)=>`${snapshot.date}|${snapshot.sourceFetchedAt}|${snapshot.predictionId||"legacy"}`;
  const baseSnapshots=diskSnapshots.length?Array.from(new Map([...(snapshots as unknown as Array<Record<string,unknown>>),...bundledMigratedSnapshots].map(snapshot=>[snapshotKey(snapshot),snapshot])).values()):bundledSnapshots;
  const recoverySnapshots=buildArchiveRecoverySnapshots(baseSnapshots,purchasePlanSnapshots);
  const responseSnapshots=[...recoverySnapshots,...baseSnapshots].sort((a,b)=>String(b.capturedAt||b.sourceFetchedAt).localeCompare(String(a.capturedAt||a.sourceFetchedAt)));
  return NextResponse.json({snapshots:flagPendingArchiveResults(responseSnapshots,identityConflicts,resultResolvedIdentityIds),...resultProjection,purchasePlanSnapshots,persistenceStatus:durableProjection.status,persistenceError:durableProjection.error||null,storage:diskSnapshots.length||diskPurchaseSnapshots.length?"disk+bundle-migration":"bundle-index"},{headers:{"Cache-Control":"no-store, max-age=0"}});
 }catch(error){
  return NextResponse.json({snapshots:[],error:error instanceof Error?error.message:"快照读取失败"},{status:500,headers:{"Cache-Control":"no-store, max-age=0"}});
 }
}
