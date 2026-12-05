// Copy only the saved ticket's editable fields, never its settlement projection.
export function draftFromActualPurchase(record) {
  const historical=record.copiedFrom?.source ?? record.source;
  const source=Object.fromEntries(['sourceId','sourceKind','batch','capturedAt','date','planId','planTitle'].map(key=>[key,historical?.[key]]));
  const date=record.source?.date || record.plan?.items?.[0]?.salesDate || record.plan?.items?.[0]?.matchDate || '';
  const legs=(record.plan?.items || []).map(item=>{
    const salesDate=item.salesDate || item.matchDate || date;
    const match={officialMatchId:String(item.officialMatchId ?? ''),matchId:item.matchId || '',salesDate,matchDate:item.matchDate || salesDate,kickoffAt:item.kickoffAt || '',home:item.home || '',away:item.away || '',league:item.league || '',handicap:item.handicap ?? ''};
    match.key=`${salesDate}|${match.officialMatchId}`;
    if(item.resultIdentityPending)match.resultIdentityPending=true;
    return {match,market:item.market,matchCode:item.matchId || '',picks:(item.picks?.length?item.picks:[{pick:item.pick,odd:item.odd}]).map(pick=>({pick:pick.pick,odd:pick.odd})),...(item.handicap!==undefined?{handicap:item.handicap}:{})};
  });
  return structuredClone({date,purchasedAt:record.purchasedAt,...(record.purchasedAtPrecision?{purchasedAtPrecision:record.purchasedAtPrecision}:{}),multiplier:record.multiplier,amount:record.stake,note:record.note || '',legs,copiedFrom:{recordId:record.id,purchasedAt:record.purchasedAt,...(record.purchasedAtPrecision?{purchasedAtPrecision:record.purchasedAtPrecision}:{}),source}});
}
