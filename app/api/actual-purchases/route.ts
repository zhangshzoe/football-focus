import { env } from 'cloudflare:workers';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { NextResponse } from 'next/server';
import { ACTUAL_PURCHASE_MAX_BYTES, actualPurchaseFingerprint, isActualPurchaseId, validateActualPurchase } from '../../actual-purchases.js';
import {ActualPurchaseSettlementStore} from '../../actual-purchase-store.js';

export const dynamic = 'force-dynamic';
const headers = {'Cache-Control':'private, no-store, max-age=0'};
type Stored = {id:string; payload_json:string; deleted_at:string|null};
type Database = {prepare(sql:string):{bind(...values:unknown[]):{all<T>():Promise<{results?:T[]}>;run():Promise<unknown>}}};
const directory = join(process.cwd(),'data','actual-purchases');
let queue: Promise<unknown> = Promise.resolve();
const reply = (body:unknown,status=200)=>NextResponse.json(body,{status,headers});
const account = (request:Request)=>request.headers.get('oai-authenticated-user-id') || (process.env.NODE_ENV !== 'production' ? 'local-dev' : '');
const database = ()=>process.env.NODE_ENV === 'production' ? env.DB as Database | undefined : undefined;
const localPath = (user:string)=>join(directory,createHash('sha256').update(user).digest('hex')+'.json');
async function localRows(user:string):Promise<Stored[]> {
  try {return JSON.parse(await readFile(localPath(user),'utf8'));}
  catch(error) {if((error as NodeJS.ErrnoException).code === 'ENOENT')return [];throw error;}
}
async function rows(user:string,after='') {
  const db=database();
  if(db)return (await db.prepare('SELECT id, payload_json, deleted_at FROM actual_purchases WHERE user_id = ? AND id > ? ORDER BY id LIMIT 101').bind(user,after).all<Stored>()).results || [];
  if(process.env.NODE_ENV === 'production')throw new Error('实购存储暂不可用');
  return (await localRows(user)).filter(r=>r.id > after).sort((a,b)=>a.id.localeCompare(b.id)).slice(0,101);
}
function sameOrigin(request:Request) {
  const origin=request.headers.get('origin');
  return (!origin || origin === new URL(request.url).origin) && request.headers.get('sec-fetch-site') !== 'cross-site';
}
async function limitedBody(request:Request) {
  if(Number(request.headers.get('content-length')) > ACTUAL_PURCHASE_MAX_BYTES)throw new Error('实购内容过大');
  const reader=request.body?.getReader();if(!reader)throw new Error('缺少实购记录');
  const decoder=new TextDecoder();let body='',size=0;
  while(true){const {value,done}=await reader.read();if(done)break;size+=value.byteLength;if(size>ACTUAL_PURCHASE_MAX_BYTES){await reader.cancel();throw new Error('实购内容过大');}body+=decoder.decode(value,{stream:true});}
  return JSON.parse(body+decoder.decode());
}
async function mutate(user:string,record:ReturnType<typeof validateActualPurchase>|null,id:string) {
  const payload=record ? JSON.stringify(record) : '', db=database(), now=new Date().toISOString();
  if(db){
    if(record)await db.prepare('INSERT OR IGNORE INTO actual_purchases (user_id,id,purchased_at,payload_json,created_at) VALUES (?,?,?,?,?)').bind(user,id,record.purchasedAt,payload,now).run();
    else await db.prepare('UPDATE actual_purchases SET deleted_at = ? WHERE user_id = ? AND id = ?').bind(now,user,id).run();
    const existing=(await db.prepare('SELECT id,payload_json,deleted_at FROM actual_purchases WHERE user_id = ? AND id = ?').bind(user,id).all<Stored>()).results?.[0];
    if(record && (!existing || existing.deleted_at || actualPurchaseFingerprint(JSON.parse(existing.payload_json)) !== actualPurchaseFingerprint(record)))throw new Error('该实购编号已被使用，请勿覆盖记录');
    return existing;
  }
  if(process.env.NODE_ENV === 'production')throw new Error('实购存储暂不可用');
  const operation=queue.then(async()=>{
    const all=await localRows(user),existing=all.find(r=>r.id === id);
    if(record){
      if(existing && (existing.deleted_at || actualPurchaseFingerprint(JSON.parse(existing.payload_json)) !== actualPurchaseFingerprint(record)))throw new Error('该实购编号已被使用，请勿覆盖记录');
      if(!existing)all.push({id,payload_json:payload,deleted_at:null});
    }else if(existing)existing.deleted_at=now;
    await mkdir(directory,{recursive:true});await writeFile(localPath(user),JSON.stringify(all));
  });queue=operation.catch(()=>{});await operation;
}
export async function GET(request:Request){
  const user=account(request);if(!user)return reply({error:'请先登录后查看实购记录'},401);
  const cursor=new URL(request.url).searchParams.get('cursor') || '';
  if(cursor && !isActualPurchaseId(cursor))return reply({error:'分页游标无效'},400);
  try {const page=await rows(user,cursor),selected=page.slice(0,100),store=new ActualPurchaseSettlementStore(database(),{local:process.env.NODE_ENV!=='production'});return reply({records:await Promise.all(selected.filter(r=>!r.deleted_at).map(async r=>({...JSON.parse(r.payload_json),settlement:await store.get(user,r.id)}))),nextCursor:page.length>100 ? selected.at(-1)!.id : null});}
  catch{return reply({error:'实购存储暂不可用'},503);}
}
export async function POST(request:Request){
  const user=account(request);if(!user)return reply({error:'请先登录后记录实购'},401);
  if(!sameOrigin(request))return reply({error:'禁止非同源写入'},403);
  let record;
  try{record=validateActualPurchase((await limitedBody(request)).record);}catch(error){return reply({error:error instanceof Error ? error.message : '实购记录无效'},400);}
  try{await mutate(user,record,record.id);return reply({record});}
  catch(error){const conflict=error instanceof Error && error.message.includes('编号已被使用');return reply({error:conflict ? (error as Error).message : '实购存储暂不可用'},conflict ? 409 : 503);}
}
export async function DELETE(request:Request){
  const user=account(request);if(!user)return reply({error:'请先登录后删除误录'},401);
  if(!sameOrigin(request))return reply({error:'禁止非同源写入'},403);
  const id=new URL(request.url).searchParams.get('id');if(!isActualPurchaseId(id))return reply({error:'实购编号无效'},400);
  try{await mutate(user,null,id!);return reply({deleted:true});}catch{return reply({error:'实购存储暂不可用'},503);}
}
