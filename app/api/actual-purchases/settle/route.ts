import {actualAccount,actualSameOrigin,actualStore,actualReply,actualSmallBody} from '../../../actual-purchase-http.js';
import {settleActualPurchasesDue} from '../../../actual-purchase-settlement.js';
import {isActualPurchaseId} from '../../../actual-purchases.js';
export const dynamic='force-dynamic';
export async function POST(request:Request){
  const user=actualAccount(request);if(!user)return actualReply({error:'请先登录后核验实购'},401);
  if(!actualSameOrigin(request))return actualReply({error:'禁止非同源写入'},403);
  let body;
  try{body=await actualSmallBody(request);if(!body||typeof body!=='object'||Array.isArray(body)||Object.keys(body).some(key=>key!=='cursor')||(body.cursor!==undefined&&body.cursor!==''&&!isActualPurchaseId(body.cursor)))throw new Error('核验请求无效');}catch{return actualReply({error:'核验请求无效'},400);}
  try{return actualReply(await settleActualPurchasesDue(actualStore(),user,{cursor:body.cursor||'',manual:true}));}catch{return actualReply({error:'实购核验暂不可用'},503);}
}
