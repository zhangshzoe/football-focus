import {mkdir,readFile,writeFile,rename} from 'node:fs/promises';
import {createHash,randomUUID} from 'node:crypto';
import {join} from 'node:path';
import {actualPurchaseFingerprint} from './actual-purchases.js';
const directory=()=>join(process.cwd(),'data','basketball-actual-purchases');
const account=user=>'basketball-actual-purchases:'+user;
const file=user=>join(directory(),createHash('sha256').update(user).digest('hex')+'.json');
let queue=Promise.resolve();
export class BasketballActualStore{
  constructor(db,{local=false}={}){if(!db&&!local)throw new Error('篮球实购存储暂不可用');this.db=db;}
  async localRows(user){try{return JSON.parse(await readFile(file(user),'utf8'));}catch(e){if(e.code==='ENOENT')return [];throw e;}}
  async rows(user,cursor=''){
    if(this.db)return (await this.db.prepare('SELECT id,payload_json,deleted_at FROM actual_purchases WHERE user_id = ? AND id > ? ORDER BY id LIMIT 101').bind(account(user),cursor).all()).results||[];
    return (await this.localRows(user)).filter(r=>r.id>cursor).sort((a,b)=>a.id.localeCompare(b.id)).slice(0,101);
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
