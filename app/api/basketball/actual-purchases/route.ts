import {env} from 'cloudflare:workers';
import history from '../../../../data/basketball-history-index.json';
import {BasketballActualStore,BasketballActualUpdateError,basketballActualVersion} from '../../../basketball/actual-store.js';
import {BASKETBALL_ACTUAL_MAX_BYTES,isActualPurchaseId,validateBasketballActualPurchase,settleBasketballActualPurchase,checkBasketballRecommendation} from '../../../basketball/actual-purchases.js';
export const dynamic='force-dynamic';
type StoredRow={id:string;payload_json:string;deleted_at:string|null};
const reply=(body:unknown,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'private, no-store, max-age=0'}});
const account=(request:Request)=>request.headers.get('oai-authenticated-user-id')||(process.env.NODE_ENV!=='production'?'local-dev':'');
const store=()=>new BasketballActualStore(process.env.NODE_ENV==='production'?env.DB:undefined,{local:process.env.NODE_ENV!=='production'});
const sameOrigin=(request:Request)=>(!request.headers.get('origin')||request.headers.get('origin')===new URL(request.url).origin)&&request.headers.get('sec-fetch-site')!=='cross-site';
async function body(request:Request){const reader=request.body?.getReader();if(!reader)throw new Error('缺少实购记录');const decoder=new TextDecoder();let content='',bytes=0;while(true){const {done,value}=await reader.read();if(done)break;bytes+=value.byteLength;if(bytes>BASKETBALL_ACTUAL_MAX_BYTES){await reader.cancel();throw new Error('实购内容过大');}content+=decoder.decode(value,{stream:true});}return JSON.parse(content+decoder.decode());}
export async function GET(request:Request){
  const user=account(request);if(!user)return reply({error:'请先登录后查看篮球实购'},401);
  const cursor=new URL(request.url).searchParams.get('cursor')||'';if(cursor&&!isActualPurchaseId(cursor))return reply({error:'分页游标无效'},400);
  try{const page:StoredRow[]=await store().rows(user,cursor),selected=page.slice(0,100);return reply({records:selected.filter(r=>!r.deleted_at).map(r=>{const record=JSON.parse(r.payload_json);return {...record,version:basketballActualVersion(r.payload_json),settlement:settleBasketballActualPurchase(record,history)};}),nextCursor:page.length>100?selected.at(-1)!.id:null});}catch{return reply({error:'篮球实购存储暂不可用'},503);}
}
export async function POST(request:Request){
  const user=account(request);if(!user)return reply({error:'请先登录后保存篮球实购'},401);if(!sameOrigin(request))return reply({error:'禁止非同源写入'},403);
  let record;try{record=validateBasketballActualPurchase((await body(request)).record);checkBasketballRecommendation(record,history);}catch(error){return reply({error:error instanceof Error?error.message:'篮球实购记录无效'},400);}
  try{await store().mutate(user,record,record.id);return reply({record:{...record,version:basketballActualVersion(JSON.stringify(record)),settlement:settleBasketballActualPurchase(record,history)}});}catch(error){const conflict=error instanceof Error&&error.message.includes('编号已被使用');return reply({error:conflict?error.message:'篮球实购存储暂不可用'},conflict?409:503);}
}
export async function PATCH(request:Request){
  const user=account(request);if(!user)return reply({error:'请先登录后更新篮球实购'},401);if(!sameOrigin(request))return reply({error:'禁止非同源写入'},403);
  let record,version;try{const value=await body(request);record=validateBasketballActualPurchase(value.record);version=value.version;checkBasketballRecommendation(record,history);}catch(error){return reply({error:error instanceof Error?error.message:'篮球实购记录无效'},400);}
  try{const updated=await store().update(user,record,version);return reply({record:{...updated,settlement:settleBasketballActualPurchase(updated,history)}});}catch(error){return error instanceof BasketballActualUpdateError?reply({error:error.message},error.status):reply({error:'篮球实购存储暂不可用'},503);}
}
export async function DELETE(request:Request){
  const user=account(request);if(!user)return reply({error:'请先登录后删除误录'},401);if(!sameOrigin(request))return reply({error:'禁止非同源写入'},403);const id=new URL(request.url).searchParams.get('id');if(!isActualPurchaseId(id))return reply({error:'实购编号无效'},400);try{await store().mutate(user,null,id);return reply({deleted:true});}catch{return reply({error:'篮球实购存储暂不可用'},503);}
}
