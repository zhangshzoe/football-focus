import {createHash} from 'node:crypto';
import {settleActualPurchase,actualPurchaseFingerprint,isActualPurchaseId} from './actual-purchases.js';
import {resultCandidateDates,resultIdentityMatches} from './result-recovery.js';
import {fetchSportteryResults} from './sporttery-results-service.js';
const day=time=>new Date(time+8*3600000).toISOString().slice(0,10);
const hash=value=>createHash('sha256').update(actualPurchaseFingerprint(value)).digest('hex');
export async function settleActualPurchasesDue(store,user,{cursor='',manual=false,now=Date.now(),fetchResults=fetchSportteryResults}={}){
  if(cursor&&!isActualPurchaseId(cursor))throw new Error('分页游标无效');
  const rows=await store.records(user,cursor,26),page=rows.slice(0,25),cache=new Map(),failedDates=new Set(),dueRows=[];let checked=0,updated=0,deferred=0;
  for(const row of page){
    const record=JSON.parse(row.payload_json),previous=await store.get(user,row.id);
    const legs=record.plan.items;
    const due=manual || day(Date.parse(record.purchasedAt))<day(now);
    const ended=legs.some(item=>Number.isFinite(Date.parse(item.kickoffAt)) && Date.parse(item.kickoffAt)+3*3600000<=now);
    if(!due || !ended || (!manual && previous?.actualReturn!==null && previous?.actualReturn!==undefined && Date.parse(previous.firstSettledAt || previous.checkedAt)<now-7*86400000))continue;
    const dates=[...new Set(legs.flatMap(item=>resultCandidateDates(item,item.salesDate||record.source.date)).filter(date=>date<=day(now)))];
    dueRows.push({row,record,previous,legs,dates});
    for(const date of dates)if(!cache.has(date))cache.set(date,await store.dateCache(user,date));
  }
  // Never-fetched dates first, then the oldest attempt. A failing early date cannot
  // starve later tickets; failed attempts retain the old evidence and rotate too.
  const wanted=[...cache.keys()].filter(date=>!cache.get(date)?.attemptedAt || Date.parse(cache.get(date).attemptedAt)<=now-3600000).sort((a,b)=>(cache.get(a)?.attemptedAt||'').localeCompare(cache.get(b)?.attemptedAt||'')||a.localeCompare(b));
  await Promise.all(wanted.slice(0,3).map(async date=>{
    const previous=cache.get(date);let value;
    try{value={results:(await fetchResults(date)).results,checkedAt:new Date(now).toISOString(),attemptedAt:new Date(now).toISOString(),failed:false};}
    catch{failedDates.add(date);value={...previous,results:previous?.results||[],attemptedAt:new Date(now).toISOString(),failed:true};}
    cache.set(date,value);await store.dateCache(user,date,value);
  }));
  for(const {row,record,previous,legs,dates} of dueRows){
    if(dates.some(date=>!cache.get(date)?.checkedAt || cache.get(date)?.failed || wanted.slice(3).includes(date)))deferred++;
    const results=dates.flatMap(date=>cache.get(date)?.results||[]);
    const verified=results.filter(result=>legs.some(item=>resultIdentityMatches(result,item,item.salesDate||record.source.date)));
    const identityBlocked=legs.filter(item=>results.some(result=>String(result.officialMatchId||result.matchId)===String(item.officialMatchId)&&resultCandidateDates(item,item.salesDate||record.source.date).includes(result.date)&&!resultIdentityMatches(result,item,item.salesDate||record.source.date))).map(item=>String(item.officialMatchId));
    const current=settleActualPurchase(record,verified,{now,pendingIds:identityBlocked});checked++;
    if(dates.some(date=>cache.get(date)?.failed) && previous?.actualReturn!==null && previous?.actualReturn!==undefined)continue;
    if(current.actualReturn===null && previous?.actualReturn!==null && previous?.actualReturn!==undefined)continue;
    const outcomeHash=hash({status:current.status,actualReturn:current.actualReturn,items:current.items.map(item=>({officialMatchId:item.officialMatchId,actual:item.actual||'',finalScore:item.finalScore||'',halfScore:item.halfScore||'',state:item.settlementState,result:item.result}))});
    const version=previous?.outcomeHash===outcomeHash ? previous.version : hash({outcomeHash,previousVersion:previous?.version||''});
    const won=['won','corrected_won','void_won'].includes(current.status);
    const changedSettlement=previous?.actualReturn!==null && previous?.actualReturn!==undefined && (previous.actualReturn!==current.actualReturn || previous.status!==current.status);
    const failed=dates.some(date=>cache.get(date)?.failed),complete=dates.every(date=>cache.get(date)?.checkedAt && !cache.get(date)?.failed && !wanted.slice(3).includes(date));
    const checkedAt=complete ? dates.map(date=>cache.get(date).checkedAt).sort().at(-1) : previous?.checkedAt || null;
    const settlement={...current,version,outcomeHash,checkedAt,lastAttemptAt:new Date(now).toISOString(),sourceStatus:complete?'verified':failed?'failed':'deferred',firstSettledAt:previous?.firstSettledAt || (current.actualReturn!==null?new Date(now).toISOString():null),unread:version===previous?.version ? previous.unread : won || changedSettlement};
    await store.save(user,row.id,settlement,previous);if(version!==previous?.version)updated++;
  }
  return {checked,updated,deferred,failedDates:[...failedDates],nextCursor:rows.length>25?page.at(-1).id:null,nextRun:deferred>0};
}
export async function actualPurchasesSettlementStatus(store,user,{cursor=''}={}){
  if(cursor&&!isActualPurchaseId(cursor))throw new Error('分页游标无效');
  const rows=await store.records(user,cursor,101),page=rows.slice(0,100);let settled=0,unread=0;
  for(const row of page){const value=await store.get(user,row.id);if(value?.actualReturn!==null&&value?.actualReturn!==undefined)settled++;if(value?.unread)unread++;}
  return {records:page.length,settled,unread,nextCursor:rows.length>100?page.at(-1).id:null};
}
