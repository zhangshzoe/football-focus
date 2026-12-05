import {mkdir,readFile,writeFile,rename} from 'node:fs/promises';
import {createHash,randomUUID} from 'node:crypto';
import {join} from 'node:path';
const directory=()=>join(process.cwd(),'data','actual-purchases');
const path=user=>join(directory(),createHash('sha256').update(user).digest('hex')+'.settlements.json');
let queue=Promise.resolve();
async function read(user){try{return JSON.parse(await readFile(path(user),'utf8'));}catch(error){if(error.code==='ENOENT')return {};throw error;}}
export class ActualPurchaseSettlementStore {
  constructor(db,{local=false}={}){if(!db&&!local)throw new Error('实购存储暂不可用');this.db=db;}
  async records(user,cursor='',limit=26){
    if(this.db)return (await this.db.prepare('SELECT id,payload_json FROM actual_purchases WHERE user_id = ? AND deleted_at IS NULL AND id > ? ORDER BY id LIMIT ?').bind(user,cursor,limit).all()).results || [];
    let rows;try{rows=JSON.parse(await readFile(join(directory(),createHash('sha256').update(user).digest('hex')+'.json'),'utf8'));}catch(error){if(error.code==='ENOENT')return [];throw error;}
    return rows.filter(r=>!r.deleted_at&&r.id>cursor).sort((a,b)=>a.id.localeCompare(b.id)).slice(0,limit);
  }
  async get(user,id){
    if(!this.db)return (await read(user))[id] || null;
    const row=(await this.db.prepare('SELECT payload_json,version,ack_version FROM actual_purchase_settlements WHERE user_id = ? AND purchase_id = ?').bind(user,id).all()).results?.[0];
    return row ? {...JSON.parse(row.payload_json),unread:row.version!==row.ack_version && JSON.parse(row.payload_json).unread}:null;
  }
  async dateCache(user,date,value){
    if(this.db){
      if(value)await this.db.prepare('INSERT INTO actual_purchase_result_cache(user_id,result_date,payload_json,checked_at) VALUES(?,?,?,?) ON CONFLICT(user_id,result_date) DO UPDATE SET payload_json=excluded.payload_json,checked_at=excluded.checked_at WHERE actual_purchase_result_cache.checked_at <= excluded.checked_at').bind(user,date,JSON.stringify(value),value.attemptedAt||value.checkedAt).run();
      const row=(await this.db.prepare('SELECT payload_json FROM actual_purchase_result_cache WHERE user_id = ? AND result_date = ?').bind(user,date).all()).results?.[0];return row?JSON.parse(row.payload_json):null;
    }
    if(!value)return (await read(user))._results?.[date] || null;
    const task=queue.then(async()=>{const all=await read(user);all._results={...all._results,[date]:value};await mkdir(directory(),{recursive:true});await writeFile(path(user),JSON.stringify(all));});queue=task.catch(()=>{});await task;return value;
  }
  async save(user,id,settlement,previous){
    if(this.db){
      // Compare-and-set prevents concurrent refreshes from replacing newer/acked versions.
      await this.db.prepare('INSERT INTO actual_purchase_settlements(user_id,purchase_id,payload_json,version,ack_version,checked_at) SELECT ?,?,?,?,?,? WHERE EXISTS (SELECT 1 FROM actual_purchases WHERE user_id = ? AND id = ? AND deleted_at IS NULL) ON CONFLICT(user_id,purchase_id) DO UPDATE SET payload_json=excluded.payload_json,version=excluded.version,checked_at=excluded.checked_at WHERE actual_purchase_settlements.version = ? AND actual_purchase_settlements.checked_at <= excluded.checked_at').bind(user,id,JSON.stringify(settlement),settlement.version,previous?.version===settlement.version ? null : previous?.version || null,settlement.lastAttemptAt||settlement.checkedAt,user,id,previous?.version || '').run();
      return;
    }
    const task=queue.then(async()=>{const all=await read(user);const current=all[id];if(current && current.version!==previous?.version)return;all[id]={...settlement,unread:current?.version===settlement.version ? current.unread : settlement.unread};await mkdir(directory(),{recursive:true});const temp=path(user)+'.'+randomUUID()+'.tmp';await writeFile(temp,JSON.stringify(all));await rename(temp,path(user));});queue=task.catch(()=>{});await task;
  }
  async ack(user,id,version){
    if(this.db){await this.db.prepare('UPDATE actual_purchase_settlements SET ack_version = ? WHERE user_id = ? AND purchase_id = ? AND version = ? AND EXISTS (SELECT 1 FROM actual_purchases WHERE user_id = ? AND id = ? AND deleted_at IS NULL)').bind(version,user,id,version,user,id).run();return (await this.get(user,id))?.version===version;}
    let acknowledged=false;const task=queue.then(async()=>{const all=await read(user);if(all[id]?.version===version){all[id].unread=false;acknowledged=true;await mkdir(directory(),{recursive:true});await writeFile(path(user),JSON.stringify(all));}});queue=task.catch(()=>{});await task;return acknowledged;
  }
}
