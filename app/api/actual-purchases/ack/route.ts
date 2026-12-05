import {actualAccount,actualSameOrigin,actualStore,actualReply,actualSmallBody} from '../../../actual-purchase-http.js';
import {isActualPurchaseId} from '../../../actual-purchases.js';
export const dynamic='force-dynamic';
export async function POST(request:Request){
  const user=actualAccount(request);if(!user)return actualReply({error:'请先登录后查看实购提示'},401);
  if(!actualSameOrigin(request))return actualReply({error:'禁止非同源写入'},403);
  let body;
  try{body=await actualSmallBody(request);if(!body||Object.keys(body).some(key=>!['id','version'].includes(key))||!isActualPurchaseId(body.id)||! /^[0-9a-f]{64}$/.test(body.version))throw new Error();}catch{return actualReply({error:'提示版本无效'},400);}
  try{return actualReply({acknowledged:await actualStore().ack(user,body.id,body.version)});}catch{return actualReply({error:'实购提示暂不可用'},503);}
}
