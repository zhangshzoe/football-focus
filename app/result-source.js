const SOURCE_URL="https://cp.zgzcw.com/dc/getKaijiangFootBall.action";
const MAX_RESULT_PAGES=10;
function plainText(value){
 return value.replace(/<br\s*\/?>/gi," ").replace(/<[^>]*>/g," ").replace(/&nbsp;|&#160;/gi," ").replace(/&amp;/gi,"&").replace(/\s+/g," ").trim();
}

export function parseResults(html,date){
 const body=html.match(/<tbody[^>]*>([\s\S]*?)<\/tbody>/i)?.[1]||"";
 const results=[];
 for(const row of body.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)){
  const cells=[];
  for(const cell of row[1].matchAll(/<td\b([^>]*)>([\s\S]*?)<\/td>/gi))cells.push({attrs:cell[1],text:plainText(cell[2])});
  // 空比分不推断延期或未完赛；仅保留来源明确状态文字作为证据。
  if(cells.length<12)continue;
  const scoreCell=cells[4].text;
  const fullScore=scoreCell.match(/\d+\s*:\s*\d+/)?.[0]?.replace(/\s/g,"")||"";
  const explicitStatus=cells.map(cell=>cell.text).find(text=>/延期|推迟|未开赛|未完赛|进行中/.test(text))||"";
  if(!fullScore&&!explicitStatus)continue;
  const halfScore=scoreCell.match(/\(\s*(\d+\s*:\s*\d+)\s*\)/)?.[1]?.replace(/\s/g,"")||"—";
  const matchId=cells[2].attrs.match(/\btid\s*=\s*["']?([^\s"'>]+)/i)?.[1]||"";
  results.push({id:cells[0].text,matchId,officialMatchId:matchId,date,league:cells[1].text,home:cells[3].text,away:cells[5].text,halfScore,fullScore,handicap:cells[7].text,hadResult:cells[6].text,hhadResult:cells[8].text,scoreResult:cells[9].text,totalGoalsResult:cells[10].text,status:fullScore?"settled":/延期|推迟/.test(explicitStatus)?"postponed":"not_finished",...(explicitStatus?{statusEvidence:explicitStatus,sourcePage:SOURCE_URL}:{})});
 }
 return results;
}

export function resultPageCount(html){
 const pages=Array.from(html.matchAll(/javascript:page\((\d+)\)/gi),match=>Number(match[1])).filter(Number.isFinite);
 return Math.min(MAX_RESULT_PAGES,Math.max(1,...pages));
}

