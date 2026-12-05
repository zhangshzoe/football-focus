// Evidence stays within one physical ticket and one explicitly identified leg.
const unique=values=>[...new Set(values)];
const rowCode=value=>String(value||'').replace(/\s/g,'').replace('周天','周日');
const price=value=>{const text=String(value).replace(/\s/g,'').replace(/[;,，；:]/g,'.');return /^\d{1,3}\.\d{2,3}$/.test(text)&&Number(text)>1?Number(text):undefined;};
function rowPicks(text,market){
 const rows=[];
 for(const raw of String(text||'').normalize('NFKC').split(/\n/)){
  const line=raw.replace(/^\s*[\d\p{Script=Han}]{1,2}[ \t]{3,}(?=(?:让?[胜平负]|\(\d{1,2}[:;]))/u,'');
  // Labels must start a price row, never appear inside team names or headings.
  let pattern;
  if(market==='hhad'||market==='had')pattern=/^\s*(?:让)?(胜|平|负)\s*([^\n]*?)\s*元(?:\s|$)/g;
  if(market==='score')pattern=/(?:^\s*|\+\s*)\(\s*(\d{1,2}\s*[:;]\s*\d{1,2}|胜其他|平其他|负其他)\s*\)\s*([^+()\n]*?)\s*元(?=\s|\+|$)/g;
  if(market==='total')pattern=/[([{\[]\s*([0-6]|7\+)\s*[)\]}]\s*([^\n]*?)\s*元/g;
  if(!pattern)continue;
  for(const m of line.matchAll(pattern)){
   let pick=m[1].replace(/\s/g,'').replace(';',':');if(market==='hhad')pick='让'+pick;if(market==='total')pick+='球';
   const token=m[2].trim();if((market==='hhad'||market==='had')&&/[胜平负]/.test(token))continue;
   const explicit=token.match(/^@\s*(\d+\s*[.,]\s*\d{2,3})$/),bare=price(token),merged=token.match(/^[689](\d+\s*[.,;:]\s*\d{2,3})$/);
   const candidates=unique([bare,merged?price(merged[1]):undefined,explicit?price(explicit[1]):undefined].filter(n=>n!==undefined));
   rows.push({pick,token,candidates,explicit:explicit?price(explicit[1]):undefined,raw:line.trim()});
  }
 }
 return rows;
}
export function enrichFootballLeg(leg,body,roiRows=[]){
 const reasons=[],review=reason=>{if(!reasons.includes(reason))reasons.push(reason);};
 if(leg.originalMatchCode)review(`场次星期未确认，原文为${leg.originalMatchCode}，请手动匹配赛事`);
 let market=leg.market;
 // A damaged home-team marker needn't discard the whole leg. The handicap
 // magnitude and W/D/L heading identify the market, never the sign.
 const head=body.trimStart().split('\n')[0]||'';
 if((!market||market==='had')&&/平负/.test(head)&&/让\s*\d{1,2}\s*球/.test(head)&&/^\s*(?:让)?[胜平负]\s*[^\n]*\d[^\n]*元/m.test(body)&&leg.handicap===undefined){
  market='hhad';leg.market=market;leg.picks=leg.picks.map(p=>({...p,pick:p.pick.replace(/^(胜|平|负)$/,'让$1')}));review('让球玩法可辨，主队让或受让的方向仍需核对');
 }
 if(market==='had'&&leg.handicap!==undefined&&/主队\s*(?:受让|让)\s*\d+\s*球/.test(body)){
  market='hhad';leg.market=market;leg.picks=leg.picks.map(p=>({...p,pick:p.pick.replace(/^(胜|平|负)$/,'让$1')}));review('按独立主队让球行识别为让球胜平负，请核对玩法');
 }
 if(!market){
  if(/主队\s*(?:受让|让)\s*\d+\s*球/.test(body)){market='hhad';review('玩法标题不清，按主队让球行识别为让球胜平负，请核对');}
  else if(/(?:让球)?驻平负/.test(body)){market=/让球驻平负/.test(body)?'hhad':'had';review('胜平负标题存在识别错字，请核对玩法');}
  else if(/比[分东]/.test(body)&&/^\s*\(\d{1,2}\s*:\s*\d{1,2}\)\s*[^\n]*元/m.test(body)){market='score';review('比分标题不清，按括号比分选项识别，请核对玩法');}
  else if(/总进球/.test(body)){market='total';review('总进球标题不完整，请核对玩法');}
  if(market)leg.market=market;
 }
 if(!market){review('玩法未确认');leg.review={reasons,raw:body.trim()};return leg;}
 const main=rowPicks(body,market),bound=Array.isArray(roiRows)?roiRows.filter(r=>rowCode(r?.matchCode)===rowCode(leg.matchCode)):[];
 const observations=bound.flatMap(row=>{
  const numericRows=String(row.text||'').replace(/(@\s*\d+\s*[.,]\s*\d{2,3})(?=\s*(?:[+([{]|$))/g,'$1元');
  let parsed=rowPicks(numericRows,market);
  if(!parsed.length){const original=rowPicks(row.sourceText,market),numeric=String(row.text||'').trim().replace(/元$/,'').trim();
   if(original.length===1&&/^@?\s*\d+\s*[.,]\s*\d{2,3}$/.test(numeric)){
    const value=price(numeric.replace(/^@/,''));const boundedDigits=row.method==='isolated-numeric-row'&&row.isolatedPrice===true&&!row.separatorAssumed&&Math.min(Number(row.confidence),Number(row.tokenConfidence??100))>=85&&/^\d{1,3}\.\d{3}$/.test(numeric);
    if(value!==undefined)parsed=[{pick:original[0].pick,explicit:numeric.startsWith('@')||boundedDigits?value:undefined,candidates:[value],raw:String(row.text)}];
   }
  }
  const confidence=Math.min(Number(row.confidence)||0,row.tokenConfidence===undefined?100:Number(row.tokenConfidence)||0);
  return parsed.map(p=>({...p,confidence,source:row.sourceText||row.text}));
 });
 for(const observed of main){
  let pick=leg.picks.find(p=>p.pick===observed.pick);
  if(!pick){pick={pick:observed.pick};leg.picks.push(pick);}
  const matches=observations.filter(p=>p.pick===observed.pick),explicit=unique(matches.filter(p=>p.explicit!==undefined&&p.confidence>=65).map(p=>p.explicit));
  const candidates=unique([...observed.candidates,...matches.flatMap(p=>p.candidates)]);
  const suffix=observed.token.match(/^[^\d\n@]+[.,;:]\s*(\d{3})$/),suffixBacked=explicit.length===1&&observed.candidates.length===0&&suffix&&explicit[0].toFixed(3).endsWith('.'+suffix[1])&&matches.some(p=>p.explicit===explicit[0]&&p.confidence>=85);
  // Use a printed @ or a high-confidence crop geometrically confined to one
  // labelled SP. Its digits must still agree with evidence in the main text.
  if(pick.odd===undefined&&explicit.length===1&&(observed.candidates.includes(explicit[0])||suffixBacked)){
   pick.odd=explicit[0];pick.oddEvidence='same-leg-cropped-row';review(`${pick.pick} SP 经同场局部复读，请核对`);
  }
  if(explicit.length>1||pick.odd!==undefined&&explicit.some(n=>n!==pick.odd)){
   candidates.push(pick.odd);delete pick.odd;delete pick.oddEvidence;review(`${pick.pick} SP 的两次识别不一致`);
  }
  if(pick.odd===undefined){if(candidates.length)pick.oddCandidates=unique(candidates.filter(Number.isFinite)).sort((a,b)=>a-b);review(`${pick.pick} SP 未确认${pick.oddCandidates?.length?'，可核对候选值':''}`);}
 }
 if(market==='hhad'&&leg.handicap===undefined)review('票面主队让球数未确认');
 if(!leg.picks.length)review('投注选项未确认');
 for(const p of leg.picks)if(p.odd===undefined&&!reasons.some(r=>r.startsWith(p.pick+' SP')))review(`${p.pick} SP 未确认`);
 if(reasons.length)leg.review={reasons,raw:body.trim()};
 return leg;
}
export function boundedPriceReadings(rows,leg,pick){
  return (rows||[]).filter(r=>r.matchCode===leg.matchCode&&r.method==='isolated-numeric-row'&&r.isolatedPrice&&r.markerExcluded&&r.confidence>=85&&/^\d{1,3}\.\d{3}$/.test(r.text))
    .flatMap(r=>{const observed=rowPicks(r.sourceText,leg.market);return observed.length===1&&observed[0].pick===pick&&observed[0].candidates.includes(Number(r.text))?[Number(r.text)]:[];});
}
