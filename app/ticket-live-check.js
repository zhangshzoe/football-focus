// Read-only cross-check of the current form. Never changes a selection or an SP.
export function checkEditedTicket(legs,passType,countPrinted,stake,multiplier,printedMax){
 const m=Number(multiplier),target=Number(printedMax);
 if(!legs.length||passType!==(legs.length===1?'单关':legs.length+'串1')||!Number.isInteger(m)||m<1||!Number.isFinite(target)||target<=0)return null;
 const count=legs.reduce((n,l)=>n*(l.picks?.length||0),1);
 if(!count||count!==countPrinted||Number(stake)!==2*m*count||legs.some(l=>!l.market))return null;
 const absent=legs.flatMap((l,i)=>l.picks.filter(p=>!(Number(p.odd)>1&&Number.isFinite(Number(p.odd)))).map(p=>({i,pick:p.pick})));
 if(absent.length){
  // A sole suggested reading is still provisional. Flag contradictions among
  // suggestions before the user accepts them, without modifying any input.
  const provisional=legs.map(l=>l.picks.map(p=>Number(p.odd)>1?Number(p.odd):p.oddCandidates?.length===1?Number(p.oddCandidates[0]):NaN));
  if(provisional.every(group=>group.every(n=>Number.isFinite(n)&&n>1))){
   const cents=200*provisional.reduce((product,group)=>product*Math.max(...group),1),printed=Math.round(target*100);
   if(![Math.floor(cents+1e-8),Math.round(cents+1e-8)].some(c=>c*m===printed)){
    return {state:'candidate-mismatch',value:Math.round(cents+1e-8)*m/100};
   }
  }
 }
 if(absent.length>1||absent.length===1&&legs[absent[0].i].picks.length!==1)return null;
 const factor=legs.reduce((n,l,i)=>n*(absent.length&&i===absent[0].i?1:Math.max(...l.picks.map(p=>Number(p.odd)))),2);
 if(!Number.isFinite(factor))return null;
 if(absent.length){const estimated=target/(factor*m);return estimated>1?{state:'estimate',leg:absent[0].i,label:absent[0].pick,value:estimated}:null;}
 const cents=factor*100,expected=Math.round(cents+1e-8)*m/100,printed=Math.round(target*100);
 const matches=[Math.floor(cents+1e-8),Math.round(cents+1e-8)].some(c=>c*m===printed);
 return {state:matches?'consistent':'mismatch',value:expected};
}
