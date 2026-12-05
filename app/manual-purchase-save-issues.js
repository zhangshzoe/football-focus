import {isPurchaseDate} from "./purchase-time.js";
import {MARKET_META} from './purchase-plan-engine.js';

// Targets are rendered by ManualPurchaseEntry; keep every missing field separate
// so a correction clears only its own prompt and can be reached directly.
export function manualPurchaseSaveIssues({prefix,mode,date,purchasedAt,purchasedAtPrecision,legs,multiplier,amount,confirmed,enabled,imported,unsupported,recognizedPass,saved=false}) {
  const issues=[],add=(label,field)=>issues.push({label,target:`${prefix}-${field}`});
  if(!enabled)add('登录并读取账号台账后可保存','account');
  if(saved)add('这张票已保存，请选择其他票面','tickets');
  if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||!Number.isFinite(Date.parse(date))||new Date(date).toISOString().slice(0,10)!==date)add('竞彩销售日：请选择有效日期','date');
  if(purchasedAtPrecision==='date'?!isPurchaseDate(purchasedAt):!purchasedAt||!Number.isFinite(Date.parse(`${purchasedAt}+08:00`)))add(purchasedAtPrecision==='date'?'购买日期：请选择并核对实际日期':'购买时间：请补齐实际时间，或选择仅记录日期','purchasedAt');
  if(mode==='screenshot'){
    if(!imported||unsupported)add('过关方式：请核对识别原文后重新解析','rawText');
    else if(!recognizedPass)add('过关方式：请按原票选择','pass');
    else if(recognizedPass!==(legs.length===1?'单关':`${legs.length}串1`))add('过关方式与场数不符：请核对识别原文','rawText');
  }
  if(!legs.length||legs.length>8)add('购买场次：请选择 1 至 8 场','add');
  const seen=new Set();
  for(const [index,leg] of legs.entries()){
    const field=name=>`leg-${index}-${name}`,match=leg.match,meta=MARKET_META[leg.market],picks=leg.picks||[];
    const label=`第 ${index+1} 场${leg.matchCode?`（${leg.matchCode}）`:match?.matchId?`（${match.matchId}）`:''}`;
    if(!match||!/^\d{1,20}$/.test(String(match.officialMatchId||''))||match.salesDate!==date||!match.home||!match.away||!Number.isFinite(Date.parse(match.kickoffAt)))add(`${label} · 赛事：请匹配该销售日的完整真实赛事`,field('match'));
    if(match&&seen.has(String(match.officialMatchId)))add(`${label} · 赛事：与前场重复，请重选`,field('match'));
    if(match)seen.add(String(match.officialMatchId));
    if(!meta)add(`${label} · 玩法：请选择`,field('market'));
    else if(legs.length>meta.maxPass)add(`${label} · 玩法：${meta.name}最多支持${meta.maxPass}串1`,field('market'));
    if(!picks.length)add(`${label} · 投注选项：至少选择一项`,field('picks'));
    else if(meta&&(picks.some(p=>!meta.labels.includes(p.pick))||new Set(picks.map(p=>p.pick)).size!==picks.length))add(`${label} · 投注选项：请重新选择有效且不重复的结果`,field('picks'));
    for(const [pickIndex,pick] of picks.entries())if(!Number.isFinite(Number(pick.odd))||(mode==='screenshot'?Number(pick.odd)<=1:Number(pick.odd)<1))add(`${label} · ${pick.pick} 成交 SP：请填写有效赔率`,field(`odd-${pickIndex}`));
    const handicap=leg.handicap??(mode==='screenshot'?'':match?.handicap)??'';
    if(leg.market==='hhad'&&(String(handicap).trim()===''||!Number.isInteger(Number(handicap))||Math.abs(Number(handicap))>20))add(`${label} · 票面让球：请填写 -20 至 20 的整数`,field('handicap'));
    if(mode==='screenshot'&&leg.review?.reasons?.length&&!leg.reviewed){
      const missingOdd=picks.findIndex(p=>!(Number(p.odd)>1));
      const reviewTarget=!leg.market?'market':leg.market==='hhad'&&String(leg.handicap??'').trim()===''?'handicap':!picks.length?'picks':missingOdd>=0?`odd-${missingOdd}`:'review';
      add(`${label} · 票面核对：请逐场勾选确认`,field(reviewTarget));
    }
  }
  const count=legs.length?legs.reduce((n,leg)=>n*(leg.picks?.length||0),1):0,m=Number(multiplier),stake=2*count*m;
  if(!Number.isSafeInteger(m)||m<1)add('投注倍数：请填写正整数','multiplier');
  if(amount===''||!Number.isFinite(Number(amount))||Number(amount)<=0)add('票面金额：请填写实际金额','amount');
  else if(count&&Number.isSafeInteger(m)&&m>0&&(Number(amount)!==stake||!Number.isSafeInteger(stake*100)))add(`票面金额：应为 ¥${stake.toFixed(2)}，请核对注数和倍数`,'amount');
  if(mode==='screenshot'&&imported?.printedBetCount>0&&count>0&&count!==imported.printedBetCount)add('投注选项：当前注数与票面注数不符','leg-0-picks');
  if(!confirmed)add('总核对：请勾选票面信息确认','confirm');
  return issues;
}
