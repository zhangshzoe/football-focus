// Endpoint and field nesting are taken from the official jc_sgkj.js renderer.
// The renderer lists basketball teams and finalScore in AWAY-HOME order.
export const BASKETBALL_RESULTS_URL='https://webapi.sporttery.cn/gateway/uniform/basketball/getUniformMatchResultV2.qry';
export const BASKETBALL_RESULT_VERIFICATION='official-id-date-teams-v1';
const object=value=>!!value&&typeof value==='object'&&!Array.isArray(value);
const text=value=>typeof value==='string'?value.trim():'';
const normalized=value=>text(value).normalize('NFKC');
const day=value=>text(value).match(/^\d{4}-\d{2}-\d{2}/)?.[0]||'';
const id=value=>typeof value==='number'&&Number.isSafeInteger(value)&&value>0?String(value):typeof value==='string'&&/^[1-9]\d*$/.test(value)?value:'';
const names=(match,side)=>[match?.[side],match?.[`${side}TeamAbbName`],match?.[`${side}TeamAllName`]].map(normalized).filter(Boolean);
const fieldNames=(row,side)=>[row?.[`${side}Team`],row?.[`all${side==='home'?'Home':'Away'}Team`]].map(normalized).filter(Boolean);
const namesAgree=(match,row,side)=>fieldNames(row,side).some(value=>names(match,side).includes(value));
const resultBase=(match,{sourceUrl=BASKETBALL_RESULTS_URL,fetchedAt}={})=>({sport:'basketball',matchId:String(match.id||''),matchNum:text(match.matchNum),salesDate:text(match.salesDate),matchDate:day(match.kickoffAt),league:text(match.league),home:text(match.home),away:text(match.away),homeTeamId:text(match.homeTeamId),awayTeamId:text(match.awayTeamId),status:'pending',outcome:null,homeScore:null,awayScore:null,reason:'尚未取得可核验的官方赛果',sourceUrl,fetchedAt,verification:BASKETBALL_RESULT_VERIFICATION,officialStatus:'',officialFinalScore:''});
const matchScope=(match,row)=>{
  if(id(row.matchId)!==String(match.id)||text(row.matchNumStr)!==text(match.matchNum))return '官方比赛ID或竞彩编号不一致';
  const date=day(row.matchDate);
  if(!date||![day(match.salesDate),day(match.kickoffAt)].includes(date))return '官方赛果日期与留档比赛不一致';
  const league=normalized(row.leagueNameAbbr)||normalized(row.leagueName);
  if(!league||![normalized(match.league),normalized(match.leagueAllName)].includes(league))return '官方赛果联赛与留档比赛不一致';
  if(!namesAgree(match,row,'home')||!namesAgree(match,row,'away'))return '官方赛果主客队名称与留档身份不一致';
  for(const side of ['home','away'])if(row[`${side}TeamId`]!=null&&id(row[`${side}TeamId`])!==text(match[`${side}TeamId`]))return '官方赛果球队ID与留档身份不一致';
  if(match.teamIdentity?.status==='conflict')return '留档球队身份存在冲突';
  return null;
};
function publishedDirection(row,homeScore,awayScore){
  // Cross-check score order using the official published MNL or WNM result.
  // Merely finding two integers is insufficient evidence of a final score.
  const compact=value=>text(value).replace(/\s/g,'');
  const mnl=object(row.mnl)&&!text(row.mnl.resultStatus)?compact(row.mnl.combinationDesc):'';
  const wnm=object(row.wnm)&&!text(row.wnm.resultStatus)?compact(row.wnm.combinationDesc):'';
  const winner=homeScore>awayScore?'h':'a';
  const mnlSide=['主胜','胜'].includes(mnl)?'h':['客胜','主负','负'].includes(mnl)?'a':null;
  const wnmMatch=wnm.match(/^(主(?:胜)?|客(?:胜)?)(1-5|6-10|11-15|16-20|21-25|26\+)$/);
  const difference=Math.abs(homeScore-awayScore),bucket=Math.min(6,Math.ceil(difference/5));
  const expectedRange=['1-5','6-10','11-15','16-20','21-25','26+'][bucket-1];
  if(mnlSide&&mnlSide!==winner)return {conflict:true,verified:false};
  if(wnmMatch&&((wnmMatch[1].startsWith('主')?'h':'a')!==winner||wnmMatch[2]!==expectedRange))return {conflict:true,verified:false};
  return {conflict:false,verified:!!mnlSide||!!wnmMatch};
}
export function verifyBasketballResult(match,rows,provenance){
  const base=resultBase(match,provenance);
  const found=rows.filter(row=>object(row)&&id(row.matchId)===String(match.id));
  if(!found.length)return base;
  const signatures=new Set(found.map(row=>JSON.stringify([row.matchDate,row.matchNumStr,row.homeTeam,row.awayTeam,row.allHomeTeam,row.allAwayTeam,row.status,row.finalScore,row.mnl,row.wnm])));
  if(signatures.size!==1)return {...base,status:'conflict',reason:'同一官方比赛返回相互冲突的赛果记录'};
  const row=found[0],scopeError=matchScope(match,row),officialStatus=String(row.status??''),officialFinalScore=text(row.finalScore);
  const evidence={...base,matchDate:day(row.matchDate),officialStatus,officialFinalScore};
  if(scopeError)return {...evidence,status:'conflict',reason:scopeError};
  const explicitVoid=['无效场次','取消'].includes(officialFinalScore);
  if(officialStatus==='0'||explicitVoid){
    if((officialStatus==='0'&&/^\d+-\d+$/.test(officialFinalScore))||(explicitVoid&&!['0','2'].includes(officialStatus)))return {...evidence,status:'conflict',reason:'官方取消标记与比赛状态或比分矛盾'};
    return {...evidence,status:'verified',outcome:'void',reason:`官方明确${officialFinalScore||'取消'}，该场按无效场次处理`};
  }
  if(['1','3'].includes(officialStatus))return {...evidence,reason:officialStatus==='3'?'官方暂停兑奖，等待确认':'官方待开奖，等待最终结果'};
  if(officialStatus!=='2')return {...evidence,status:'conflict',reason:'官方赛果状态尚未确认，未将未知状态视为完赛'};
  const score=officialFinalScore.match(/^(\d{1,3})-(\d{1,3})$/);
  if(!score)return {...evidence,reason:'官方尚未提供可核验的全场比分'};
  const awayScore=Number(score[1]),homeScore=Number(score[2]);
  if(homeScore===awayScore)return {...evidence,status:'conflict',reason:'篮球全场含加时比分相等，需核验官方结果'};
  const direction=publishedDirection(row,homeScore,awayScore);
  if(direction.conflict)return {...evidence,status:'conflict',reason:'官方全场比分与公布的主客胜负或胜分差矛盾'};
  if(!direction.verified)return {...evidence,reason:'缺少官方已公布胜负或胜分差，暂不确认比分方向与完赛状态'};
  return {...evidence,status:'verified',outcome:'final',homeScore,awayScore,reason:'官方比赛ID、日期、主客身份及公布赛果交叉核验通过（全场含加时）'};
}
export function parseBasketballResultsPage(payload){
  if(!object(payload)||String(payload.errorCode)!=='0'||!object(payload.value)||!Array.isArray(payload.value.matchResult))throw new Error('官方篮球赛果结构无效');
  const value=payload.value,rows=value.matchResult;
  if(!rows.every(object))throw new Error('官方篮球赛果包含无效行');
  const pages=Number(value.pages??(rows.length<30?1:NaN));
  if(!Number.isInteger(pages)||pages<0||pages>30)throw new Error('官方篮球赛果分页缺失或超出核验范围');
  return {rows,pages:Math.max(1,pages),upstreamUpdatedAt:text(value.lastUpdateTime)};
}
async function readPage(url,fetcher,timeoutMs){
  const controller=new AbortController();let timer;
  try{
    const deadline=new Promise((_,reject)=>{timer=setTimeout(()=>{controller.abort();reject(new Error('官方篮球赛果请求超时'));},timeoutMs);});
    return await Promise.race([(async()=>{
      const response=await fetcher(url,{signal:controller.signal,cache:'no-store',credentials:'omit',headers:{Accept:'application/json'}});
      if(!response.ok)throw new Error(response.status===567?'官方赛果接口返回 HTTP 567（源站防护拦截，需上游授权或放行）':`官方赛果接口返回 HTTP ${response.status}`);
      let payload;try{payload=await response.json();}catch{throw new Error('官方赛果接口返回非JSON数据');}
      return parseBasketballResultsPage(payload);
    })(),deadline]);
  }finally{clearTimeout(timer);}
}
export async function fetchBasketballResults({matches,fetcher=globalThis.fetch,now=Date.now,timeoutMs=15000}={}){
  if(!Array.isArray(matches)||matches.length>500)throw new Error('需要有效的留档篮球比赛清单');
  const clock=()=>typeof now==='function'?Number(now()):Number(now),provenance={sourceUrl:BASKETBALL_RESULTS_URL,fetchedAt:new Date(clock()).toISOString()};
  const dates=[...new Set(matches.flatMap(match=>[day(match.salesDate),day(match.kickoffAt)]).filter(Boolean))].sort();
  if(!dates.length)return matches.map(match=>({...resultBase(match,provenance),status:'conflict',reason:'留档比赛日期缺失，未请求官方赛果'}));
  const groups=[];
  for(const date of dates){const group=groups.at(-1);if(group&&Date.parse(date)-Date.parse(group[0])<=30*86400000)group.push(date);else groups.push([date]);}
  const allRows=[];let sourceError='';
  try{
    for(const group of groups){
      let pages=1;
      for(let page=1;page<=pages;page++){
        const url=`${BASKETBALL_RESULTS_URL}?${new URLSearchParams({matchBeginDate:group[0],matchEndDate:group.at(-1),leagueId:'',pageSize:'30',pageNo:String(page),isFix:'0'})}`;
        const parsed=await readPage(url,fetcher,timeoutMs);pages=parsed.pages;allRows.push(...parsed.rows);
      }
    }
  }catch(error){sourceError=error?.name==='AbortError'?'官方篮球赛果请求超时':error instanceof Error?error.message:'官方篮球赛果读取失败';}
  provenance.fetchedAt=new Date(clock()).toISOString();
  return matches.map(match=>{const result=verifyBasketballResult(match,allRows,provenance);return sourceError?{...result,status:result.status==='conflict'?'conflict':'pending',outcome:null,homeScore:null,awayScore:null,reason:`${sourceError}；本轮赛果未完成核验`}:result;});
}
