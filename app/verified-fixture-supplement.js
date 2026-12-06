const idOf=row=>String(row?.officialMatchId||row?.matchId||"");
const score=value=>/^\d+:\d+$/.test(String(value||""));
const conflictFields=["date","archiveHome","archiveAway","resultHome","resultAway","sourcePage"];

// Reviewed evidence resolves only the recorded conflict, never every conflict for an ID.
// This projection is applied after durable replay so old D1/browser flags cannot revive it.
export function applyVerifiedFixtureSupplement(index={},supplement={}){
 const conflicts=index.resultSync?.identityConflicts||[],resolved=supplement.resolvedConflicts||[];
 const resultCache={...index.resultCache};
 const identityConflicts=conflicts.filter(row=>!resolved.some(evidence=>idOf(row)===idOf(evidence)&&conflictFields.every(field=>row[field]===evidence[field])&&(!row.reason||row.reason==="identity_conflict")));
 const identityResolutions=[...(index.resultSync?.identityResolutions||[])];
 for(const result of supplement.results||[]){
  const id=idOf(result),key=`official|${id}`,prior=resultCache[key];
  if(!id||!score(result.fullScore))continue;
  if(prior&&score(prior.fullScore)&&prior.fullScore!==result.fullScore){
   identityConflicts.push({officialMatchId:id,reason:"conflicting_scores",scores:[prior.fullScore,result.fullScore]});
  }
  if(identityConflicts.some(row=>idOf(row)===id))continue;
  const keepHalf=score(prior?.halfScore)&&idOf(prior)===id&&prior.date===result.date&&prior.home===result.home&&prior.away===result.away&&/^https:\/\/(?:(?:webapi|www|m)\.sporttery\.cn|cp\.zgzcw\.com)\//i.test(String(prior.sourcePage||""));
  resultCache[key]={...result,...(keepHalf?{halfScore:prior.halfScore}:{})};
  const resolution=(supplement.identityResolutions||[]).find(row=>idOf(row)===id);
  if(resolution&&!identityResolutions.some(row=>idOf(row)===id))identityResolutions.push(resolution);
 }
 return{resultCache,identityConflicts,identityResolutions};
}
