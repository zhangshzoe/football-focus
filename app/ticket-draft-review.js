// Work with current form values so resolving one missing field does not discard the rest of a ticket.
export function ticketDraftIssues({date,purchasedAt,passType,blocked,legs,amount,multiplier,printedCount}) {
  const issues=[];
  if(blocked)issues.push('票面含冲突或不支持的过关，请分票核对');
  else if(!passType)issues.push('过关方式');
  else if(passType!==(legs.length===1?'单关':legs.length+'串1'))issues.push('过关场数与场次列表不符');
  if(!date)issues.push('销售日');
  if(!purchasedAt)issues.push('购买时间');
  if(!legs.length)issues.push('购买场次');
  let count=legs.length?1:0;
  for(const [index,leg] of legs.entries()){
    const missing=[],picks=leg.picks||[];
    if(!leg.match)missing.push('匹配赛事');
    if(!leg.market)missing.push('玩法');
    if(leg.market==='hhad'&&String(leg.handicap??'').trim()==='')missing.push('让球数');
    if(!picks.length)missing.push('投注选项');
    else if(picks.some(p=>!Number.isFinite(Number(p.odd))||Number(p.odd)<=1))missing.push('成交 SP');
    if(leg.review?.reasons?.length&&!leg.reviewed)missing.push('核对票面');
    if(missing.length)issues.push((leg.matchCode||'第'+(index+1)+'场')+' '+missing.join('、'));
    count*=picks.length;
  }
  const m=Number(multiplier),stake=Number(amount);
  if(!Number.isSafeInteger(m)||m<1)issues.push('投注倍数');
  if(!Number.isFinite(stake)||stake<=0)issues.push('投注金额');
  else if(count&&m>0&&2*count*m!==stake)issues.push('金额与注数、倍数不符');
  if(printedCount>0&&count>0&&count!==printedCount)issues.push('选项数量与票面注数不符');
  return issues;
}
