import {parseTicketTextCandidates} from './ticket-text-parser.js';
import {boundedPriceReadings} from './football-ticket-evidence.js';

const codes=t=>t.legs.map(l=>l.matchCode);
const canonicalCode=code=>String(code).replace(/^周[一二三四五六日?]/,'');
const complete=t=>!!t.passType&&!t.unsupportedPass&&t.legs.length>0;
function score(t){
  const known=t.legs.flatMap(l=>l.picks).filter(p=>p.odd>1).length;
  return (complete(t)?36:0)+(t.passType?10:0)+(t.amount>0?9:0)+(t.multiplier>0?8:0)+(t.date?6:0)+(t.purchasedAt?1:0)
    +t.legs.reduce((n,l)=>n+(l.market?4:0)+Math.min(l.picks.length,8)*2+(l.market==='hhad'&&l.handicap?2:0),0)+Math.min(known,24)*4
    +(t.checks||[]).reduce((n,c)=>n+(c.status==='verified'?8:c.status==='mismatch'?-18:0),0);
}
function sameReceipt(a,b){
  if(a.sport!==b.sport||a.date&&b.date&&a.date!==b.date||a.passType&&b.passType&&a.passType!==b.passType)return false;
  const x=codes(a),y=codes(b);if(!x.length||!y.length)return false;
  // A fragment may be improved only by a reading that includes its matches in order.
  let i=0;
  for(const code of y){const z=x[i];if(z&&(code===z||((code.includes('?')||z.includes('?'))&&canonicalCode(code)===canonicalCode(z))))i++;}
  return i===x.length;
}
// The maximum payout validates only the largest SP in each leg. Smaller
// selections always need their own optical evidence.
function reconcileMaximum(best,peers,evidence){
  const all=[best,...peers],count=best.legs.reduce((n,l)=>n*l.picks.length,1);
  if(!complete(best)||!count||best.printedBetCount!==count||!best.multiplier||best.amount!==2*count*best.multiplier)return;
  const compatible=all.filter(t=>(!t.date||!best.date||t.date===best.date)&&(!t.multiplier||t.multiplier===best.multiplier)&&(!t.amount||t.amount===best.amount)&&(!t.printedBetCount||t.printedBetCount===count));
  const maximums=[...new Set(compatible.map(t=>t.printedReturn).filter(n=>n>0))];if(!maximums.length)return;
  const slots=[];
  for(const [li,l] of best.legs.entries())for(const p of l.picks){
    const observations=compatible.flatMap(t=>t.legs.filter(a=>canonicalCode(a.matchCode)===canonicalCode(l.matchCode)&&a.market===l.market).flatMap(a=>a.picks.filter(q=>q.pick===p.pick)));
    const opt=q=>q.odd?[q.odd]:(q.oddCandidates||[]);
    const alternatives=[...new Set(observations.flatMap(opt))].filter(n=>Number.isFinite(n)&&n>1);
    const possible=p.odd?[p.odd]:alternatives;
    if(!possible.length || possible.length>4 || (new Set(observations.map(q=>q.odd).filter(Boolean))).size>1)return;
    slots.push({li,p,observations,opt,possible});
  }
  if(!slots.length||slots.reduce((n,s)=>n*s.possible.length,1)>256)return;
  let combos=[[]];for(const s of slots)combos=combos.flatMap(c=>s.possible.map(n=>[...c,n]));
  const solutions=[];
  for(const v of combos){
    const max=best.legs.map((_,li)=>Math.max(...v.filter((__,i)=>slots[i].li===li)));
    const cents=200*max.reduce((n,x)=>n*x,1);
    for(const target of maximums)if([Math.floor(cents+1e-8),Math.round(cents+1e-8)].some(c=>c*best.multiplier===Math.round(target*100)))solutions.push({v,max,target});
  }
  if(!solutions.length||new Set(solutions.map(s=>s.target)).size!==1)return;
  const target=solutions[0].target;
  if(maximums.length>1&&best.printedReturn!==target&&compatible.filter(t=>t.printedReturn===target).length<2)return;
  for(const [i,s] of slots.entries()){
    if(s.p.odd)continue;
    const value=solutions[0].v[i];
    if(!solutions.every(x=>x.v[i]===value))continue;
    const isMax=solutions.every(x=>x.max[s.li]===value);
    const optical=new Set(boundedPriceReadings(evidence,best.legs[s.li],s.p.pick));
    if(optical.size>1||optical.size===1&&!optical.has(value))continue;
    const opticallyRead=optical.has(value)||s.observations.some(q=>q.odd===value&&(!q.oddEvidence||q.oddEvidence==='same-leg-cropped-row'));
    if(!isMax&&!opticallyRead)continue;
    if(s.observations.filter(q=>s.opt(q).includes(value)).length<2)continue;
    s.p.odd=value;s.p.oddEvidence=isMax?'same-ticket-multiple-reads-and-printed-maximum':'same-selection-optical-reread';delete s.p.oddCandidates;
    const leg=best.legs[s.li];leg.review=leg.review||{raw:'',reasons:[]};
    leg.review.reasons=leg.review.reasons.filter(r=>!r.startsWith(s.p.pick+' SP 未确认'));
    leg.review.reasons.push(s.p.pick+(isMax?' SP 经多次识别和票面最高奖金核验，请核对':' SP 经同场同一选项独立复读，请核对'));
  }
  best.printedReturn=target;
  if(best.legs.every(l=>l.picks.every(p=>p.odd>1))){
    best.checks=[...(best.checks||[]).filter(c=>c.code!=='printed-return'),{code:'printed-return',status:'verified',message:'当前选项与票面最高奖金一致'}];
  }
}
export function readTicketPanel(primary,evidence=[],readings=[]){
  const initial=parseTicketTextCandidates(primary,evidence);
  if(initial.length!==1||initial[0].sport==='basketball'||initial[0].passReviewKind==='unsupported'||!Array.isArray(readings))return initial;
  const anchor=initial[0],options=[anchor],seen=new Set([primary]);
  for(const read of readings.slice(0,9)){
    if(!read||!read.text||seen.has(read.text))continue;seen.add(read.text);
    const parsed=parseTicketTextCandidates(read.text,evidence);
    if(parsed.length!==1||parsed[0].passReviewKind==='unsupported'||(!sameReceipt(anchor,parsed[0])&&!sameReceipt(parsed[0],anchor)))continue;
    options.push(parsed[0]);
  }
  if(options.length===1)return initial;
  const best=options.reduce((a,b)=>score(b)>score(a)?b:a);
  const aligned=options.filter(t=>t!==best && (sameReceipt(t,best)||sameReceipt(best,t)));
  if(!best.purchasedAt&&anchor.purchasedAt&&best.date===anchor.date&&sameReceipt(anchor,best))best.purchasedAt=anchor.purchasedAt;
  // No calculated amount is presented as printed money. Another reading
  // must explicitly contain the amount, and the count and multiplier must agree.
  if(complete(best)&&best.printedBetCount>0&&(!best.amount||!best.multiplier)){
    const reads=[best,...aligned],amounts=new Set(reads.map(t=>t.amount).filter(n=>n>0));
    const multipliers=new Set(reads.map(t=>t.multiplier||t.headerMultiplierCandidate).filter(n=>n>0));
    const pairs=[];
    for(const a of amounts)for(const m of multipliers)if(2*best.printedBetCount*m===a&&(!best.amount||best.amount===a)&&(!best.multiplier||best.multiplier===m)&&
      (reads.some(t=>t.multiplier===m)||reads.filter(t=>t.headerMultiplierCandidate===m).length>=2))pairs.push([a,m]);
    if(pairs.length===1){[best.amount,best.multiplier]=pairs[0];best.amountEvidence='same-ticket-printed-amount-and-count';best.multiplierEvidence='same-ticket-printed-amount-and-count';best.warnings=best.warnings.filter(w=>!w.startsWith('投注金额未识别'));best.warnings.push('票头金额与倍数已对照本票的多次读数和票尾注数');}
  }
  for(const leg of best.legs){
    const ordinal=canonicalCode(leg.matchCode);
    const peers=aligned.flatMap(t=>t.legs.filter(l=>canonicalCode(l.matchCode)===ordinal));
    const weekdays=new Set(peers.map(l=>l.matchCode).filter(c=>/^周[一二三四五六日]\d{3}$/.test(c)));
    if(leg.matchCode.includes('?')&&weekdays.size===1&&best.date){
      const code=[...weekdays][0], weekday='日一二三四五六'[new Date(best.date+'T12:00:00Z').getUTCDay()];
      if(code[1]===weekday){leg.matchCode=code;if(leg.review)leg.review.reasons=leg.review.reasons.filter(s=>!s.includes('场次星期未确认'));}
    }
    if(leg.market==='hhad' && leg.handicap===undefined){
      const signs=new Set(peers.filter(l=>l.market==='hhad' && l.handicap!==undefined).map(l=>l.handicap));
      if(signs.size===1){leg.handicap=[...signs][0];if(leg.review)leg.review.reasons=leg.review.reasons.filter(s=>!s.includes('让球数未确认')&&!s.includes('方向仍需核对'));}
    }
  }
  const rivals=options.filter(t=>t!==best&&complete(t)&&sameReceipt(best,t)&&sameReceipt(t,best));
  for(const leg of best.legs)for(const p of leg.picks){
    if(!p.odd)continue;
    const values=new Set([p.odd]);
    for(const t of rivals){const other=t.legs.find(l=>l.matchCode===leg.matchCode&&l.market===leg.market)?.picks.find(q=>q.pick===p.pick);if(other?.odd)values.add(other.odd);}
    if(values.size<2)continue;
    delete p.odd;delete p.oddEvidence;p.oddCandidates=[...values].sort((a,b)=>a-b);
    const why=p.pick+' 的成交 SP 在不同识别结果中不一致，请按原票选择';
    leg.review=leg.review||{raw:'',reasons:[]};leg.review.reasons.push(why);best.reviewRequired=true;
    best.checks=(best.checks||[]).filter(c=>c.code!=='printed-return');
  }
  reconcileMaximum(best,aligned,evidence);
  return [best];
}
