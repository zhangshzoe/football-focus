import { collectFocusRecommendations } from './focus-recommendations.js';
import { PURCHASE_PLAN_DEFINITIONS } from './purchase-plan-engine.js';
import { resultCandidateDates } from './result-recovery.js';

export function collectPurchaseSources(options = {}) {
  return collectFocusRecommendations({...options, moduleIds:PURCHASE_PLAN_DEFINITIONS.map(plan=>plan.id)})
    .filter(row=>row.plan.status !== 'unavailable' && row.plan.items?.length > 0);
}

export function sourceForPurchase(row) {
  return {sourceId:row.sourceId, sourceKind:row.sourceKind, batch:row.batch,
    capturedAt:row.capturedAt, date:row.planSet.date, planId:row.plan.id,
    planTitle:row.plan.title || PURCHASE_PLAN_DEFINITIONS.find(plan=>plan.id===row.plan.id)?.title || row.plan.id,
    ...(row.planSet.contentHash ? {contentHash:row.planSet.contentHash} : {})};
}

const dateOnly = value => String(value || '').match(/\d{4}-\d{2}-\d{2}/)?.[0] || '';
const resultKey = row => `${row.officialMatchId || row.matchId || row.id}|${dateOnly(row.date || row.matchDate)}`;

// Purchases can be entered retrospectively. Unlike recommendation replay, this has
// no 29-day cutoff. Explicit refresh also checks already settled dates for corrections.
/**
 * @param {any[]} records
 * @param {any[]} cached
 * @param {{refresh?:boolean, signal?:AbortSignal, fetcher?:typeof fetch, now?:number}} options
 */
export async function loadActualPurchaseResults(records, cached = [], {refresh = false, signal, fetcher = globalThis.fetch, now = Date.now()} = {}) {
  const known = new Set(cached.map(resultKey)), dates = new Set();
  const today = new Date(now + 8*3600000).toISOString().slice(0,10);
  for (const record of records) for (const item of record.plan.items) {
    const candidates = resultCandidateDates(item,item.salesDate || record.source?.date || '').filter(date=>date<=today);
    if (Date.parse(item.kickoffAt) + 3*3600000 > now) continue;
    if (refresh || !candidates.some(date=>known.has(`${item.officialMatchId}|${date}`))) for (const date of candidates) dates.add(date);
  }
  const fresh = [], failedDates = [], ordered = [...dates].sort().reverse();
  for (let index=0; index<ordered.length; index+=3) {
    if (signal?.aborted) throw new Error('读取已取消');
    await Promise.all(ordered.slice(index,index+3).map(async date=>{
      try {
        const response = await fetcher(`/api/sporttery/results?date=${date}`,{cache:'no-store',signal});
        const body = await response.json();
        if (!response.ok || !Array.isArray(body.results)) throw new Error('赛果读取失败');
        fresh.push(...body.results);
      } catch (error) {if (signal?.aborted) throw error; failedDates.push(date);}
    }));
  }
  return {results:[...new Map([...cached,...fresh].map(row=>[resultKey(row),row])).values()], failedDates};
}
