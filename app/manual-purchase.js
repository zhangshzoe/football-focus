import { MARKET_META } from './purchase-plan-engine.js';
import {teamIdentity} from './team-identity.js';

const day=value=>String(value || '').match(/^\d{4}-\d{2}-\d{2}/)?.[0] || '';
/** @param {{archive?:any,sources?:any[],official?:any[]}} options */
export function collectManualMatches({archive={},sources=[],official=[]}={}) {
  const candidates=[
    ...(archive.snapshots || []).flatMap(snapshot=>(snapshot.matches || snapshot.reports || []).map(match=>({...match,salesDate:match.salesDate || snapshot.date}))),
    ...(archive.purchasePlanSnapshots || []).flatMap(wrapper=>(wrapper.planSet?.plans || []).flatMap(plan=>plan.items || [])),
    ...sources.flatMap(row=>row.plan.items || []),...official,
  ];
  const unique=new Map();
  for(const raw of candidates) {
    const officialMatchId=String(raw.officialMatchId || ''), salesDate=day(raw.salesDate || raw.matchDate);
    if(!/^\d{1,20}$/.test(officialMatchId) || !salesDate || !raw.home || !raw.away || raw.isMock)continue;
    const key=`${salesDate}|${officialMatchId}`;
    const matchId=/^周[一二三四五六日天]\d{3}$/.test(raw.matchId || '') ? raw.matchId : raw.id || raw.matchId || officialMatchId;
    unique.set(key,{...unique.get(key),...raw,key,officialMatchId,matchId,salesDate});
  }
  return [...unique.values()].sort((a,b)=>b.salesDate.localeCompare(a.salesDate)||a.matchId.localeCompare(b.matchId,'zh-CN',{numeric:true}));
}

export function matchTicketLeg(leg,matches,date) {
  const code=String(leg.matchCode || '').replace('周天','周日');
  const candidates=matches.filter(match=>match.salesDate===date && String(match.matchId).replace('周天','周日')===code);
  if(candidates.length!==1)return null;
  const match=candidates[0];
  if((leg.home && teamIdentity(leg.home)!==teamIdentity(match.home,match.league)) || (leg.away && teamIdentity(leg.away)!==teamIdentity(match.away,match.league)))return null;
  return match;
}

export function makeManualPurchase({id,entryMode,date,purchasedAt,purchasedAtPrecision=/** @type {string | undefined} */(undefined),multiplier,amount,note='',legs,copiedFrom=/** @type {object | undefined} */(undefined)}) {
  if(!['manual','screenshot'].includes(entryMode))throw new Error('请选择自选或截图录入');
  if(!Array.isArray(legs) || !legs.length || legs.length>8)throw new Error('请选择1至8场比赛');
  const items=legs.map((leg,index)=>{
    const match=leg.match, meta=MARKET_META[leg.market];
    if(!match?.officialMatchId || match.salesDate!==date)throw new Error(`请为第${index+1}场匹配该销售日的真实赛事`);
    if(!meta || !leg.picks?.length)throw new Error(`请填写第${index+1}场的玩法和投注选项`);
    if(legs.length>meta.maxPass)throw new Error(`${meta.name}最多支持${meta.maxPass}串1`);
    const selections=leg.picks.map(pick=>({pick:pick.pick,odd:Number(pick.odd)}));
    if(selections.some(pick=>!meta.labels.includes(pick.pick) || !Number.isFinite(pick.odd) || pick.odd<=0))throw new Error(`请核对第${index+1}场的选项和成交赔率`);
    const handicap=leg.handicap ?? (entryMode==='screenshot'?'':match.handicap) ?? '';
    if(leg.market==='hhad' && (String(handicap).trim()==='' || !Number.isInteger(Number(handicap)) || Math.abs(Number(handicap))>20))throw new Error(`请核对第${index+1}场票面让球`);
    return {officialMatchId:String(match.officialMatchId),matchId:match.matchId,salesDate:date,matchDate:match.matchDate || date,kickoffAt:match.kickoffAt || '',home:match.home,away:match.away,league:match.league || '',market:leg.market,marketName:meta.name,handicap:leg.market==='hhad'?String(Number(handicap)):String(match.handicap ?? ''),...(leg.market==='hhad' && leg.handicap!==undefined?{handicapSource:'ticket-confirmed'}:{}),picks:selections,...(match.resultIdentityPending?{resultIdentityPending:true}:{})};
  });
  if(new Set(items.map(item=>item.officialMatchId)).size!==items.length)throw new Error('同一张组合票不能重复选择同一赛事');
  const betCount=items.reduce((count,item)=>count*item.picks.length,1),stake=2*betCount*Number(multiplier);
  if(!Number.isSafeInteger(Number(multiplier)) || Number(multiplier)<1)throw new Error('投注倍数须为正整数');
  if(amount==='' || amount===undefined || !Number.isFinite(Number(amount)) || Number(amount)!==stake)throw new Error(`票面金额应为 ¥${stake.toFixed(2)}（${betCount}注 × 2元 × ${multiplier}倍），请核对过关方式与选项`);
  const label=entryMode==='screenshot'?'截图录入':'自选录入';
  const title=`${label} · ${items.length===1?'单关':`${items.length}串1`}`;
  const plan={id:'manual-ticket',title,status:'pending',items,betCount,stake:2*betCount};
  return {id,entryMode,purchasedAt,...(purchasedAtPrecision?{purchasedAtPrecision}:{}),note,multiplier:Number(multiplier),stake,...(copiedFrom?{copiedFrom:structuredClone(copiedFrom)}:{}),source:{sourceId:`manual-purchase-${id}`,sourceKind:entryMode==='screenshot'?'screenshot':'self-selected',batch:label,capturedAt:new Date().toISOString(),date,planId:plan.id,planTitle:title},originalPlan:structuredClone(plan),plan};
}
