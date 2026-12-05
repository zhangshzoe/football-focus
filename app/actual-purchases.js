import {normalizePurchaseTime} from "./purchase-time.js";
import {settlePurchasePlan} from "./actual-plan-settlement.js";
import { MARKET_META, PURCHASE_PLAN_DEFINITIONS } from './purchase-plan-engine.js';
import { cashResult } from './purchase-doubling.js';

export const ACTUAL_PURCHASE_MAX_BYTES = 150000;
export const isActualPurchaseId = value => typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
const fail = message => { throw new Error(message); };
const date = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0,10) === value;
const canonical = value => JSON.stringify(value && typeof value === 'object' ? Array.isArray(value) ? value.map(v=>JSON.parse(canonical(v))) : Object.fromEntries(Object.keys(value).sort().map(k=>[k,JSON.parse(canonical(value[k]))])) : value);
export const actualPurchaseFingerprint = canonical;

export function validateActualPurchase(value) {
  if (!value || typeof value !== 'object' || new TextEncoder().encode(JSON.stringify(value)).length > ACTUAL_PURCHASE_MAX_BYTES) fail('实购记录无效或内容过大');
  const record = JSON.parse(JSON.stringify(value));
  if (!isActualPurchaseId(record.id)) fail('实购编号必须为有效UUID');
  const purchaseTime=normalizePurchaseTime(record.purchasedAt,record.purchasedAtPrecision);
  record.purchasedAt=purchaseTime.purchasedAt;
  if (typeof record.note !== 'string' || record.note.length > 1000) fail('备注最多1000字');
  const s = record.source;
  const entryMode=record.entryMode || 'recommendation',custom=['manual','screenshot'].includes(entryMode);
  if(!['recommendation','manual','screenshot'].includes(entryMode))fail('录入方式无效');
  let copiedFrom;
  if(record.copiedFrom!==undefined){
    const lineage=record.copiedFrom, historical=lineage?.source;
    const fields=['sourceId','sourceKind','batch','capturedAt','date','planId','planTitle'];
    if(!custom || !lineage || !isActualPurchaseId(lineage.recordId) || lineage.recordId.toLowerCase()===record.id.toLowerCase() || typeof lineage.purchasedAt!=='string' || !Number.isFinite(Date.parse(lineage.purchasedAt)) || !historical || !fields.every(k=>typeof historical[k]==='string' && historical[k].length>0 && historical[k].length<=500) || !['archive','legacy','manual','local','self-selected','screenshot'].includes(historical.sourceKind) || !date(historical.date) || !Number.isFinite(Date.parse(historical.capturedAt)))fail('复制来源无效');
    copiedFrom={recordId:lineage.recordId,...normalizePurchaseTime(lineage.purchasedAt,lineage.purchasedAtPrecision),source:Object.fromEntries(fields.map(k=>[k,historical[k]]))};
  }
  if (!s || !['sourceId','sourceKind','batch','capturedAt','date','planId','planTitle'].every(k=>typeof s[k] === 'string' && s[k].length > 0 && s[k].length <= 500) || !date(s.date) || !Number.isFinite(Date.parse(s.capturedAt))) fail('推荐来源批次不完整');
  if (!(custom ? [entryMode==='manual'?'self-selected':'screenshot'] : ['archive','legacy','manual','local']).includes(s.sourceKind)) fail('推荐来源类型无效');
  const original = record.originalPlan, plan = record.plan;
  for(const candidate of [original,plan])for(const item of candidate?.items || [])if(!item.picks?.length && typeof item.pick === 'string')item.picks=[{pick:item.pick,odd:item.odd}];
  if (!original || !plan || !(custom ? s.planId==='manual-ticket' : PURCHASE_PLAN_DEFINITIONS.some(d=>d.id === s.planId)) || original.id !== s.planId || plan.id !== s.planId || original.status === 'unavailable') fail('购买组合无效');
  if(custom && (!/^manual-purchase-/.test(s.sourceId) || !isActualPurchaseId(s.sourceId.slice(16)) || s.batch !== (entryMode==='manual'?'自选录入':'截图录入') || canonical(original)!==canonical(plan)))fail('自选或截图票面必须核对后冻结保存');
  if (!Array.isArray(original.items) || original.items.length < 1 || original.items.length > 8 || !Array.isArray(plan.items) || plan.items.length !== original.items.length) fail('购买比赛与推荐不一致');
  const seen = new Set(); let count = 1;
  if(plan.passName && plan.passName !== `${original.items.length}串1` && !(original.items.length===1 && ['单关','单场'].includes(plan.passName)))fail('暂仅支持单关或N串1，请拆分其他过关票');
  for (let i=0;i<original.items.length;i++) {
    const item = original.items[i], bought = plan.items[i], meta = MARKET_META[item.market];
    if (typeof item.officialMatchId !== 'string' || !/^\d{1,20}$/.test(item.officialMatchId) || !date(item.salesDate || item.matchDate) || !meta || original.items.length > meta.maxPass) fail('比赛编号、日期或玩法无效');
    if(custom && (!item.home || !item.away || !Number.isFinite(Date.parse(item.kickoffAt))))fail('自选比赛须包含可核对的球队与开球时间');
    if(custom && item.market==='hhad' && (item.handicap===undefined || item.handicap===null || item.handicap==='' || !Number.isSafeInteger(Number(item.handicap))))fail('让球玩法须保留官方已知让球盘口');
    if (seen.has(item.officialMatchId)) fail('同一赛事不能重复购买在同一组合内');
    seen.add(item.officialMatchId);
    if (!Array.isArray(item.picks) || !item.picks.length || item.picks.length > meta.labels.length || !Array.isArray(bought.picks) || bought.picks.length !== item.picks.length) fail('购买选项与推荐不一致');
    const labels = new Set();
    for(let j=0;j<item.picks.length;j++) {
      const pick = item.picks[j], actual = bought.picks[j];
      if (!meta.labels.includes(pick.pick) || labels.has(pick.pick)) fail('投注选项无效或重复');
      labels.add(pick.pick);
      if (typeof pick.odd !== 'number' || !Number.isFinite(pick.odd) || pick.odd <= 0 || typeof actual.odd !== 'number' || !Number.isFinite(actual.odd) || actual.odd <= 0) fail('成交赔率必须为正有限数字');
    }
    count *= item.picks.length;
  }
  const expected = structuredClone(original);
  expected.items.forEach((item,i)=>item.picks.forEach((pick,j)=>{pick.odd=plan.items[i].picks[j].odd;}));
  if (canonical(expected) !== canonical(plan)) fail('只能修改推荐选项的成交赔率');
  if (!Number.isSafeInteger(record.multiplier) || record.multiplier < 1) fail('投注倍数必须为正整数');
  const cents = count * 200 * record.multiplier;
  if (!Number.isSafeInteger(cents) || typeof record.stake !== 'number' || Math.round(record.stake * 100) !== cents || record.stake * 100 !== cents) fail('金额必须等于组合注数×2元×投注倍数');
  return {id:record.id,...(record.entryMode ? {entryMode}:{}),...(copiedFrom?{copiedFrom}:{}),...purchaseTime,note:record.note,source:s,originalPlan:original,plan,multiplier:record.multiplier,stake:cents/100};
}

export function settleActualPurchase(record, results, options = {}) {
  const valid = validateActualPurchase(record);
  const baseStake = valid.stake / valid.multiplier;
  const sanitized = (results || []).map(result=>{
    const copy={...result};
    if(copy.hadResult && !MARKET_META.had.labels.includes(copy.hadResult))delete copy.hadResult;
    if(copy.hhadResult && !['胜','平','负','让胜','让平','让负'].includes(copy.hhadResult))delete copy.hhadResult;
    if(copy.scoreResult && !MARKET_META.score.labels.includes(copy.scoreResult) && !/^\d{1,2}:\d{1,2}$/.test(copy.scoreResult))delete copy.scoreResult;
    if(copy.fullScore && !/^\d{1,2}:\d{1,2}$/.test(copy.fullScore))delete copy.fullScore;
    if(copy.halfScore && !/^\d{1,2}:\d{1,2}$/.test(copy.halfScore))delete copy.halfScore;
    // A photographed ticket may use a different handicap from the current feed.
    // For a confirmed ticket line, settle that line using the verified final score.
    const bought=valid.plan.items.find(item=>item.handicapSource==='ticket-confirmed' && item.market==='hhad' && String(copy.officialMatchId || copy.matchId)===item.officialMatchId && [item.salesDate,item.matchDate].includes(copy.date || copy.matchDate));
    if(bought && ['manual','screenshot'].includes(valid.entryMode)){
      if(copy.fullScore){const [home,away]=copy.fullScore.split(':').map(Number),difference=home+Number(bought.handicap)-away;copy.hhadResult=difference>0?'胜':difference<0?'负':'平';}
      else if(copy.handicap===undefined || copy.handicap===null || String(copy.handicap).trim()==='' || Number(copy.handicap)!==Number(bought.handicap))delete copy.hhadResult;
    }
    return copy;
  });
  const cleanPlan=structuredClone(valid.plan);
  for(const item of cleanPlan.items)for(const field of ['halfScore','finalScore','actual','result','settlementState','settlementOdd'])delete item[field];
  const pendingIds=new Set(options.pendingIds || []);
  for(const item of cleanPlan.items)if(pendingIds.has(item.officialMatchId))item.resultIdentityPending=true;
  const settled = settlePurchasePlan({...cleanPlan,status:'pending',stake:baseStake},sanitized,options);
  settled.items=settled.items.map(item=>{
    const result=!item.resultIdentityPending && sanitized.find(r=>String(r.officialMatchId || r.matchId) === item.officialMatchId && [item.salesDate,item.matchDate].includes(r.date || r.matchDate));
    return {...item,...(result?.halfScore ? {halfScore:result.halfScore}: {})};
  });
  const cash = cashResult(settled);
  const returnedCents=cash ? cash.returned * BigInt(valid.multiplier) : null;
  const safeReturn=returnedCents !== null && returnedCents <= BigInt(Number.MAX_SAFE_INTEGER);
  const actualReturn = safeReturn ? Number(returnedCents)/100 : null;
  const amountPending=(!cash && ['won','corrected_won','void_won'].includes(settled.status)) || (returnedCents !== null && !safeReturn);
  return {...settled,simulatedReturn:amountPending ? null : settled.simulatedReturn,status:cash?.outcome === 'refund' ? 'refunded' : amountPending ? 'amount_pending' : settled.status,stake:valid.stake,actualReturn,profit:safeReturn ? (Number(returnedCents)-Math.round(valid.stake*100))/100 : null};
}
