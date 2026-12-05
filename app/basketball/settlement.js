import {BASKETBALL_RESULT_VERIFICATION,BASKETBALL_RESULTS_URL} from './results.js';

const finite=value=>typeof value==='number'&&Number.isFinite(value);
const time=value=>typeof value==='string'?Date.parse(value):NaN;
const same=(a,b)=>String(a??'')===String(b??'');
const officialUrl=value=>{try{const url=new URL(value);return url.origin==='https://webapi.sporttery.cn'&&url.pathname===new URL(BASKETBALL_RESULTS_URL).pathname;}catch{return false;}};
const output=(leg,status,reason,result)=>({...leg,status,homeScore:result?.homeScore??null,awayScore:result?.awayScore??null,resultReason:reason});
function resultFor(match,results){
  const found=results.filter(result=>same(result?.matchId,match.id));
  if(!found.length)return {status:'pending',reason:'尚未取得官方赛果'};
  if(new Set(found.map(result=>JSON.stringify(result))).size>1)return {status:'conflict',reason:'存在多份不一致的赛果记录'};
  const result=found[0];
  if(result.sport!=='basketball'||result.verification!==BASKETBALL_RESULT_VERIFICATION||!officialUrl(result.sourceUrl)||!Number.isFinite(time(result.fetchedAt)))return {status:'conflict',reason:'赛果来源或核验凭据无效'};
  if(!['matchNum','salesDate','league','home','away'].every(key=>same(result[key],match[key])))return {status:'conflict',reason:'赛果身份与留档比赛不一致'};
  if(![match.salesDate,String(match.kickoffAt||'').slice(0,10)].includes(result.matchDate))return {status:'conflict',reason:'赛果日期与留档比赛不一致'};
  for(const side of ['home','away'])if(match[`${side}TeamId`]&&!same(result[`${side}TeamId`],match[`${side}TeamId`]))return {status:'conflict',reason:'赛果球队ID与留档比赛不一致'};
  return result;
}
export function basketballWinningCode(market,line,homeScore,awayScore){
  if(!Number.isInteger(homeScore)||homeScore<0||!Number.isInteger(awayScore)||awayScore<0||homeScore===awayScore)return null;
  if(market==='mnl')return homeScore>awayScore?'h':'a';
  if(market==='hdc'||market==='hilo'){
    if(!finite(line)||Math.abs(line%1)!==.5||market==='hilo'&&line<=0)return null;
    const value=market==='hdc'?homeScore+line-awayScore:homeScore+awayScore-line;
    return value>0?'h':market==='hdc'?'a':'l';
  }
  if(market==='wnm')return `${homeScore>awayScore?'w':'l'}${Math.min(6,Math.ceil(Math.abs(homeScore-awayScore)/5))}`;
  return null;
}
function settleLeg(leg,snapshotMatches,results){
  const fixtures=snapshotMatches.filter(match=>same(match.id,leg.matchId));
  if(fixtures.length!==1)return output(leg,'conflict','留档快照中缺少唯一的官方比赛');
  const match=fixtures[0];
  if(!['matchNum','home','away','kickoffAt'].every(key=>same(leg[key],match[key]))||match.teamIdentity?.status==='conflict')return output(leg,'conflict','推荐腿身份与留档官方比赛不一致');
  const market=match.markets?.[leg.marketKey];
  if(!market||!['mnl','hdc','hilo','wnm'].includes(leg.marketKey)||!same(leg.line,market.line))return output(leg,'conflict','推荐腿玩法或盘口与留档快照不一致');
  if(!Array.isArray(leg.options)||!leg.options.length||new Set(leg.options.map(option=>option.code)).size!==leg.options.length||leg.options.some(option=>!finite(option.odd)||option.odd<=1||!market.options?.some(official=>official.code===option.code&&official.odd===option.odd)))return output(leg,'conflict','留档选项或SP缺失、重复或不符合原始快照');
  const result=resultFor(match,results);
  if(result.status==='conflict')return output(leg,'conflict',result.reason,result);
  if(result.status!=='verified')return output(leg,'pending',result.reason||'官方结果尚待确认');
  if(result.outcome==='void'){
    if(!['0','2'].includes(result.officialStatus)||result.officialStatus!=='0'&&!['取消','无效场次'].includes(result.officialFinalScore))return output(leg,'conflict','缺少官方明确无效场次标记');
    return output(leg,'void',result.reason,result);
  }
  if(result.outcome!=='final'||result.officialStatus!=='2')return output(leg,'conflict','官方结果不是已确认的全场结果');
  const code=basketballWinningCode(leg.marketKey,leg.line,result.homeScore,result.awayScore);
  if(!code)return output(leg,'conflict','全场比分或留档盘口无效',result);
  return {...output(leg,leg.options.some(option=>option.code===code)?'won':'lost',result.reason,result),winningCode:code};
}
function decimal(value){
  const string=String(value);
  if(!/^\d+(?:\.\d{1,6})?$/.test(string))throw new Error('SP精度或格式无效');
  const [integer,part='']=string.split('.');
  return {n:BigInt(integer+part),d:10n**BigInt(part.length)};
}
// Each original two-yuan bet is rounded independently (half to even).
function ticketCents(odds){
  const fraction=odds.map(decimal).reduce((a,b)=>({n:a.n*b.n,d:a.d*b.d}),{n:200n,d:1n});
  let cents=fraction.n/fraction.d;const remainder=fraction.n%fraction.d;
  if(remainder*2n>fraction.d||remainder*2n===fraction.d&&cents%2n===1n)cents++;
  return Number(cents);
}
function settlePlan(plan,matches,results){
  const legs=Array.isArray(plan.legs)?plan.legs.map(leg=>settleLeg(leg,matches,results)):[];
  const stake=finite(plan.baseStake)?plan.baseStake:0;
  const base={...plan,legs,stake};
  if(legs.length!==2||new Set(legs.map(leg=>leg.matchId)).size!==2||stake!==2*legs.reduce((count,leg)=>count*(leg.options?.length||0),1))return {...base,status:'conflict',returnAmount:null,profit:null,resultReason:'留档组合不是有效的两场单倍2元展开方案'};
  if(legs.some(leg=>leg.status==='conflict'))return {...base,status:'conflict',returnAmount:null,profit:null};
  if(legs.some(leg=>leg.status==='lost'))return {...base,status:'lost',returnAmount:0,profit:-stake};
  if(legs.some(leg=>leg.status==='pending'))return {...base,status:'pending',returnAmount:null,profit:null};
  try{
    let cents=0;
    for(const first of legs[0].options)for(const second of legs[1].options){
      if((legs[0].status==='void'||first.code===legs[0].winningCode)&&(legs[1].status==='void'||second.code===legs[1].winningCode))cents+=ticketCents([legs[0].status==='void'?1:first.odd,legs[1].status==='void'?1:second.odd]);
    }
    if(!Number.isSafeInteger(cents))throw new Error('返还金额超出安全范围');
    const returnAmount=cents/100,status=legs.every(leg=>leg.status==='void')?'void':'won';
    return {...base,status,returnAmount,profit:(cents-Math.round(stake*100))/100};
  }catch(error){return {...base,status:'conflict',returnAmount:null,profit:null,resultReason:error.message};}
}
export function settleBasketballRecord(record,resultsArray=[]){
  const matches=Array.isArray(record?.snapshot?.matches)?record.snapshot.matches:[];
  const results=Array.isArray(resultsArray)?resultsArray:[];
  return {...record,plans:(Array.isArray(record?.plans)?record.plans:[]).map(plan=>settlePlan(plan,matches,results))};
}
