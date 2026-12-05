// An isolated second reading is evidence for review, never a silent replacement.
(function(scope){
 function rows(data){
  const lines=(data.blocks||[]).flatMap(b=>(b.paragraphs||[]).flatMap(p=>p.lines||[])).sort((a,b)=>a.bbox.y0-b.bbox.y0||a.bbox.x0-b.bbox.x0);
  let matchCode='',done=false;const found=[];
  for(const line of lines){
   const text=String(line.text||'').normalize('NFKC').trim();
   if(/本票|最高.*奖金|单倍注数|选项固定/.test(text))done=true;
   if(/第\s*[0-9一二三四五六七八]\s*场/.test(text)){matchCode='';done=false;}
   const code=text.match(/周\s*([一二三四五六日天交?？])\s*(\d{3})(?!\d)/);
   if(code){matchCode='周'+(code[1]==='天'?'日':/[交?？]/.test(code[1])?'?':code[1])+code[2];done=false;}
   if(!matchCode||done||/主队|客队|合计|倍|奖金|注数/.test(text)||!/[.,:;]\s*\d{2,3}/.test(text))continue;
   const numeric=(line.words||[]).filter(w=>w.bbox&&/[0-9][.,:;][0-9]|[0-9]{2}/.test(w.text||''));
   const box=numeric.length?{x0:line.bbox.x0,x1:Math.max(...numeric.map(w=>w.bbox.x1)),y0:Math.min(...numeric.map(w=>w.bbox.y0)),y1:Math.max(...numeric.map(w=>w.bbox.y1))}:line.bbox;if(!box||![box.x0,box.x1,box.y0,box.y1].every(Number.isFinite)||box.x1<=box.x0||box.y1<=box.y0)continue;
   const symbols=(line.words||[]).flatMap(w=>w.symbols||[]).flatMap(s=>[...String(s.text||'')].map(text=>({text,bbox:s.bbox,confidence:s.confidence}))),joined=symbols.map(s=>s.text).join('');
   const spans=[];
   for(const token of joined.matchAll(/(?:让)?[胜平负]|[([][0-9]{1,2}(?:[:;][0-9]{1,2})?[)\]]/g)){
    const start=token.index+token[0].length,end=joined.indexOf('元',start),next=joined.slice(start,end<0?undefined:end);
    if(end<0||end-start>22||!/[.,:;][0-9]{2,3}/.test(next))continue;
    const glyphs=symbols.slice(start,end).filter(s=>s.bbox);
    if(!glyphs.length)continue;
    const bounds=items=>({x0:Math.min(...items.map(s=>s.bbox.x0)),x1:Math.max(...items.map(s=>s.bbox.x1)),y0:Math.min(...items.map(s=>s.bbox.y0)),y1:Math.max(...items.map(s=>s.bbox.y1))});
    const marker=/^[@689]\d+[.,:;]\d{2,3}$/.test(next),digits=marker?glyphs.slice(1):[];
    spans.push({matchCode,pick:token[0].replace(';',':'),sourceText:token[0]+next+'元',bbox:bounds(glyphs),isolatedPrice:true,tokenConfidence:Number(line.confidence)||0,...(digits.length?{numberBbox:bounds(digits),separatorAssumed:!next.startsWith('@')}:{})});
   }
   found.push(...(spans.length?spans:[{matchCode,sourceText:text,bbox:{...box}}]));
   if(found.length>=12)break;
  }
  return found;
 }
 scope.TicketOcrPriceRows={rows};
})(globalThis);
