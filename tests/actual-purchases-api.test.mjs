import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile,mkdtemp,rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import ts from 'typescript';
import { DatabaseSync } from 'node:sqlite';
import { fixture } from './actual-purchases.test.mjs';
test('account isolation, idempotency, soft delete, origin and body bounds',async()=>{
  const original=process.cwd(),folder=await mkdtemp(join(tmpdir(),'actual-purchases-'));
  let code=ts.transpileModule(await readFile(new URL('../app/api/actual-purchases/route.ts',import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText;
  code=code.replace("import { env } from 'cloudflare:workers';","const env={};").replace("import { NextResponse } from 'next/server';","const NextResponse={json:(body,init)=>Response.json(body,init)};").replace("'../../actual-purchases.js'",JSON.stringify(new URL('../app/actual-purchases.js',import.meta.url).href)).replace("'../../actual-purchase-store.js'",JSON.stringify(new URL('../app/actual-purchase-store.js',import.meta.url).href));
  process.chdir(folder);
  try{
    const api=await import('data:text/javascript;base64,'+Buffer.from(code).toString('base64'));
    const request=(user,method='GET',body,origin='https://test.local')=>new Request('https://test.local/api/actual-purchases',{method,headers:{'oai-authenticated-user-id':user,origin},...(body ? {body:JSON.stringify(body)}:{})});
    const record=fixture();assert.equal((await api.POST(request('a','POST',{record}))).status,200);
    assert.equal((await api.POST(request('a','POST',{record}))).status,200);
    assert.equal((await api.POST(request('a','POST',{record:{...record,note:'changed'}}))).status,409);
    assert.equal((await (await api.GET(request('b'))).json()).records.length,0);
    assert.equal((await (await api.GET(request('a'))).json()).records.length,1);
    assert.equal((await api.POST(request('a','POST',{record},'https://evil.local'))).status,403);
    assert.equal((await api.POST(request('a','POST',{record,note:'x'.repeat(160000)}))).status,400);
    await api.DELETE(new Request('https://test.local/api/actual-purchases?id='+record.id,{method:'DELETE',headers:{'oai-authenticated-user-id':'b'}}));
    assert.equal((await (await api.GET(request('a'))).json()).records.length,1);
    await api.DELETE(new Request('https://test.local/api/actual-purchases?id='+record.id,{method:'DELETE',headers:{'oai-authenticated-user-id':'a'}}));
    assert.equal((await (await api.GET(request('a'))).json()).records.length,0);
    assert.equal((await api.POST(request('a','POST',{record}))).status,409);
    process.env.NODE_ENV='production';
    assert.equal((await api.GET(new Request('https://test.local/api/actual-purchases'))).status,401);
    assert.equal((await api.GET(request('a'))).status,503);
  }finally{delete process.env.NODE_ENV;process.chdir(original);await rm(folder,{recursive:true,force:true});}
});

test('production D1 SQL isolates accounts, paginates, preserves immutable IDs and soft deletes',async()=>{
  const sqlite=new DatabaseSync(':memory:');
  const migration=await readFile(new URL('../drizzle/0008_majestic_prism.sql',import.meta.url),'utf8');sqlite.exec(migration);
  sqlite.exec(await readFile(new URL('../drizzle/0009_peaceful_warpath.sql',import.meta.url),'utf8'));
  const adapter={prepare(sql){return {bind(...values){return {async all(){return {results:sqlite.prepare(sql).all(...values)};},async run(){return sqlite.prepare(sql).run(...values);}};}};}};
  globalThis.__actualPurchaseTestEnv={DB:adapter};
  const previous=process.env.NODE_ENV;process.env.NODE_ENV='production';
  try{
    let code=ts.transpileModule(await readFile(new URL('../app/api/actual-purchases/route.ts',import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText;
    code=code.replace("import { env } from 'cloudflare:workers';","const env=globalThis.__actualPurchaseTestEnv;").replace("import { NextResponse } from 'next/server';","const NextResponse={json:(body,init)=>Response.json(body,init)};").replace("'../../actual-purchases.js'",JSON.stringify(new URL('../app/actual-purchases.js',import.meta.url).href)).replace("'../../actual-purchase-store.js'",JSON.stringify(new URL('../app/actual-purchase-store.js',import.meta.url).href));
    const api=await import('data:text/javascript;base64,'+Buffer.from(code).toString('base64'));
    const request=(user,method='GET',body,query='')=>new Request('https://test.local/api/actual-purchases'+query,{method,headers:{'oai-authenticated-user-id':user,origin:'https://test.local'},...(body?{body:JSON.stringify(body)}:{})});
    const record=fixture();
    assert.equal((await api.POST(request('alice','POST',{record}))).status,200);
    assert.equal((await api.POST(request('alice','POST',{record}))).status,200);
    assert.equal((await api.POST(request('bob','POST',{record}))).status,200);
    assert.equal(sqlite.prepare('SELECT count(*) AS n FROM actual_purchases').get().n,2);
    assert.equal((await api.POST(request('alice','POST',{record:{...record,note:'changed'}}))).status,409);
    const insert=sqlite.prepare('INSERT INTO actual_purchases(user_id,id,purchased_at,payload_json,created_at) VALUES(?,?,?,?,?)');
    for(let i=0;i<102;i++){
      const next={...record,id:`22345678-1234-4234-8234-${String(i).padStart(12,'0')}`};
      insert.run('alice',next.id,next.purchasedAt,JSON.stringify(next),next.purchasedAt);
    }
    const first=await (await api.GET(request('alice'))).json();assert.equal(first.records.length,100);assert.ok(first.nextCursor);
    const second=await (await api.GET(request('alice','GET',null,'?cursor='+first.nextCursor))).json();assert.equal(second.records.length,3);assert.equal(second.nextCursor,null);
    assert.equal(new Set([...first.records,...second.records].map(r=>r.id)).size,103);
    assert.equal((await (await api.GET(request('bob'))).json()).records.length,1);
    assert.equal((await api.DELETE(request('bob','DELETE',null,'?id='+record.id))).status,200);
    assert.equal((await (await api.GET(request('bob'))).json()).records.length,0);
    assert.equal((await (await api.GET(request('alice'))).json()).records.length,100);
    assert.ok(sqlite.prepare('SELECT deleted_at FROM actual_purchases WHERE user_id=? AND id=?').get('bob',record.id).deleted_at);
    assert.equal((await api.POST(request('bob','POST',{record}))).status,409);
    assert.equal((await api.GET(request('alice'))).headers.get('cache-control'),'private, no-store, max-age=0');
  }finally{if(previous===undefined)delete process.env.NODE_ENV;else process.env.NODE_ENV=previous;delete globalThis.__actualPurchaseTestEnv;sqlite.close();}
});
test('private settlement and ack endpoints reject account overrides, foreign origins and malformed cursors',async()=>{
  const sqlite=new DatabaseSync(':memory:');
  for(const file of ['0008_majestic_prism.sql','0009_peaceful_warpath.sql'])sqlite.exec(await readFile(new URL('../drizzle/'+file,import.meta.url),'utf8'));
  const db={prepare(sql){return {bind(...values){return {async all(){return {results:sqlite.prepare(sql).all(...values)};},async run(){return sqlite.prepare(sql).run(...values);}};}};}};
  globalThis.__actualEndpointEnv={DB:db};const previous=process.env.NODE_ENV;process.env.NODE_ENV='production';
  const data=code=>'data:text/javascript;base64,'+Buffer.from(code).toString('base64');
  try{
    let helper=await readFile(new URL('../app/actual-purchase-http.js',import.meta.url),'utf8');
    helper=helper.replace("import {env} from 'cloudflare:workers';",'const env=globalThis.__actualEndpointEnv;').replace("'./actual-purchase-store.js'",JSON.stringify(new URL('../app/actual-purchase-store.js',import.meta.url).href));
    const load=async name=>{let code=ts.transpileModule(await readFile(new URL(`../app/api/actual-purchases/${name}/route.ts`,import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText;code=code.replace("'../../../actual-purchase-http.js'",JSON.stringify(data(helper))).replace("'../../../actual-purchase-settlement.js'",JSON.stringify(new URL('../app/actual-purchase-settlement.js',import.meta.url).href)).replace("'../../../actual-purchases.js'",JSON.stringify(new URL('../app/actual-purchases.js',import.meta.url).href));return import(data(code));};
    const settle=await load('settle'),ack=await load('ack');
    const request=(body,user='a',origin='https://test.local')=>new Request('https://test.local/api',{method:'POST',headers:{...(user?{'oai-authenticated-user-id':user}:{}),origin},body:JSON.stringify(body)});
    assert.equal((await settle.POST(request({},''))).status,401);assert.equal((await ack.POST(request({},''))).status,401);
    assert.equal((await settle.POST(request({},'a','https://evil.local'))).status,403);assert.equal((await ack.POST(request({},'a','https://evil.local'))).status,403);
    assert.equal((await settle.POST(request({userId:'bob'}))).status,400);assert.equal((await settle.POST(request({cursor:'bad'}))).status,400);
    const summary=await settle.POST(request({}));assert.equal(summary.status,200);assert.equal((await summary.json()).nextCursor,null);
    assert.equal((await ack.POST(request({id:fixture().id,version:'bad'}))).status,400);
    const response=await ack.POST(request({id:fixture().id,version:'a'.repeat(64)}));assert.equal(response.status,200);assert.equal((await response.json()).acknowledged,false);
  }finally{if(previous===undefined)delete process.env.NODE_ENV;else process.env.NODE_ENV=previous;delete globalThis.__actualEndpointEnv;sqlite.close();}
});
