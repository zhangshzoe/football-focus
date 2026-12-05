import {isActualPurchaseId,actualPurchaseFingerprint} from '../actual-purchases.js';
import {basketballWinningCode} from './settlement.js';
import {BASKETBALL_RESULT_VERIFICATION,BASKETBALL_RESULTS_URL} from './results.js';
export {isActualPurchaseId,actualPurchaseFingerprint};
export const BASKETBALL_ACTUAL_MAX_BYTES=100000;
const fail=message=>{throw new Error(message);};
const day=value=>typeof value==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(value)&&Number.isFinite(Date.parse(value))&&new Date(value).toISOString().slice(0,10)===value;
const text=(value,max=120)=>typeof value==='string'&&value.trim().length>0&&value.length<=max;
const codes={mnl:['h','a'],hdc:['h','a'],hilo:['h','l'],wnm:['w1','w2','w3','w4','w5','w6','l1','l2','l3','l4','l5','l6']};
export function validateBasketballActualPurchase(value){
  if(!value||typeof value!=='object'||new TextEncoder().encode(JSON.stringify(value)).length>BASKETBALL_ACTUAL_MAX_BYTES)fail('篮球实购记录无效或过大');
  if(!isActualPurchaseId(value.id)||value.sport!=='basketball')fail('篮球实购编号或运动类型无效');
  if(!['manual','screenshot','recommendation'].includes(value.entryMode))fail('篮球录入方式无效');
  if(typeof value.purchasedAt!=='string'||!Number.isFinite(Date.parse(value.purchasedAt)))fail('购买时间无效');
  if(typeof value.note!=='string'||value.note.length>1000)fail('备注最多1000字');
  const source=value.source;
  if(!source||!['sourceId','batch','planTitle'].every(k=>text(source[k],500))||!day(source.date)||!Number.isFinite(Date.parse(source.capturedAt)))fail('购买来源信息不完整');
  if(value.entryMode==='recommendation'&&!text(source.planId,120))fail('推荐方案编号缺失');
  if(!Array.isArray(value.legs)||value.legs.length<1||value.legs.length>8)fail('支持单关或最多8串1');
  if(![`${value.legs.length}串1`,...(value.legs.length===1?['单关','单场']:[])].includes(value.passName))fail('请核对单关或N串1过关方式');
  const seen=new Set();let count=1;
  const legs=value.legs.map(item=>{
    if(!item||!day(item.salesDate)||!text(item.matchNum)||!text(item.home)||!text(item.away)||!codes[item.marketKey])fail('比赛日期、场号、球队或玩法无效');
    if(item.matchId!==undefined&&item.matchId!==''&&!/^\d{1,20}$/.test(item.matchId))fail('官方比赛ID无效');
    for(const side of ['home','away'])if(item[`${side}TeamId`]!==undefined&&item[`${side}TeamId`]!==''&&!/^\d{1,20}$/.test(item[`${side}TeamId`]))fail('官方球队ID无效');
    const key=JSON.stringify([item.salesDate,item.matchNum]);if(seen.has(key))fail('同一组合不能重复选择同一比赛');seen.add(key);
    const line=item.line??null;if(['hdc','hilo'].includes(item.marketKey)?typeof line!=='number'||!Number.isFinite(line)||Math.abs(line%1)!==.5||item.marketKey==='hilo'&&line<=0:line!==null)fail('让分或大小分必须保留票面半分盘口');
    if(!Array.isArray(item.options)||!item.options.length||item.options.length>codes[item.marketKey].length)fail('所选结果无效');
    const options=item.options.map(option=>{if(!codes[item.marketKey].includes(option.code)||!text(option.label)||typeof option.odd!=='number'||option.odd<=1||option.odd>100000||!/^\d+(?:\.\d{1,6})?$/.test(String(option.odd)))fail('投注选项或成交SP无效');return {code:option.code,label:option.label,odd:option.odd};});
    if(new Set(options.map(x=>x.code)).size!==options.length)fail('投注选项重复');count*=options.length;
    if(count>4096)fail('组合注数过多');
    if(item.kickoffAt&&!Number.isFinite(Date.parse(item.kickoffAt)))fail('开赛时间无效');
    return {matchId:item.matchId||'',matchNum:item.matchNum.trim(),salesDate:item.salesDate,kickoffAt:item.kickoffAt||'',league:typeof item.league==='string'?item.league.slice(0,120):'',home:item.home.trim(),away:item.away.trim(),...(item.homeTeamId?{homeTeamId:item.homeTeamId}:{}),...(item.awayTeamId?{awayTeamId:item.awayTeamId}:{}),marketKey:item.marketKey,line,options};
  });
  if(!Number.isSafeInteger(value.multiplier)||value.multiplier<1||value.multiplier>1000000)fail('投注倍数须为1至100万的整数');
  const cents=count*200*value.multiplier;if(!Number.isSafeInteger(cents)||typeof value.stake!=='number'||value.stake!==cents/100)fail('票面金额须等于注数×2元×倍数');
  return {id:value.id,sport:'basketball',entryMode:value.entryMode,purchasedAt:new Date(value.purchasedAt).toISOString(),note:value.note,source:{sourceId:source.sourceId,batch:source.batch,capturedAt:new Date(source.capturedAt).toISOString(),date:source.date,planTitle:source.planTitle,...(source.planId?{planId:source.planId}:{})},passName:value.legs.length===1?'单关':value.passName,multiplier:value.multiplier,stake:value.stake,legs};
}
const normal=v=>String(v||'').normalize('NFKC').replace(/\s/g,'');
function aliases(match,side){
  const values=[match[side]];
  if(match.teamIdentity?.status==='verified'&&match.teamIdentity?.policyVersion==='basketball-official-names-v1')values.push(match[`${side}TeamAbbName`],match[`${side}TeamAllName`]);
  return values.filter(Boolean).map(normal);
}
function resultFor(leg,history){
  const conflict=reason=>({status:'conflict',reason});
  const teamsAgree=(a,b)=>['home','away'].every(side=>!a[`${side}TeamId`]||!b[`${side}TeamId`]||String(a[`${side}TeamId`])===String(b[`${side}TeamId`]));
  const matches=(history.records||[]).flatMap(r=>r.snapshot?.matches||[]).filter(m=>m.salesDate===leg.salesDate&&m.matchNum===leg.matchNum&&(!leg.matchId||String(m.id)===leg.matchId));
  // A known fixture that fails identity checks must block the result fallback.
  if(matches.some(m=>m.status==='conflict'||m.teamIdentity?.status==='conflict'||!teamsAgree(leg,m)||leg.league&&m.league!==leg.league||leg.kickoffAt&&m.kickoffAt!==leg.kickoffAt||!['home','away'].every(side=>aliases(m,side).includes(normal(leg[side])))))return conflict('官方比赛身份、球队ID、联赛或开赛时间与票面不一致');
  const ids=[...new Set(matches.map(m=>String(m.id)))];if(ids.length>1)return {status:'conflict',reason:'场号或球队对应多个比赛，请核对'};
  const match=matches[0];
  const candidates=(history.results||[]).filter(r=>r.salesDate===leg.salesDate&&r.matchNum===leg.matchNum&&(!leg.matchId||String(r.matchId)===leg.matchId)&&(!match||String(r.matchId)===String(match.id)));
  if(!candidates.length)return {status:'pending',reason:'尚未取得身份一致的官方赛果'};
  if(candidates.some(r=>!teamsAgree(leg,r)||match&&!teamsAgree(match,r)||(leg.league||match?.league)&&r.league!==(leg.league||match.league)||r.kickoffAt&&(leg.kickoffAt||match?.kickoffAt)&&r.kickoffAt!==(leg.kickoffAt||match.kickoffAt)||!['home','away'].every(side=>normal(r[side])===normal(leg[side])||match&&aliases(match,side).includes(normal(leg[side]))&&normal(r[side])===normal(match[side]))))return conflict('官方赛果球队ID、联赛、开赛时间或双方名称与票面不一致');
  if(leg.kickoffAt&&!match&&candidates.some(r=>r.kickoffAt!==leg.kickoffAt))return {status:'pending',reason:'缺少可核对票面开赛时间的官方比赛留档'};
  const unique=[...new Map(candidates.map(r=>[JSON.stringify(r),r])).values()];if(unique.length!==1)return {status:'conflict',reason:'赛果存在冲突，待核验'};
  const result=unique[0];let official=false;try{const u=new URL(result.sourceUrl);official=u.origin==='https://webapi.sporttery.cn'&&u.pathname===new URL(BASKETBALL_RESULTS_URL).pathname;}catch{}
  if(result.sport!=='basketball'||result.verification!==BASKETBALL_RESULT_VERIFICATION||!official||!Number.isFinite(Date.parse(result.fetchedAt))||![leg.salesDate,String(leg.kickoffAt||match?.kickoffAt||'').slice(0,10)].includes(result.matchDate))return {status:'conflict',reason:'赛果缺少官方核验凭据或日期不符'};
  if(result.status!=='verified')return {status:result.status==='conflict'?'conflict':'pending',reason:result.reason};
  if(result.outcome==='void'&&['0','2'].includes(result.officialStatus)&&(result.officialStatus==='0'||['取消','无效场次'].includes(result.officialFinalScore)))return {...result,status:'void'};
  if(result.outcome!=='final'||result.officialStatus!=='2')return {status:'pending',reason:'官方赛果尚待确认'};
  return result;
}
function cents(odds){let n=200n,d=1n;for(const odd of odds){const [integer,part='']=String(odd).split('.');n*=BigInt(integer+part);d*=10n**BigInt(part.length);}let v=n/d;const r=n%d;if(r*2n>d||r*2n===d&&v%2n===1n)v++;return v;}
export function settleBasketballActualPurchase(value,history={}){
  const record=validateBasketballActualPurchase(value),legs=record.legs.map(leg=>{const r=resultFor(leg,history);let status=r.status,winningCode=null;if(status==='verified'){winningCode=basketballWinningCode(leg.marketKey,leg.line,r.homeScore,r.awayScore);status=winningCode?leg.options.some(x=>x.code===winningCode)?'won':'lost':'conflict';}return {...leg,status,winningCode,homeScore:r.homeScore??null,awayScore:r.awayScore??null,resultReason:r.reason||null};});
  const base={legs,stake:record.stake,checkedAt:new Date().toISOString(),actualReturn:null,profit:null};
  if(legs.some(l=>l.status==='conflict'))return {...base,status:'conflict'};
  if(legs.some(l=>l.status==='lost'))return {...base,status:'lost',actualReturn:0,profit:-record.stake};
  if(legs.some(l=>l.status==='pending'))return {...base,status:'pending'};
  let combinations=[[]];for(const leg of legs){const options=leg.status==='void'?leg.options.map(()=>1):leg.options.filter(o=>o.code===leg.winningCode).map(o=>o.odd);combinations=combinations.flatMap(c=>options.map(o=>[...c,o]));}
  const returned=combinations.reduce((sum,odds)=>sum+cents(odds),0n)*BigInt(record.multiplier);if(returned>BigInt(Number.MAX_SAFE_INTEGER))return {...base,status:'conflict',resultReason:'返还金额超出安全计算范围'};
  return {...base,status:legs.every(l=>l.status==='void')?'void':'won',actualReturn:Number(returned)/100,profit:(Number(returned)-Math.round(record.stake*100))/100};
}
export function checkBasketballRecommendation(record,history){
  if(record.entryMode!=='recommendation')return;
  const batch=history.records?.find(r=>r.recordId===record.source.sourceId),plan=batch?.plans?.find(p=>p.id===record.source.planId);
  if(!plan||batch.date!==record.source.date||batch.capturedAt!==record.source.capturedAt||plan.legs.length!==record.legs.length)fail('推荐批次不存在或与原始留档不一致');
  for(let i=0;i<plan.legs.length;i++){
    const a=plan.legs[i],b=record.legs[i],match=batch.snapshot?.matches?.find(m=>String(m.id)===a.matchId);
    if(!['matchId','matchNum','home','away','kickoffAt','marketKey'].every(k=>a[k]===b[k])||a.options.length!==b.options.length||a.options.some((o,j)=>o.code!==b.options[j].code)||b.salesDate!==(match?.salesDate||batch.date)||b.league&&match&&b.league!==match.league||['home','away'].some(side=>b[`${side}TeamId`]&&(a[`${side}TeamId`]||match?.[`${side}TeamId`])&&b[`${side}TeamId`]!==(a[`${side}TeamId`]||match[`${side}TeamId`])))fail('购买场次或选项与推荐批次不一致');
  }
  record.source.batch=batch.slot;record.source.planTitle=plan.title;
}
