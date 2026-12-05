import {parseTicketTextCandidates} from '../ticket-text-parser.js';

const normalized=value=>String(value||'').normalize('NFKC').replace(/竞\s*彩\s*足\s*球/g,'竞彩足球').replace(/竞\s*彩\s*篮\s*球/g,'竞彩篮球').replace(/周\s*([一二三四五六日天])\s*(\d{3})/g,(_,day,n)=>'周'+(day==='天'?'日':day)+n);
const matchCodes=value=>[...normalized(value).matchAll(/周[一二三四五六日]\d{3}/g)].map(m=>m[0]);
const onePanel=value=>{const source=normalized(value),codes=matchCodes(source);return codes.length>0&&new Set(codes).size===codes.length&&!/竞彩足球/.test(source)&&(source.match(/单倍注数/g)||[]).length<=1&&(source.match(/最高(?:可能)?固定奖金/g)||[]).length<=1;};
const basketballAnchor=value=>onePanel(value)&&[...normalized(value).matchAll(/周[一二三四五六日](3\d{2})([\s\S]*?)(?=周[一二三四五六日]\d{3}|本票|单倍注数|$)/g)].some(m=>/大小分|预设总分|让分胜负|预设让分|让分数|胜分差|主队\s*(?:受让|让)\s*\d+(?:\.\d+)?\s*分/.test(m[2]));
const validOdd=value=>Number.isFinite(value)&&value>1&&value<=100000&&/^\d+(?:\.\d{1,6})?$/.test(String(value));

// Keep the football import boundary intact. Basketball has its own review form.
export function parseBasketballTicketCandidates(text){
 const original=parseTicketTextCandidates(text),single=original.length===1;
 return original.map(value=>{
  const sourceText=normalized(value.rawText),explicit=/竞彩篮球/.test(sourceText),recover=single&&!explicit&&basketballAnchor(sourceText);
  let ticket=value;
  if(/竞彩足球/.test(sourceText)||!explicit&&!recover)ticket={...value,sport:undefined,previewOnly:true};
  else if(recover){ticket={...parseTicketTextCandidates('竞彩篮球混合过关\n'+sourceText)[0],rawText:value.rawText,sportEvidence:'same-match-basketball-markers'};ticket.warnings.push('篮球标题未完整识别，已按同场篮球编号与专有玩法生成待核对草稿');}
  if(ticket.sport!=='basketball')return {...ticket,reviewRequired:true,warnings:[...ticket.warnings,'未确认篮球票面，请核对图片标题或框选完整票面']};
  const source=ticket.rawText,header=source.split(/周[一二三四五六日天]\s*\d{3}/)[0];
  const patterns=[['basketballSpread',/让分胜负|预设让分|让分数|主队\s*(?:受让|让)\s*\d+(?:\.\d+)?\s*分/],['basketballTotal',/大小分|预设总分/],['basketballMargin',/胜分差/],['basketballMoneyline',/(?<!让分)胜负/]];
  const marketOf=value=>{const hits=patterns.filter(([,pattern])=>pattern.test(value));return hits.length===1?hits[0][0]:undefined;};
  const globalMarket=/混合/.test(header)?undefined:marketOf(header);
  const bodies=new Map([...source.matchAll(/周([一二三四五六日天])\s*(\d{3})([\s\S]*?)(?=周[一二三四五六日天]\s*\d{3}|本票|单倍注数|$)/g)].map(m=>[`周${m[1]==='天'?'日':m[1]}${m[2]}`,m[3]]));
  const warnings=ticket.warnings.filter(w=>!w.includes('当前足球台账不能保存篮球票'));
  const legs=ticket.legs.map(leg=>{
   const body=bodies.get(leg.matchCode)||'',market=marketOf(body)||globalMarket;
   if(!market)return leg;
   const result={...leg,market,picks:leg.picks.map(p=>({...p}))};
   if(market==='basketballSpread'){
    const signed=body.match(/(?:预设让分|让分数|让分)\s*[:：;]\s*([+-]?\d+(?:\.\d+)?)(?=\s|$)/),words=body.match(/主队\s*(受让|让)\s*(\d+(?:\.\d+)?)\s*分/);
    if(signed&&Math.abs(Number(signed[1]))<100)result.handicap=Number(signed[1]);
    else if(words&&Number(words[2])<100)result.handicap=(words[1]==='受让'?1:-1)*Number(words[2]);
   }
   if(market==='basketballSpread'||market==='basketballMargin'){
    // Only option lines bind a selection to its own printed @ price.
    const picks=[];
    for(const line of body.split('\n')){
     if(/主队\s*[:：]|客队\s*[:：]|预设|第\d+场/.test(line))continue;
     const pattern=market==='basketballSpread'?/(?:^|[\s+])(?:让分)?(胜|负)\s*(?:@\s*(\d+(?:\.\d+)?))?(?=\s|元|$|[+])/g:/(?:^|[\s+])(主胜|客胜)\s*(1-5|6-10|11-15|16-20|21-25|26\+|26及以上)\s*(?:@\s*(\d+(?:\.\d+)?))?(?=\s|元|$|[+])/g;
     for(const m of line.matchAll(pattern)){const pick=market==='basketballSpread'?m[1]:m[1]+m[2].replace('26及以上','26+'),odd=Number(m[market==='basketballSpread'?2:3]);if(!picks.some(p=>p.pick===pick))picks.push({pick,...(odd>1?{odd}:{})});}
    }
    result.picks=picks;
   }
   for(const pick of result.picks)if(!validOdd(pick.odd))delete pick.odd;
   if(market==='basketballTotal'&&(!Number.isFinite(result.totalLine)||result.totalLine<=0||Math.abs(result.totalLine%1)!==.5)){delete result.totalLine;}
   if(market==='basketballSpread'&&(!Number.isFinite(result.handicap)||Math.abs(result.handicap%1)!==.5)){delete result.handicap;}
   if(!result.picks.length||result.picks.some(p=>!(p.odd>1)))warnings.push(`${leg.matchCode}选项或成交 SP 需要核对`);
   if(market==='basketballSpread'&&!Number.isFinite(result.handicap))warnings.push(`${leg.matchCode}主队让分需要核对`);
   if(market==='basketballTotal'&&!Number.isFinite(result.totalLine))warnings.push(`${leg.matchCode}预设总分需要核对`);
   for(const suffix of ['玩法不明确，请核对','投注项未识别']){if(suffix.startsWith('投注')&&!result.picks.length)continue;const stale=warnings.indexOf(leg.matchCode+suffix);if(stale>=0)warnings.splice(stale,1);}
   return result;
  });
  // Existing parser intentionally marks basketball preview-only. Reassess only
  // simple single/accumulator shapes here, never infer missing prices.
  const n=ticket.passType==='单关'?1:Number(ticket.passType?.match(/^([2-8])串1$/)?.[1]);
  const unsupportedPass=!n||n!==legs.length||new Set(legs.map(l=>l.matchCode)).size!==legs.length||/胆拖|\d\s*[xX×串]\s*[2-9]/.test(source);
  const checks=[];
  const count=legs.length?legs.reduce((total,leg)=>total*leg.picks.length,1):0;
  const check=(code,status,message)=>{checks.push({code,status,message});if(status!=='verified')warnings.push(message);};
  if(!unsupportedPass&&count){
   if(ticket.printedBetCount!==undefined)check('bet-count',count===ticket.printedBetCount?'verified':'mismatch',count===ticket.printedBetCount?'所选结果与票面注数一致':'所选结果与票面注数不符，请核对是否漏选');
   if(ticket.amount>0&&ticket.multiplier>0)check('stake',count*2*ticket.multiplier===ticket.amount?'verified':'mismatch',count*2*ticket.multiplier===ticket.amount?'金额、倍数与注数一致':'金额、倍数与注数不符，请核对');
   if(ticket.printedReturn>0){
    const complete=ticket.multiplier>0&&legs.every(leg=>leg.picks.every(p=>p.odd>1));
    const expected=complete?Math.round(2*legs.reduce((price,leg)=>price*Math.max(...leg.picks.map(p=>p.odd)),1)*100+1e-8)/100*ticket.multiplier:0;
    const matches=complete&&Math.abs(expected-ticket.printedReturn)<=ticket.multiplier*.01+1e-7;
    check('printed-return',complete?(matches?'verified':'mismatch'):'incomplete',matches?'成交 SP 与票面最高奖金一致':'成交 SP 尚未与票面最高奖金核对一致，请查看原票');
   }
  }
  return {...ticket,previewOnly:false,unsupportedPass,legs,checks,warnings:[...new Set(warnings)],reviewRequired:true};
 });
}

// Readings belong to one already separated physical panel. Each additional
// reading still needs an explicit match-code anchor before it may supply data.
export function readBasketballTicketPanel(text,readings=[]){
 let initial=parseBasketballTicketCandidates(text);
 if(initial.length===1&&initial[0].sport!=='basketball'&&onePanel(text)){
  const codes=matchCodes(text),base=initial[0];
  const reliable=(readings||[]).slice(0,8).some(read=>{const value=typeof read==='string'?read:read?.text;if(!onePanel(value))return false;const found=matchCodes(value);if(found.length!==codes.length||found.some(code=>!codes.includes(code)))return false;const parsed=parseBasketballTicketCandidates(value);return parsed.length===1&&parsed[0].sport==='basketball'&&!parsed[0].unsupportedPass&&(!base.date||!parsed[0].date||base.date===parsed[0].date)&&(!base.period||!parsed[0].period||base.period===parsed[0].period)&&(!base.passType||!parsed[0].passType||base.passType===parsed[0].passType);});
  if(reliable){initial=parseBasketballTicketCandidates('竞彩篮球混合过关\n'+normalized(text));initial[0].rawText=base.rawText;initial[0].sportEvidence='same-panel-anchored-reading';initial[0].warnings.push('篮球标题由同一票面同场读数补证，请核对原图');}
 }
 if(initial.length!==1||initial[0].sport!=='basketball'||!initial[0].legs.length)return initial;
 const result=structuredClone(initial[0]),codes=result.legs.map(l=>l.matchCode),texts=[text],seen=new Set([text]);
 const unique=values=>[...new Set(values)];
 const prepare=normalized;
 const body=(source,code)=>{
  const at=source.indexOf(code);if(at<0)return '';
  return source.slice(at+code.length).split(/周[一二三四五六日天]\d{3}|本票|单倍注数/)[0];
 };
 const same=value=>{
  const source=prepare(value),found=[...source.matchAll(/周([一二三四五六日天])\s*(\d{3})/g)].map(m=>'周'+(m[1]==='天'?'日':m[1])+m[2]);
  if(!onePanel(value)||!found.length||found.some(code=>!codes.includes(code))||new Set(found).size!==found.length)return false;
  if(parseBasketballTicketCandidates('竞彩篮球混合过关\n'+source).length!==1||/竞彩足球|胆拖|\d\s*[串xX×]\s*[2-9]/.test(source))return false;
  const date=source.match(/20\d{2}-\d{2}-\d{2}/)?.[0],period=source.match(/第\s*(\d{7})\s*期/)?.[1];
  if(date&&result.date&&date!==result.date||period&&result.period&&period!==result.period)return false;
  const pass=source.match(/过关方式[^\n]*?([2-8])\s*[xX串×]\s*1/);
  if(pass&&Number(pass[1])!==codes.length)return false;
  return true;
 };
 for(const read of (readings||[]).slice(0,8)){
  const value=typeof read==='string'?read:read?.text;
  if(!value||seen.has(value)||!same(value))continue;
  seen.add(value);texts.push(value);
 }
 if(texts.length===1)return initial;
 const sources=texts.map(prepare),parsed=sources.map((s,i)=>i?parseBasketballTicketCandidates('竞彩篮球混合过关\n'+s)[0]:initial[0]);
 const warn=message=>{result.reviewRequired=true;result.warnings=unique([...(result.warnings||[]),message]);};
 for(const key of ['amount','multiplier','printedReturn']){
  const values=unique(parsed.map(t=>t[key]).filter(n=>Number.isFinite(n)&&n>0));
  if(values.length===1&&result[key]===undefined){result[key]=values[0];result[key+'Evidence']='same-panel-labelled-reading';}
  else if(values.length>1){delete result[key];result[key+'Candidates']=values;warn('票面'+({amount:'金额',multiplier:'倍数',printedReturn:'最高奖金'})[key]+'的多次读数不一致，请对照原票');}
 }
 for(const leg of result.legs){
  const observations=sources.map(s=>body(s,leg.matchCode)).filter(Boolean);
  const versions=parsed.flatMap(t=>t.legs.filter(l=>l.matchCode===leg.matchCode));
  for(const key of ['home','away','market']){
   const values=unique(versions.map(l=>l[key]).filter(Boolean));
   if(!leg[key]&&values.length===1){leg[key]=values[0];leg[key+'Evidence']='same-panel-match-reading';}
   else if(values.length>1){delete leg[key];warn(leg.matchCode+' '+({home:'主队',away:'客队',market:'玩法'})[key]+'读数不一致，请核对');}
  }
  if(!leg.picks.length&&leg.market){const choices=versions.filter(l=>l.market===leg.market&&l.picks.length);const shapes=unique(choices.map(l=>JSON.stringify(l.picks.map(p=>p.pick))));if(shapes.length===1)leg.picks=choices[0].picks.map(p=>({...p}));else if(shapes.length>1)warn(leg.matchCode+'投注选项读数不一致，请核对');}
  if(leg.market==='basketballTotal'){
   const lines=unique(observations.flatMap(s=>[...s.matchAll(/预设总分\s*[:;]\s*([+-]?\d+(?:\s*[.,]\s*\d+)?)/g)].map(m=>Number(m[1].replace(/\s/g,'').replace(',','.')))));
   if(lines.length>1){delete leg.totalLine;leg.totalLineCandidates=lines;warn(leg.matchCode+'预设总分的多次读数不一致，请核对票面盘口');}
   else if(lines.length===1&&Math.abs(lines[0]%1)===.5)leg.totalLine=lines[0];
   if(lines.some(n=>n<=0||n>=500||Math.abs(n%1)!==.5)){delete leg.totalLine;warn(leg.matchCode+'预设总分含不合法盘口读数，请核对后填写');}
  }
  if(leg.market==='basketballSpread'){
   const lines=unique(observations.flatMap(s=>[...s.matchAll(/(?:预设让分|让分数|让分)\s*[:;]\s*([+-]?\d+(?:\s*[.,]\s*\d+)?)|主队\s*(受让|让)\s*(\d+(?:\.\d+)?)\s*分/g)].map(m=>m[1]?Number(m[1].replace(/\s/g,'').replace(',','.')):(m[2]==='让'?-1:1)*Number(m[3]))));
   if(lines.length===1&&Math.abs(lines[0])<100&&Math.abs(lines[0]%1)===.5)leg.handicap=lines[0];
   else if(lines.length){delete leg.handicap;warn(leg.matchCode+'让分盘口读数不合法或不一致，请核对后填写');}
  }
  for(const pick of leg.picks||[]){
   const label=String(pick.pick),prices=[],explicit=[];
   // A price is tied to a labelled option line of this exact match.
   for(const source of observations)for(const line of source.split('\n')){
    const m=line.match(/^\s*(?:让分)?(胜|负|大|小)\s*(@?\s*[689]?\d{1,3}\s*[.,]\s*\d{2,3})\s*元(?:\s|$)/);
    if(!m||m[1]!==label)continue;
    const token=m[2].replace(/\s/g,'').replace(',','.'),isExplicit=token.startsWith('@'),n=Number(token.replace('@',''));
    if(validOdd(n)){prices.push(n);if(isExplicit)explicit.push(n);}
    if(!isExplicit&&/^[689]\d+[.]\d{2,3}$/.test(token)){const dropped=Number(token.slice(1));if(dropped>1)prices.push(dropped);}
   }
   const confirmed=unique([...(validOdd(pick.odd)?[pick.odd]:[]),...explicit,...versions.filter(l=>l.market===leg.market).flatMap(l=>l.picks.filter(p=>p.pick===label&&validOdd(p.odd)).map(p=>p.odd))]);
   if(confirmed.length>1){delete pick.odd;pick.oddCandidates=unique([...confirmed,...prices]);pick.oddConflict=true;warn(leg.matchCode+' '+label+'的成交 SP 读数冲突，请核对');}
   else if(confirmed.length===1){pick.odd=confirmed[0];}
   else if(prices.length)pick.oddCandidates=unique([...(pick.oddCandidates||[]),...prices]);
  }
 }
 // Printed maximum can select only values already read on a labelled price
 // line. It cannot invent missing digits or establish a smaller selection.
 const count=result.legs.reduce((n,l)=>n*l.picks.length,1);
 if(!result.unsupportedPass&&count>0&&(result.printedBetCount===undefined||result.printedBetCount===count)&&result.multiplier>0&&result.amount===count*2*result.multiplier&&result.printedReturn>0){
  const slots=result.legs.flatMap((l,legIndex)=>l.picks.map(p=>({p,legIndex,values:p.odd>1?[p.odd]:(p.oddCandidates||[])})));
  if(slots.every(s=>!s.p.oddConflict&&s.values.length&&s.values.length<=4)&&slots.reduce((n,s)=>n*s.values.length,1)<=256){
   let combinations=[[]];for(const slot of slots)combinations=combinations.flatMap(c=>slot.values.map(v=>[...c,v]));
   const matches=combinations.filter(values=>{
    const maxima=result.legs.map((_,i)=>Math.max(...values.filter((__,j)=>slots[j].legIndex===i)));
    const raw=200*maxima.reduce((n,v)=>n*v,1),target=Math.round(result.printedReturn*100);
    return [Math.floor(raw+1e-8),Math.round(raw+1e-8)].some(c=>c*result.multiplier===target);
   });
   if(matches.length===1)for(const [i,slot] of slots.entries()){
    if(slot.p.odd>1||result.legs[slot.legIndex].picks.length!==1)continue;
    slot.p.odd=matches[0][i];slot.p.oddEvidence='same-option-read-and-printed-maximum';delete slot.p.oddCandidates;
    warn(result.legs[slot.legIndex].matchCode+' '+slot.p.pick+' SP 已按可见数字与票面最高奖金校核，请核对');
   }
  }
 }
 const checked=result.legs.every(l=>l.picks.length&&l.picks.every(p=>p.odd>1));
 result.checks=(result.checks||[]).filter(c=>!['stake','printed-return'].includes(c.code));
 if(result.amount>0&&result.multiplier>0)result.checks.push({code:'stake',status:result.amount===count*2*result.multiplier?'verified':'mismatch',message:result.amount===count*2*result.multiplier?'金额、倍数与注数一致':'金额、倍数与注数不一致，请核对'});
 if(result.printedReturn>0){
  const complete=checked&&result.multiplier>0;
  const matches=complete&&Math.abs(Math.round(2*result.legs.reduce((n,l)=>n*Math.max(...l.picks.map(p=>p.odd)),1)*100)/100*result.multiplier-result.printedReturn)<=result.multiplier*.01;
  result.checks.push({code:'printed-return',status:matches?'verified':complete?'mismatch':'incomplete',message:matches?'成交 SP 与票面最高奖金一致':complete?'成交 SP 与票面最高奖金不符，请核对':'成交 SP 尚待核对'});
  if(complete&&!matches)warn('成交 SP 与票面最高奖金不符，请核对');
 }
 return [result];
}
