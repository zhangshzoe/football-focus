import {parseResults,resultPageCount} from './result-source.js';
import {validResultDate} from './result-recovery.js';
const SOURCE_URL='https://cp.zgzcw.com/dc/getKaijiangFootBall.action';
export async function fetchSportteryResults(date,{fetcher=globalThis.fetch,timeoutMs=15000}={}){
  if(!validResultDate(date))throw new Error('赛果日期无效');
  const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),timeoutMs);
  try{
    const url=`${SOURCE_URL}?${new URLSearchParams({startTime:date,endTime:date})}`;
    const page=async number=>{const headers={Referer:'https://cp.zgzcw.com/',Accept:'text/html,application/xhtml+xml','User-Agent':'Mozilla/5.0 (compatible; Personal-Football-Lab/1.0)'};const response=await fetcher(url,{cache:'no-store',signal:controller.signal,headers:{...headers,...(number>1?{'Content-Type':'application/x-www-form-urlencoded'}:{})},...(number>1?{method:'POST',body:new URLSearchParams({jumpPage:String(number)})}:{})});if(!response.ok)throw new Error(`赛果来源返回 ${response.status}`);return response.text();};
    const first=await page(1),count=resultPageCount(first);if(count>15)throw new Error('赛果页数超出核验范围');
    const remaining=await Promise.all(Array.from({length:count-1},(_,i)=>page(i+2)));
    return {source:'足彩网·竞彩足球开奖结果',sourcePage:SOURCE_URL,date,fetchedAt:new Date().toISOString(),pages:count,results:[...new Map([first,...remaining].flatMap(html=>parseResults(html,date)).map(row=>[`${row.date}|${row.id}|${row.home}|${row.away}`,row])).values()]};
  }finally{clearTimeout(timer);}
}
