export const markets={mnl:'胜负',hdc:'让分胜负',hilo:'大小分',wnm:'胜分差'};
export const options={
  mnl:{h:'主胜',a:'客胜'},hdc:{h:'让分主胜',a:'让分客胜'},hilo:{h:'大',l:'小'},
  wnm:Object.fromEntries(['主胜','客胜'].flatMap((side,i)=>['1-5','6-10','11-15','16-20','21-25','26+'].map((band,k)=>[(i?'l':'w')+(k+1),side+band])))
};
export const blankOption=()=>({code:'',odd:''});
export const blankLeg=()=>({matchNum:'',home:'',away:'',marketKey:'',line:'',options:[blankOption()]});
export function chinaInput(iso){
  const stamp=Date.parse(iso);return Number.isFinite(stamp)?new Date(stamp+28800000).toISOString().slice(0,19):'';
}
const scanKeys={basketballMoneyline:'mnl',basketballSpread:'hdc',basketballTotal:'hilo',basketballMargin:'wnm'};
export function fromScan(ticket){
  const legs=(ticket.legs||[]).map(l=>{
    const marketKey=scanKeys[l.market]||'';
    return {...blankLeg(),home:l.home||'',away:l.away||'',matchNum:l.matchCode||'',marketKey,
      line:marketKey==='hdc'?String(l.handicap??''):marketKey==='hilo'?String(l.totalLine??''):'',
      options:l.picks?.length?l.picks.map(p=>{
        const label=String(p.pick||'').replace(/分$/,'');
        const code=(marketKey==='mnl'||marketKey==='hdc')&&['胜','负'].includes(label)?(label==='胜'?'h':'a'):
          Object.entries(options[marketKey]||{}).find(([,v])=>v===label)?.[0]||'';
        return {code,odd:p.odd===undefined||p.odd===null?'':String(p.odd),...(p.oddCandidates?.length?{oddCandidates:p.oddCandidates}: {})};
      }):[blankOption()]};
  });
  return {legs:legs.length?legs:[blankLeg()],date:ticket.date||'',time:chinaInput(ticket.purchasedAt),amount:String(ticket.amount??''),multiple:String(ticket.multiplier??'')};
}
export function baseCost(legs){return legs.length?2*legs.reduce((n,l)=>n*l.options.length,1):0;}
export const passName=n=>n===1?'单关':n+'串1';
export function payloadLegs(legs,date){
  return legs.map(l=>({matchId:l.matchId||'',homeTeamId:l.homeTeamId||'',awayTeamId:l.awayTeamId||'',kickoffAt:l.kickoffAt||'',league:l.league||'',marketKey:l.marketKey,matchNum:l.matchNum.trim(),away:l.away.trim(),home:l.home.trim(),salesDate:l.salesDate||date,
    line:['hdc','hilo'].includes(l.marketKey)&&String(l.line??'').trim()!==''?Number(l.line):null,
    options:l.options.map(o=>({code:o.code,label:options[l.marketKey]?.[o.code]||'',odd:Number(o.odd)}))}));
}

