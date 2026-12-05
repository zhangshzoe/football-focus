import {mkdir,readFile,writeFile,rename} from 'node:fs/promises';
import {createHash,randomUUID} from 'node:crypto';
import {join} from 'node:path';
import {actualPurchaseFingerprint,validateBasketballActualPurchase} from './actual-purchases.js';
const directory=()=>join(process.cwd(),'data','basketball-actual-purchases');
const account=user=>'basketball-actual-purchases:'+user;
const file=user=>join(directory(),createHash('sha256').update(user).digest('hex')+'.json');
let queue=Promise.resolve();
export const basketballActualVersion=payload=>createHash('sha256').update(payload).digest('hex');
export class BasketballActualUpdateError extends Error{
  constructor(message,status){super(message);this.status=status;}
}
const updateError=(message,status)=>{throw new BasketballActualUpdateError(message,status);};
function checkUpdate(existing,record,version){
  if(!existing||existing.deleted_at)updateError('实购记录不存在或已删除',404);
  if(basketballActualVersion(existing.payload_json)!==version)updateError('实购记录已更新，请刷新后重试',409);
  const original=JSON.parse(existing.payload_json);
  if(['id','sport','entryMode'].some(k=>original[k]!==record[k])||['sourceId','date','capturedAt','planId'].some(k=>original.source[k]!==record.source[k])||original.entryMode==='recommendation'&&actualPurchaseFingerprint(original.source)!==actualPurchaseFingerprint(record.source))updateError('不可更改实购编号、录入方式或原始来源',400);
}
export class BasketballActualStore{
  constructor(db,{local=false}={}){if(!db&&!local)throw new Error('篮球实购存储暂不可用');this.db=db;}
  async localRows(user){try{return JSON.parse(await readFile(file(user),'utf8'));}catch(e){if(e.code==='ENOENT')return [];throw e;}}
  async rows(user,cursor=''){
    if(this.db)return (await this.db.prepare('SELECT id,payload_json,deleted_at FROM actual_purchases WHERE user_id = ? AND id > ? ORDER BY id LIMIT 101').bind(account(user),cursor).all()).results||[];
    return (await this.localRows(user)).filter(r=>r.id>cursor).sort((a,b)=>a.id.localeCompare(b.id)).slice(0,101);
  }
  async update(user,value,version){
    if(typeof version!=='string'||! /^[0-9a-f]{64}$/.test(version))updateError('缺少有效记录版本，请刷新后重试',400);
    const record=validateBasketballActualPurchase(value),id=record.id,payload=JSON.stringify(record);
    if(this.db){
      const read=async()=>(await this.db.prepare('SELECT id,payload_json,deleted_at FROM actual_purchases WHERE user_id = ? AND id = ?').bind(account(user),id).all()).results?.[0];
      const existing=await read();checkUpdate(existing,record,version);
      // Compare the exact payload in the same UPDATE that writes the correction.
      const result=await this.db.prepare('UPDATE actual_purchases SET purchased_at = ?, payload_json = ? WHERE user_id = ? AND id = ? AND deleted_at IS NULL AND payload_json = ?').bind(record.purchasedAt,payload,account(user),id,existing.payload_json).run();
      if(Number(result.meta?.changes??result.changes)!==1){const current=await read();if(!current||current.deleted_at)updateError('实购记录不存在或已删除',404);updateError('实购记录已更新，请刷新后重试',409);}
      return {...record,version:basketballActualVersion(payload)};
    }
    const operation=queue.then(async()=>{const all=await this.localRows(user),existing=all.find(r=>r.id===id);checkUpdate(existing,record,version);existing.payload_json=payload;await mkdir(directory(),{recursive:true});const temp=file(user)+'.'+randomUUID()+'.tmp';await writeFile(temp,JSON.stringify(all));await rename(temp,file(user));return {...record,version:basketballActualVersion(payload)};});queue=operation.catch(()=>{});return operation;
  }
  async mutate(user,record,id){
    const now=new Date().toISOString(),payload=record?JSON.stringify(record):'';
    const check=existing=>{if(record&&(!existing||existing.deleted_at||actualPurchaseFingerprint(JSON.parse(existing.payload_json))!==actualPurchaseFingerprint(record)))throw new Error('该实购编号已被使用，请勿覆盖记录');};
    if(this.db){
      if(record)await this.db.prepare('INSERT OR IGNORE INTO actual_purchases(user_id,id,purchased_at,payload_json,created_at) VALUES(?,?,?,?,?)').bind(account(user),id,record.purchasedAt,payload,now).run();
      else await this.db.prepare('UPDATE actual_purchases SET deleted_at = ? WHERE user_id = ? AND id = ?').bind(now,account(user),id).run();
      check((await this.db.prepare('SELECT id,payload_json,deleted_at FROM actual_purchases WHERE user_id = ? AND id = ?').bind(account(user),id).all()).results?.[0]);return;
    }
    const operation=queue.then(async()=>{const all=await this.localRows(user),existing=all.find(r=>r.id===id);if(record){if(existing)check(existing);else all.push({id,payload_json:payload,deleted_at:null});}else if(existing)existing.deleted_at=now;await mkdir(directory(),{recursive:true});const temp=file(user)+'.'+randomUUID()+'.tmp';await writeFile(temp,JSON.stringify(all));await rename(temp,file(user));});queue=operation.catch(()=>{});await operation;
  }
}
