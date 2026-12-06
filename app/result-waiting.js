// Presentation only. A schedule cannot establish a result or a postponement.
export function splitWaitingResults(queue, snapshots, now = Date.now()) {
  const kickoffs = new Map();
  for (const snapshot of snapshots) for (const match of snapshot.matches || []) {
    const value = String(match.kickoffAt || "");
    if (!match.officialMatchId || !/(?:Z|[+-]\d\d:\d\d)$/i.test(value)) continue;
    const key = (match.salesDate || snapshot.date) + "|" + match.officialMatchId;
    const kickoff = Date.parse(value);
    kickoffs.set(key, kickoffs.has(key) && kickoffs.get(key) !== kickoff ? NaN : kickoff);
  }
  const missing = [], waiting = [];
  for (const row of queue) {
    const start = kickoffs.get(row.salesDate + "|" + row.officialMatchId);
    if (!row.evidence && ["source_not_returned","source_error"].includes(row.reason) &&
        Number.isFinite(start) && now < start + 105 * 60_000) {
      waiting.push({...row, start, label: now < start ? "未到计划开赛时间" : "已到计划开赛时间，等待终场赛果"});
    } else missing.push(row);
  }
  return {missing, waiting};
}
