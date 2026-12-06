const scores=value=>String(value||"").match(/^(\d+)\s*:\s*(\d+)$/)?.slice(1).map(Number);
const outcome=(home,away)=>home>away?"胜":home===away?"平":"负";

export function halfFullActual(result){
 const full=scores(result?.fullScore);
 if(!full)return null;
 const half=scores(result?.halfScore);
 if(half)return {label:`${outcome(...half)}${outcome(...full)}`,halfScore:half.join(":"),fullScore:full.join(":")};
 const label=String(result?.halfFullResult||"");
 const verified=result?.halfFullResultBasis==="official_HAFU_combinationDesc"&&Number.isFinite(Date.parse(result?.identityVerifiedAt||""))&&/^https:\/\/(?:webapi|www|m)\.sporttery\.cn\//i.test(String(result?.sourcePage||""));
 return verified&&/^[胜平负]{2}$/.test(label)&&label[1]===outcome(...full)?{label,halfScore:"",fullScore:full.join(":")}:null;
}
