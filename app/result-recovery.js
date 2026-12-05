import {teamIdentity} from "./team-identity.js";
const day = value => String(value || "").match(/^\d{4}-\d{2}-\d{2}/)?.[0] || "";
export const validResultDate = value => /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(`${value}T00:00:00Z`)) && new Date(`${value}T00:00:00Z`).toISOString().slice(0,10) === value;
export function resultCandidateDates(match, salesDate = "") {
 const kickoff = Date.parse(String(match.kickoffAt || ""));
 const actual = Number.isFinite(kickoff) ? new Intl.DateTimeFormat("en-CA", {timeZone:"Asia/Shanghai",year:"numeric",month:"2-digit",day:"2-digit"}).format(kickoff) : day(match.matchDate || match.time);
 return [...new Set([day(match.salesDate || salesDate), actual].filter(validResultDate))];
}
export function resultIdentityMatches(result, match, salesDate = "") {
 if (match.resultIdentityPending || match.identityPending) return false;
 const id = String(match.officialMatchId || ""), sourceId = String(result.officialMatchId || result.matchId || "");
 if (id ? sourceId !== id : String(result.id) !== String(match.id)) return false;
 const dates = resultCandidateDates(match, salesDate), resultDay = day(result.date);
 if (!dates.includes(resultDay)) return false;
 if (result.salesDate && day(result.salesDate) !== day(match.salesDate || salesDate)) return false;
 // Only exact identities and the reviewed alias registry apply after ID/date checks.
 // Do not use fuzzy name compatibility to recover result records.
 return ["home", "away"].every(field => !match[field] || Boolean(result[field]) && teamIdentity(match[field],match.league) === teamIdentity(result[field],result.league||match.league));
}
// A scoreless terminal result needs both the official void declaration and its rule.
export function isTerminalResult(result) {
 const status = String(result?.status || "").toLowerCase();
 if (/cancel|void|invalid|abandon/.test(status)) return status === "void" && result.voidRule === "odds_one" && result.statusEvidence === "无效场次" && /^https:\/\/(?:webapi|www|m)\.sporttery\.cn\//i.test(String(result.sourcePage || ""));
 return /^\d+:\d+$/.test(String(result?.fullScore || ""));
}
export const RESULT_RECOVERY_LABELS = {identity_conflict:"身份冲突，隔离待核验",source_not_returned:"来源未返回可核验赛果",source_error:"来源请求失败，可重试",postponed:"来源明确标记延期",not_finished:"来源明确标记未完赛"};
export function buildResultRecoveryQueue(entries = [], results = [], today = "9999-12-31", errors = []) {
 const unique = new Map();
 for (const {match, snapshot = {}} of entries) {
  const salesDate = day(match.salesDate || snapshot.date), dates = resultCandidateDates(match, salesDate).filter(date => date <= today);
  if (!dates.length) continue;
  const key = `${salesDate}|${match.officialMatchId || match.id}`;
  if (unique.has(key)) continue;
  if (results.some(result => isTerminalResult(result) && resultIdentityMatches(result,match,salesDate))) continue;
  const related = results.filter(result => resultIdentityMatches(result,match,salesDate));
  const conflict = match.resultIdentityPending || match.identityPending || results.some(result => String(result.officialMatchId || result.matchId || "") === String(match.officialMatchId) && dates.includes(day(result.date)) && !resultIdentityMatches(result,match,salesDate));
  const conflictingResult = results.find(result => String(result.officialMatchId || result.matchId || "") === String(match.officialMatchId) && dates.includes(day(result.date)) && !resultIdentityMatches(result,match,salesDate));
  const evidence = related.find(result => ["postponed","not_finished"].includes(result.status) && result.statusEvidence && result.sourcePage);
  const reason = conflict ? "identity_conflict" : evidence?.status || (errors.some(error => dates.some(date => error.startsWith(date))) ? "source_error" : "source_not_returned");
  unique.set(key,{key,officialMatchId:String(match.officialMatchId || ""),salesDate,dates,home:match.home,away:match.away,reason,label:RESULT_RECOVERY_LABELS[reason],retryable:reason !== "identity_conflict",identityEvidence:conflictingResult?{archiveHome:match.home,archiveAway:match.away,resultHome:conflictingResult.home,resultAway:conflictingResult.away,date:conflictingResult.date,sourcePage:conflictingResult.sourcePage||""}:null,evidence:evidence ? {text:evidence.statusEvidence,sourcePage:evidence.sourcePage}:null});
 }
 return [...unique.values()];
}

/** Merge the display-snapshot queue with the prediction + fixed-ticket persisted queue.
 * settledResults must come from the verified archive cache, after identity quarantine.
 * @param {ReturnType<typeof buildResultRecoveryQueue>} persisted
 * @param {ReturnType<typeof buildResultRecoveryQueue>} current
 * @param {Array<{officialMatchId?:string;matchId?:string;date?:string;fullScore?:string;salesDate?:string}>} settledResults
 * @param {string[]} identityPendingIds
 */
export function mergeResultRecoveryQueues(persisted = [], current = [], settledResults = [], identityPendingIds = []) {
 const blocked = new Set(identityPendingIds.map(String)), unique = new Map();
 for (const row of [...persisted,...current]) {
  const id = String(row.officialMatchId || ""), dates = row.dates?.length ? row.dates : [row.salesDate];
  // A verified old abbreviation does not invalidate a settled cache entry. New source
  // rows still pass resultIdentityMatches before they can enter this cache.
  const settled = id && !blocked.has(id) && settledResults.some(result => isTerminalResult(result) && String(result.officialMatchId || result.matchId || "") === id && dates.includes(day(result.date)) && (!result.salesDate || day(result.salesDate) === row.salesDate));
  if (settled) continue;
  const key = id ? "official|" + id : row.key, prior = unique.get(key);
  unique.set(key,prior?.reason === "identity_conflict" ? prior : {...row,key});
 }
 return [...unique.values()].sort((a,b)=>b.salesDate.localeCompare(a.salesDate)||a.key.localeCompare(b.key));
}
