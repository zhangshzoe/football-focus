import {validResultDate,resultIdentityMatches} from "./result-recovery.js";
/** @typedef {{id:string,matchId?:string,officialMatchId?:string,date:string,home:string,away:string,fullScore:string,halfScore?:string,handicap:string}} ArchiveResult */

export function archiveResultDateRange(today) {
  return { earliest: "0001-01-01", today };
}

export function sameArchiveResult(result, match, date) {
  return /^\d+:\d+$/.test(String(result.fullScore || "")) && resultIdentityMatches(result, match, date);
}

/** One page visit owns one session. Explicit retries re-fetch dates with unresolved matches. */
export function createArchiveResultSync(fetchImpl = globalThis.fetch) {
  /** @type {Map<string, {promise:Promise<void>, results:ArchiveResult[], error:string, complete:boolean}>} */
  const dates = new Map();
  return async function sync(candidateDates, today, retry = false) {
    const range = archiveResultDateRange(today);
    const candidates = [...new Set(candidateDates)].filter(validResultDate);
    const queryDates = candidates.filter(day => day >= range.earliest && day <= today);
    let requested = 0;
    for (const day of queryDates) {
      const existing = dates.get(day);
      if (existing && !(retry && existing.complete)) continue;
      const entry = { promise: Promise.resolve(), results: /** @type {ArchiveResult[]} */ ([]), error: "", complete: false };
      // Store before awaiting so overlapping effects share the same request.
      dates.set(day, entry);
      requested++;
      entry.promise = (async () => {
        try {
          const response = await fetchImpl(`/api/sporttery/results?date=${day}`, { cache: "no-store" });
          const data = await response.json();
          if (!response.ok) throw new Error(data.error || `HTTP ${response.status}`);
          if (!Array.isArray(data.results)) throw new Error("赛果响应格式异常");
          entry.results = data.results.filter(result => result && (/^\d+:\d+$/.test(String(result.fullScore || "")) || result.statusEvidence));
        } catch (error) {
          entry.error = `${day}：${error instanceof Error ? error.message : "赛果读取失败"}`;
        } finally {
          entry.complete = true;
        }
      })();
    }
    await Promise.allSettled(queryDates.map(day => dates.get(day).promise));
    return {
      results: queryDates.flatMap(day => dates.get(day).results),
      errors: queryDates.flatMap(day => dates.get(day).error ? [dates.get(day).error] : []),
      retryableDates: queryDates.filter(day => dates.get(day).error || !dates.get(day).results.length),
      outOfRangeDates: candidates.filter(day => day < range.earliest),
      range,
      requested,
    };
  };
}


// Identity conflicts are quarantined by official ID across server and browser evidence.
export function flagPendingArchiveResults(snapshots=[],identityConflicts=[],resolvedIdentityIds=[]){
 const resolved=new Set(resolvedIdentityIds.map(String));
 const ids=new Set(identityConflicts.map(row=>String(row.officialMatchId||row.matchId||"" )).filter(Boolean));
 for(const snapshot of snapshots)for(const match of snapshot.matches||[])if(match.resultIdentityPending&&match.officialMatchId&&!resolved.has(String(match.officialMatchId)))ids.add(String(match.officialMatchId));
 return snapshots.map(snapshot=>({...snapshot,matches:(snapshot.matches||[]).map(match=>ids.has(String(match.officialMatchId||""))?{...match,resultIdentityPending:true}:resolved.has(String(match.officialMatchId||""))&&match.resultIdentityPending?{...match,resultIdentityPending:false}:match)}));
}

export function filterPendingArchiveResults(cache={},snapshots=[]){
 const ids=new Set(snapshots.flatMap(snapshot=>(snapshot.matches||[]).filter(match=>match.resultIdentityPending).map(match=>String(match.officialMatchId||""))).filter(Boolean));
 return Object.fromEntries(Object.entries(cache).filter(([key,result])=>!ids.has(key.startsWith("official|")?key.slice(9):"")&&!ids.has(String(result?.officialMatchId||result?.matchId||""))));
}

// Only explicit official verification may supersede browser result evidence.
export function resolvedArchiveResultCorrections(cache={},resolutions=[],identityConflicts=[]){
 const blocked=new Set(identityConflicts.map(row=>String(row.officialMatchId||row.matchId||"")));
 const corrections={};
 for(const row of resolutions){
  const id=String(row.officialMatchId||""),key=`official|${id}`,result=cache[key];
  if(!id||blocked.has(id)||!Number.isFinite(Date.parse(row.verifiedAt||""))||!/^https:\/\/(?:(?:webapi|www|m)\.sporttery\.cn|cp\.zgzcw\.com)\//i.test(String(row.sourcePage||"")))continue;
  if(result&&String(result.officialMatchId||result.matchId||"")===id&&/^\d+:\d+$/.test(String(result.fullScore||"")))corrections[key]=result;
 }
 return corrections;
}
