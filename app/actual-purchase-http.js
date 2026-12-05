import {env} from 'cloudflare:workers';
import {ActualPurchaseSettlementStore} from './actual-purchase-store.js';
export const actualReply=(body,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'private, no-store, max-age=0'}});
export function actualAccount(request){return request.headers.get('oai-authenticated-user-id') || (process.env.NODE_ENV!=='production'?'local-dev':'');}
export function actualSameOrigin(request){const origin=request.headers.get('origin');return (!origin||origin===new URL(request.url).origin)&&request.headers.get('sec-fetch-site')!=='cross-site';}
export const actualStore=()=>new ActualPurchaseSettlementStore(process.env.NODE_ENV==='production'?env.DB:undefined,{local:process.env.NODE_ENV!=='production'});
export async function actualSmallBody(request){const reader=request.body?.getReader();if(!reader)return {};let text='',bytes=0;const decoder=new TextDecoder();while(true){const {done,value}=await reader.read();if(done)break;bytes+=value.byteLength;if(bytes>2048){await reader.cancel();throw new Error('请求内容过大');}text+=decoder.decode(value,{stream:true});}return text?JSON.parse(text+decoder.decode()):{};}
