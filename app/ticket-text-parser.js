// OCR is evidence only: never invent official match IDs, odds or purchase times.
import {enrichFootballLeg} from './football-ticket-evidence.js';
// Join only labelled, fixed-width fields split by OCR spacing. This does not
// repair digits or move prices between matches.
function normalizeTicketFields(text){
 return text.replace(/过\s*关\s*方\s*式/g,'过关方式').replace(/单\s*倍\s*注\s*数/g,'单倍注数')
  .replace(/\((\d{1,2})\s*;\s*(\d{1,2})\)(?=\s*[@\d])/g,'($1:$2)')
  .replace(/(\d[ \t]*场)[ \t]*局([一二三四五六日天][ \t]*\d{3})(?=[ \t]+(?:让球|胜平负|比分|总进球|半全场))/g,'$1周$2')
  .replace(/(主队[ \t]*(?:受让|让)[ \t]*\d{1,2}[ \t]*)[到本天](?=[ \t]*(?:\n|$))/g,'$1球')
  .replace(/(最高(?:可能)?固定奖金\s*[:;]\s*)(\d{1,3})\s*[,;]\s*(\d{3})\s*[,\.]\s*(\d{2})\s*元/g,'$1$2,$3.$4元')
  .replace(/周\s*([一二三四五六日天])\s*(\d)\s*(\d)\s*(\d)(?!\d)/g,'周$1$2$3$4')
  .replace(/(过关方式|单倍注数|合计|总金额|投注金额|倍数)\s*[:：]?\s*\n\s*(?=\d|单场|单关)/g,'$1 ')
  .replace(/(\d{2}[/.]\d{2}[/.]\d{2}\s+\d{1,2})\s*:\s*(\d{2})\s*:\s*(\d{2})(?=\s|$)/g,'$1:$2:$3');
}
const normalize=text=>String(text||'').normalize('NFKC').replace(/(^|\s)第\s*(\d{7})\s*其(?=\s|$)/g,(token,prefix,period)=>{const value=`20${period.slice(0,2)}-${period.slice(2,4)}-${period.slice(4,6)}`,date=new Date(value);return Number.isFinite(date.getTime())&&date.toISOString().slice(0,10)===value?`${prefix}第${period}期`:token;}).replace(/竞\s*彩\s*足\s*球/g,'竞彩足球').replace(/竞\s*彩\s*篮\s*球/g,'竞彩篮球').replace(/大\s*小\s*分/g,'大小分').replace(/@\s*(\d+)\s*[.,]\s*(\d{2,3})(?=\s*元)/g,'@$1.$2').replace(/(主队|客队)\s*;/g,'$1:').replace(/周\s+([一二三四五六日天])/g,'周$1').replace(/让\s*球\s*胜\s*平\s*负/g,'让球胜平负').replace(/胜\s*平\s*负/g,'胜平负').replace(/半\s*全\s*场/g,'半全场').replace(/总\s*进\s*球/g,'总进球');
const basketballMarketPatterns=[['basketballTotal',/大小分/],['basketballMoneyline',/(?<!让分)胜负/]];
const marketPatterns=[['halfFull',/半全场/],['hhad',/让球胜平负/],['had',/(?<!让球)胜平负/],['score',/比分/],['total',/总进球/]];
function ticketParts(text){
 const source=normalizeTicketFields(normalize(text));
 // A new printed title, or a new issue after match content, is a ticket boundary.
 const lines=source.split(/\n/),parts=[];let current=[];
 for(const line of lines){const boundary=/竞\s*彩\s*(?:足|篮)\s*球/.test(line)||/第\s*\d{7}\s*期/.test(line);if(boundary&&/周[一二三四五六日天]\s*\d{3}/.test(current.join('\n'))){parts.push(current.join('\n'));current=[];}current.push(line);}
 if(current.join('\n').trim())parts.push(current.join('\n'));
 return parts;
}
export function parseTicketTextCandidates(text,evidence=[]){const parts=ticketParts(text);return parts.map(part=>parseSingle(part,parts.length===1?evidence:[]));}
export function parseTicketText(text,evidence=[]){const parts=ticketParts(text);if(parts.length<=1)return parseSingle(parts[0]||'',evidence);return {rawText:normalize(text),unsupportedPass:true,passReviewKind:'unsupported',legs:[],warnings:['发现多张票，请分票选择并核对后保存']};}
function parseSingle(source,evidence=[]){
 if(/(?:1场\s*[-—]\s*单场[固国]定|单倍注数\s*[:：;]\s*单场\s*[*#×]\s*1\s*注)/.test(source))source=source.replace(/1场\s*[-—]\s*单场[固国]定/g,'单关').replace(/(单倍注数\s*[:：;]\s*)单场(?=\s*[*#×])/g,'$1单关');
 const warnings=[],recovery=[],result={rawText:source,unsupportedPass:false,legs:[],warnings};
 const basketball=/竞彩篮球/.test(source)||(/大小分/.test(source)&&(/预设总分/.test(source)||(/周[一二三四五六日天]\s*3\d{2}[^\n]*胜负/.test(source)&&/周[一二三四五六日天]\s*3\d{2}[^\n]*大小分/.test(source)&&/客队\s*[:：]\s*[^\n]+?(?:Vs|VS|vs|[yY][sS]+)\s*主队\s*[:：]/.test(source))));if(basketball){result.sport='basketball';result.previewOnly=true;warnings.push('已识别为篮球票，请核对独立票面预览；当前足球台账不能保存篮球票');}
 const date=source.match(/(20\d{2})[-年/.](\d{1,2})[-月/.](\d{1,2})日?/);
 const validDate=value=>{const parsed=new Date(value);return Number.isFinite(parsed.getTime())&&parsed.toISOString().slice(0,10)===value;};
 if(date){const value=`${date[1]}-${date[2].padStart(2,'0')}-${date[3].padStart(2,'0')}`;if(validDate(value)){result.date=value;result.dateEvidence='printed-date';}}
 const time=date&&source.slice(date.index+date[0].length).match(/^[ \tT]+(\d{1,2}):(\d{2})(?::(\d{2}))?/);if(result.date&&time&&Number(time[1])<24&&Number(time[2])<60&&Number(time[3]||0)<60)result.purchasedAt=new Date(`${result.date}T${time[1].padStart(2,'0')}:${time[2]}:${time[3]||'00'}+08:00`).toISOString();
 if(!result.date){const shortDate=source.match(/(?:^|\s)(\d{2})[/.](\d{2})[/.](\d{2})[ \t]+(\d{2}):(\d{2}):(\d{2})(?=\s|$)/);if(shortDate){const value=`20${shortDate[1]}-${shortDate[2]}-${shortDate[3]}`;if(validDate(value)&&Number(shortDate[4])<24&&Number(shortDate[5])<60&&Number(shortDate[6])<60){result.date=value;result.dateEvidence='printed-date';result.purchasedAt=new Date(`${value}T${shortDate[4]}:${shortDate[5]}:${shortDate[6]}+08:00`).toISOString();}}}
 const period=source.match(/第\s*(\d{7})\s*期/);if(period){result.period=period[1];const p=period[1],value=`20${p.slice(0,2)}-${p.slice(2,4)}-${p.slice(4,6)}`;if(!result.date&&validDate(value)){result.date=value;result.dateEvidence='issue-inferred';warnings.push('日期仅由期号推测，请核对；未识别购买时间');}}
 const printedCount=source.match(/共\s*(\d+)\s*注/);if(printedCount)result.printedBetCount=Number(printedCount[1]);
 // The footer prints the total twice. A leg count is never a bet count.
 const footerCount=source.match(/单倍注数\s*[:：;]?\s*(?:[2-8]\s*[xX串×]\s*1|单关|单场)\s*[*#×]\s*(\d+)\s*注/);
 if(footerCount){result.printedFooterBetCount=Number(footerCount[1]);if(result.printedBetCount===undefined){result.printedBetCount=result.printedFooterBetCount;result.printedBetCountEvidence='printed-footer-count';}}
 const multiplier=source.match(/过关方式[^\n]*?(\d+)\s*倍(?!数)/)||source.match(/倍数\s*[:：]?\s*(\d+)/)||source.match(/(\d+)\s*倍(?!数)/);if(multiplier)result.multiplier=Number(multiplier[1]);
 const amount=source.match(/(?:合计|总金额|投注金额|(?<!奖)金额)\s*[:：]?\s*[¥￥]?\s*(\d+(?:\.\d{1,2})?)\s*元/);if(amount)result.amount=Number(amount[1]);
 const multiplierCandidate=source.match(/过关方式[ \t]*[2-8][ \t]*[xX串×][ \t]*[1Il|\]][ \t]+(\d{1,5})[ \t]*[^\d\s]{1,2}?[ \t]*(?:合计|台计)/);
 if(multiplierCandidate)result.headerMultiplierCandidate=Number(multiplierCandidate[1]);
 // A damaged unit is recoverable only on the pass header and only when the
 // independent printed bet count accounts for both visible integers exactly.
 if(result.amount===undefined&&result.printedBetCount>0){
  const line=source.match(/过关方式[ \t]*[2-8][ \t]*[xX串×][ \t]*[1Il|\]][ \t]+(\d{1,5})[ \t]*[^\d\s]{1,2}?[ \t]*(?:合计|台计)[ \t:¥￥]*(\d{1,7})(?![\d.,])(?=[ \t]*(?:[^\d\s]{1,2})[ \t]*(?:\n|$))/);
  if(line){const m=Number(line[1]),a=Number(line[2]);if(m>0&&a===2*m*result.printedBetCount&&(result.amount===undefined||result.amount===a)&&(result.multiplier===undefined||result.multiplier===m)){
   if(result.amount===undefined){result.amount=a;result.amountEvidence='printed-header-count-validated';}
   if(result.multiplier===undefined){result.multiplier=m;result.multiplierEvidence='printed-header-count-validated';}
   warnings.push('票头的金额或倍数单位不清，已按两个印刷数字与票尾注数交叉核对');
  }}
 }
 if(result.multiplier===undefined&&result.amount>0&&result.printedBetCount>0){const candidate=source.match(/过关方式[^\n]*?\s(\d+)\s*[^\d\s]{1,2}\s*合计/);if(candidate&&Number(candidate[1])>0&&Number(candidate[1])*2*result.printedBetCount===result.amount){result.multiplier=Number(candidate[1]);result.multiplierEvidence='printed-amount-count-header-validated';warnings.push('倍数字样不清，已用过关方式行数字、印刷金额和票面注数交叉核验，请核对');}}
 if(result.multiplier>0&&result.printedBetCount>0){result.calculatedAmount=2*result.multiplier*result.printedBetCount;result.calculatedAmountEvidence='printed-count-and-multiplier';}
 const printedReturn=source.match(/(?:本票)?最高(?:可能)?固定奖金\s*[:：;]?\s*((?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d{1,2})?)\s*元/);if(printedReturn)result.printedReturn=Number(printedReturn[1].replace(/,/g,''));
 if(!printedReturn){const commaReturn=source.match(/(?:本票)?最高(?:可能)?固定奖金\s*[:：;]?\s*(\d{1,3}(?:,\d{3})+),(\d{2})\s*元/);if(commaReturn){result.printedReturn=Number(`${commaReturn[1].replace(/,/g,'')}.${commaReturn[2]}`);result.printedReturnEvidence='bounded-comma-decimal';warnings.push('印刷最高奖金的小数逗号按明确千位格式校正，请核对');}}
 if(result.printedReturn===undefined){const decimalReturn=source.match(/(?:本票)?最高(?:可能)?固定奖金\s*[:：;]?\s*(\d{1,6})\s*[.,]\s*(\d{2})\s*元/);if(decimalReturn){result.printedReturn=Number(`${decimalReturn[1]}.${decimalReturn[2]}`);result.printedReturnEvidence='heading-bounded-decimal';warnings.push('票面最高奖金的小数符号或间隔已规范，请核对');}}
 const headerPass=source.match(/过关方式\s*([2-8])\s*[xX串×]\s*1(?=\s|$)/);
 let passText=source;
 if(headerPass&&result.printedBetCount>0&&(result.amount===2*result.printedBetCount*result.multiplier||new RegExp("14"+result.printedBetCount+"\\s*注[;；,， ]+共\\s*"+result.printedBetCount+"\\s*注").test(passText))){const malformed=new RegExp('单倍注数\\s*[:：;]\\s*'+headerPass[1]+'\\s*[xX串×]\\s*14'+result.printedBetCount+'\\s*注');if(malformed.test(passText)){passText=passText.replace(malformed,`单倍注数:${headerPass[1]}x1*${result.printedBetCount}注`);warnings.push('页尾单倍注数分隔符不清，过关方式按独立票头核验，请核对');}}
 const passes=[...new Set([...passText.matchAll(/(?:单关|\d+\s*[串xX*×]\s*\d+|\d+\s*关)/g)].map(m=>m[0].replace(/\s/g,'').replace(/[xX*×]/,'串')))];
 result.unsupportedPass=/胆拖|混合多组|多组投注|组合过关|自由过关/.test(source)||passes.some(p=>p!=='单关'&&!/^[2-8]串1$/.test(p))||passes.length>1;
 if(result.unsupportedPass)result.passReviewKind='unsupported';
 if(!result.unsupportedPass&&passes.length)result.passType=passes[0];
 if(!passes.length){result.passReviewKind=result.passReviewKind||'incomplete';warnings.push('过关方式未识别，请核对票面原文');}
 const header=source.split(/周[一二三四五六日天]\s*\d{3}/)[0];
 const patterns=basketball?basketballMarketPatterns:marketPatterns;
 const globalMarkets=patterns.filter(([,pattern])=>pattern.test(header));
 const globalMarket=!/混合/.test(header)&&globalMarkets.length===1&&(/竞彩(?:足|篮)球/.test(header)||(!basketball&&/单关/.test(source)&&/总进球/.test(header)))?globalMarkets[0]:null;
 const chunks=source.split(/(?=周[一二三四五六日天]\s*\d{3})|(?=第\d+场周[^一二三四五六日天\d\s]\s*\d{3})/),legBodies=new Map();
 for(const chunk of chunks){
  const code=chunk.match(/^(?:第\d+场)?周([^\d\s])\s*(\d{3})/);if(!code)continue;
  const body=chunk.slice(code[0].length).split(/(?:本票|最高|单倍注数|共\s*\d+\s*注|过关方式|倍数|合计|总金额|投注金额|第\s*\d+\s*场)/)[0],leg={matchCode:`周${code[1]==='天'?'日':code[1]}${code[2]}`,picks:[]};
  if(!/^[一二三四五六日天]$/.test(code[1])){leg.originalMatchCode=leg.matchCode;leg.matchCode=`周?${code[2]}`;}
  legBodies.set(leg.matchCode,body);
  const teams=body.match(/主队\s*[:：]\s*([^\n]+?)\s*(?:Vs|VS|vs|[yY][sS]+|对阵)\s*客队\s*[:：]\s*([^\n]+?)(?=\s+(?:让?[胜平负])\s*[@(\[]|\n|$)/);if(teams){leg.home=teams[1].trim();leg.away=teams[2].replace(/\s+(?:让?[胜平负])\s*[@(\[][^\n]*$/,'').trim();}
  const awayFirst=!teams&&body.match(/客队\s*[:：]\s*([^\n]+?)\s*(?:Vs|VS|vs|[yY][sS]+|对阵)\s*主队\s*[:：]\s*([^\n]+?)(?=\n|$)/);if(awayFirst){leg.away=awayFirst[1].trim();leg.home=awayFirst[2].trim();}
  if(basketball){const line=body.match(/预设总分\s*[:：;]\s*(\d+(?:\.\d+)?)(?=[ \t]*(?:\n|$))/);if(line&&Number(line[1])>0&&Number(line[1])<500)leg.totalLine=Number(line[1]);else if(/预设总分/.test(body))warnings.push(`${leg.matchCode}预设总分未完整识别，请核对`);}
  const handicap=body.match(/主队\s*(受让|让)\s*(\d+(?:\.\d+)?)\s*球/);if(handicap)leg.handicap=`${handicap[1]==='受让'?'+':'-'}${handicap[2]}`;
  const markets=patterns.filter(([,pattern])=>pattern.test(body));const market=markets.length===1?markets[0]:markets.length===0?globalMarket:null;
  if(!market){warnings.push(`${leg.matchCode}玩法不明确，请核对`);result.legs.push(leg);continue;}
  leg.market=market[0];
  // Remove headings and team names before looking for selections.
  const selections=body.replace(teams?.[0]||awayFirst?.[0]||'\u0000','').replace(market[1],'').replace(/主队\s*(?:受让|让)\s*\d+(?:\.\d+)?\s*球/g,'');
  const odds='(?:\\s*(?:@|\\(|\\[|SP\\s*[:：]?)\\s*(\\d+(?:\\.\\d+)?)(?!\\d|\\s*[.,;:]\\s*\\d)[)\\]]?)?';
  const pickPatterns={had:'(?:让)?(胜|平|负)',hhad:'(?:让)?(胜|平|负)',score:'(?:^|[\\s+\\(])(?:\\s*)(胜其他|平其他|负其他|\\d{1,2}\\s*:\\s*\\d{1,2})(?!\\d)\\s*(?:\\)|(?=\\s*(?:@|SP|$)))',total:'(?:^|[\\s+])(?:[\\(\\[]\\s*)?([0-6]|7\\+)\\s*球?\\s*(?:[\\)\\]]|(?=\\s*(?:@|\\(|\\[|SP|元|[+]|$)))',halfFull:'(胜胜|胜平|胜负|平胜|平平|平负|负胜|负平|负负)',basketballTotal:'(大|小)',basketballMoneyline:'(胜|负)' };
  for(const match of selections.matchAll(new RegExp(pickPatterns[leg.market]+odds,'g'))){let pick=match[1].replace(/\s/g,'');if(leg.market==='hhad')pick='让'+pick;if(leg.market==='total')pick+='球';if(!leg.picks.some(p=>p.pick===pick)){const p={pick};if(match[2]&&Number(match[2])>1)p.odd=Number(match[2]);leg.picks.push(p);}}
  if(leg.picks.length===1&&leg.picks[0].odd===undefined){
   // Missing @ stays ambiguous. Keep bounded price candidates for later printed-total validation.
   const pickToken=leg.picks[0].pick.replace(/^让/,'');
   const priceLine=selections.match(new RegExp('(?:^|\\n)\\s*(?:让)?'+pickToken+'\\s*([68]\\d+\\s*[.,]\\s*\\d{2,3})\\s*元\\s*(?=\\n|$)'));
   if(priceLine){const token=priceLine[1].replace(/\s/g,'').replace(',','.');recovery.push({leg,values:[...new Set([Number(token),Number(token.slice(1))])].filter(n=>n>1)});}
  }
  if(!leg.picks.length)warnings.push(`${leg.matchCode}投注项未识别`);else if(leg.picks.some(p=>p.odd===undefined))warnings.push(`${leg.matchCode}赔率未明确识别，请核对`);result.legs.push(leg);
 }
 if(!basketball)for(const leg of result.legs){
  enrichFootballLeg(leg,legBodies.get(leg.matchCode)||'',evidence);
  if(leg.market){const stale=warnings.indexOf(`${leg.matchCode}玩法不明确，请核对`);if(stale>=0)warnings.splice(stale,1);}
  if(leg.picks.length){const stale=warnings.indexOf(`${leg.matchCode}投注项未识别`);if(stale>=0)warnings.splice(stale,1);}
 }
 if(new Set(result.legs.map(l=>l.matchCode)).size!==result.legs.length){result.unsupportedPass=true;result.passReviewKind='unsupported';warnings.push('发现同场多组内容，请分票识别');}
 if(result.passType&&(result.passType==='单关'?result.legs.length!==1:Number(result.passType.split('串')[0])!==result.legs.length)){result.unsupportedPass=true;result.passReviewKind=result.passReviewKind||'incomplete';warnings.push('过关场数与已识别场次数不一致，请补全票面');}
 // A one-selection single may offer an estimate for manual review only when
 // the visible three decimal places independently agree with printed money.
 if(!basketball&&!result.unsupportedPass&&result.passType==='单关'&&result.printedBetCount===1&&result.legs.length===1&&result.legs[0].picks.length===1&&result.amount===2*result.multiplier&&result.multiplier>0&&result.printedReturn>0){
  const leg=result.legs[0],pick=leg.picks[0],body=legBodies.get(leg.matchCode)||'',tail=body.match(/[\)\]]\s*[^\d\n@.,;:，；]{1,3}\s*[.,;:，；]\s*(\d{3})\s*元/);
  if(pick.odd===undefined&&!pick.oddCandidates?.length&&tail){const estimate=Math.round(result.printedReturn/result.amount*1000)/1000,possibleReturn=Math.round(2*estimate*100)/100*result.multiplier;
   if(estimate>1&&estimate.toFixed(3).endsWith('.'+tail[1])&&Math.abs(possibleReturn-result.printedReturn)<=result.multiplier*.01+1e-7){pick.oddCandidates=[estimate];pick.oddCandidateEvidence='single-print-maximum-estimate';leg.review=leg.review||{reasons:[],raw:body};leg.review.reasons.push('SP 候选按单关印刷金额估算并与可见小数吻合，请对原票确认');}
  }
 }
 // Even with every other leg at the minimum SP, a candidate cannot return
 // more than the ticket's printed maximum. This only filters candidates.
 const evidenceCount=result.legs.length?result.legs.reduce((count,leg)=>count*leg.picks.length,1):0;
 if(!basketball&&!result.unsupportedPass&&/^[2-8]串1$/.test(result.passType||'')&&result.printedBetCount===evidenceCount&&evidenceCount>0&&result.amount===2*evidenceCount*result.multiplier&&result.multiplier>0&&result.printedReturn>0){
  const maxTolerance=Math.max(1,result.multiplier*.01);
  for(const leg of result.legs)for(const pick of leg.picks){
   if(!pick.oddCandidates?.length)continue;
   const possible=pick.oddCandidates.filter(odd=>Math.floor(2*odd*100+1e-8)/100*result.multiplier<=result.printedReturn+maxTolerance);
   if(possible.length!==pick.oddCandidates.length){pick.oddCandidates=possible;pick.oddCandidateEvidence='printed-maximum-bound';const reason='已排除超过整票最高奖金的 SP 候选，剩余值仍需核对';leg.review=leg.review||{reasons:[],raw:legBodies.get(leg.matchCode)||''};if(!leg.review.reasons.includes(reason))leg.review.reasons.push(reason);}
  }
 }
 // Printed money is an independent constraint, not permission to guess incomplete tickets.
 const oneBet=/共\s*1\s*注/.test(source)&&/单倍注数\s*[:：;]\s*[2-8]\s*[xX串×]\s*1\s*[*#×]\s*1\s*注/.test(source);
 const complete=!basketball&&!result.unsupportedPass&&/^[2-8]串1$/.test(result.passType||'')&&result.legs.every(l=>l.picks.length===1);
 if(complete&&oneBet&&result.amount>0&&result.printedReturn>0){
  const inferredMultiplier=result.amount/2;
  if(result.multiplier===undefined&&Number.isInteger(inferredMultiplier)&&inferredMultiplier>0){result.multiplier=inferredMultiplier;result.multiplierEvidence='printed-amount-one-bet';warnings.push('倍数由印刷金额和共1注校核推得，请核对票面');}
  const unknown=result.legs.filter(l=>l.picks[0].odd===undefined);
  if(unknown.length&&unknown.length<=8&&recovery.length===unknown.length&&result.amount===2*result.multiplier){
   let combos=[[]];for(const item of recovery)combos=combos.flatMap(c=>item.values.map(v=>[...c,v]));
   const matches=combos.filter(values=>{let index=0;const product=result.legs.reduce((n,l)=>n*(l.picks[0].odd??values[index++]),1);const singleCents=Math.floor(2*product*100+1e-8);return singleCents*result.multiplier===Math.round(result.printedReturn*100);});
   if(matches.length===1){recovery.forEach((item,i)=>{item.leg.picks[0].odd=matches[0][i];item.leg.picks[0].oddEvidence='printed-return-validated';const old=warnings.indexOf(`${item.leg.matchCode}赔率未明确识别，请核对`);if(old>=0)warnings.splice(old,1);warnings.push(`${item.leg.matchCode}赔率经票面奖金校核恢复，请核对`);});warnings.push('缺失@的赔率通过印刷金额与最高奖金唯一校核恢复，请逐项核对');}
  }
 }
 // For a single bet, finite alternatives visible on each printed price row
 // may be checked jointly. Multi-selection tickets never enter this branch.
 if(!basketball&&!result.unsupportedPass&&/^[2-8]串1$/.test(result.passType||'')&&result.printedBetCount===1&&result.amount===2*result.multiplier&&result.multiplier>0&&result.printedReturn>0&&result.legs.length===Number(result.passType.split('串')[0])&&result.legs.every(l=>l.picks.length===1)){
  const unknown=result.legs.filter(l=>l.picks[0].odd===undefined),finite=unknown.every(l=>l.picks[0].oddCandidates?.length&&l.picks[0].oddCandidates.length<=4);
  if(unknown.length&&unknown.length<=8&&finite){
   let combinations=[[]];for(const leg of unknown)combinations=combinations.flatMap(c=>leg.picks[0].oddCandidates.map(value=>[...c,value]));
   const matches=combinations.filter(values=>{let i=0;const product=result.legs.reduce((n,l)=>n*(l.picks[0].odd??values[i++]),1),raw=2*product*100,target=Math.round(result.printedReturn*100);return [Math.floor(raw+1e-8),Math.round(raw+1e-8)].some(cents=>cents*result.multiplier===target);});
   if(matches.length===1)unknown.forEach((leg,index)=>{const pick=leg.picks[0];pick.odd=matches[0][index];pick.oddEvidence='printed-return-validated';delete pick.oddCandidates;leg.review=leg.review||{reasons:[],raw:legBodies.get(leg.matchCode)||''};leg.review.reasons=leg.review.reasons.filter(r=>!r.startsWith(pick.pick+' SP 未确认'));leg.review.reasons.push(`${pick.pick} SP 经本票单注金额与最高奖金唯一校验，请核对`);const stale=warnings.indexOf(`${leg.matchCode}赔率未明确识别，请核对`);if(stale>=0)warnings.splice(stale,1);});
  }
 }
 // Count, stake and printed maximum are independent evidence for OCR review.
 const checks=[];result.checks=checks;
 const check=(code,status,message)=>{checks.push({code,status,message});if(status!=='verified'){result.reviewRequired=true;warnings.push(message);}};
 if(result.printedFooterBetCount!==undefined&&result.printedBetCount!==result.printedFooterBetCount)check('footer-count','mismatch','票尾单倍注数与共计注数不一致，请核对原票');
 const parsedCount=result.legs.length?result.legs.reduce((n,leg)=>n*leg.picks.length,1):0;
 const selectionsComplete=parsedCount>0&&!result.unsupportedPass;
 if(result.printedBetCount!==undefined&&selectionsComplete){check('bet-count',parsedCount===result.printedBetCount?'verified':'mismatch',parsedCount===result.printedBetCount?'已识别投注项与票面注数一致':'投注项数量与票面注数不一致，请逐项核对，可能遗漏选项');}
 if(selectionsComplete&&result.amount>0&&result.multiplier>0){const expected=2*parsedCount*result.multiplier;check('stake',expected===result.amount?'verified':'mismatch',expected===result.amount?'金额、倍数与选项数量一致':`金额、倍数与投注项数量不一致（按识别内容应为${expected}元），请逐项核对`);}
 const explicitPrices=selectionsComplete&&result.legs.every(l=>l.picks.every(p=>Number.isFinite(p.odd)&&p.odd>1));
 if(!basketball&&result.printedReturn>0){
  if(explicitPrices&&result.multiplier>0){const perBet=2*result.legs.reduce((n,l)=>n*Math.max(...l.picks.map(p=>p.odd)),1),expected=Math.round(perBet*100+1e-8)/100*result.multiplier,tolerance=result.multiplier*.01+1e-7;check('printed-return',Math.abs(expected-result.printedReturn)<=tolerance?'verified':'mismatch',Math.abs(expected-result.printedReturn)<=tolerance?'赔率与票面最高奖金交叉核验通过':'识别赔率无法与票面最高奖金对应，请逐项核对每场选项、SP及倍数');}
  else check('printed-return','incomplete','赔率或倍数未完整识别，尚无法核验票面最高奖金，请逐项核对');
 }
 if(!result.amount||!result.multiplier||!result.passType||!explicitPrices||result.unsupportedPass||result.legs.some(l=>l.review?.reasons?.length))result.reviewRequired=true;
 if(basketball){result.unsupportedPass=true;result.passReviewKind='unsupported';}
 if(result.unsupportedPass&&!basketball&&result.passReviewKind==='unsupported')warnings.push('不支持此过关或多组票面，请勿直接保存');
 if(!result.legs.length)warnings.push('未识别到明确的周几场次编号');if(!result.amount)warnings.push('投注金额未识别，请核对');return result;
}
