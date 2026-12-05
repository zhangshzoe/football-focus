import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile,mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import ts from 'typescript';
import {BasketballActualStore,basketballActualVersion} from '../app/basketball/actual-store.js';
import {validateBasketballActualPurchase} from '../app/basketball/actual-purchases.js';
import {BASKETBALL_RESULTS_URL,BASKETBALL_RESULT_VERIFICATION} from '../app/basketball/results.js';

const fixture=()=>validateBasketballActualPurchase({id:'12345678-1234-4234-8234-123456789012',sport:'basketball',entryMode:'screenshot',purchasedAt:'2026-12-05T12:00:00Z',note:'',source:{sourceId:'screenshot',batch:'截图录入',capturedAt:'2026-12-05T12:00:00Z',date:'2026-12-05',planTitle:'自选篮球票'},passName:'单关',multiplier:10,stake:20,legs:[{matchNum:'周六301',salesDate:'2026-12-05',home:'主队',away:'客队',marketKey:'mnl',line:null,options:[{code:'h',label:'主胜',odd:1.8}]}]});
const history={records:[],results:[{sport:'basketball',matchId:'1',matchNum:'周六301',salesDate:'2026-12-05',matchDate:'2026-12-05',home:'主队',away:'客队',homeScore:110,awayScore:90,status:'verified',outcome:'final',officialStatus:'2',officialFinalScore:'90:110',sourceUrl:BASKETBALL_RESULTS_URL,verification:BASKETBALL_RESULT_VERIFICATION,fetchedAt:'2026-12-06T02:00:00Z'}]};
async function database(){
  const sqlite=new DatabaseSync(':memory:');sqlite.exec(await readFile(new URL('../drizzle/0008_majestic_prism.sql',import.meta.url),'utf8'));
  const db={beforeUpdate:null,prepare(sql){return {bind(...values){return {async all(){return {results:sqlite.prepare(sql).all(...values)};},async run(){if(sql.startsWith('UPDATE actual_purchases SET purchased_at')&&db.beforeUpdate){const hook=db.beforeUpdate;db.beforeUpdate=null;hook();}return sqlite.prepare(sql).run(...values);}};}};}};
  return {sqlite,db,store:new BasketballActualStore(db)};
}
async function apiFor(db,archive=history){
  globalThis.__basketballUpdateDb={DB:db};globalThis.__basketballUpdateHistory=archive;
  let code=ts.transpileModule(await readFile(new URL('../app/api/basketball/actual-purchases/route.ts',import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText;
  code=code.replace("import { env } from 'cloudflare:workers';",'const env=globalThis.__basketballUpdateDb;').replace(/import history from [^;]+;/,'const history=globalThis.__basketballUpdateHistory;').replace("'../../../basketball/actual-store.js'",JSON.stringify(new URL('../app/basketball/actual-store.js',import.meta.url).href)).replace("'../../../basketball/actual-purchases.js'",JSON.stringify(new URL('../app/basketball/actual-purchases.js',import.meta.url).href));
  return import('data:text/javascript;base64,'+Buffer.from(code+`\n// ${Math.random()}`).toString('base64'));
}
const request=(user,method='GET',body,extra={})=>new Request('https://test.local/api/basketball/actual-purchases'+(method==='DELETE'?`?id=${fixture().id}`:''),{method,headers:{...(user?{'oai-authenticated-user-id':user}:{}),origin:'https://test.local',...extra},...(body?{body:JSON.stringify(body)}:{})});

test('PATCH corrects one private ticket, exposes versions and settles corrected details on read',async()=>{
  const {sqlite,db}=await database(),previous=process.env.NODE_ENV;process.env.NODE_ENV='production';
  try{
    const api=await apiFor(db),record=fixture();
    const created=await (await api.POST(request('alice','POST',{record}))).json();assert.match(created.record.version,/^[0-9a-f]{64}$/);assert.equal(created.record.settlement.actualReturn,36);
    const saved=(await (await api.GET(request('alice'))).json()).records[0];assert.equal(saved.version,created.record.version);
    const changed=structuredClone(saved);changed.note='票面纠错';changed.purchasedAt='2026-12-05T13:00:00Z';changed.multiplier=20;changed.stake=40;changed.legs[0].options[0].odd=2.5;
    assert.equal((await api.PATCH(request('','PATCH',{record:changed,version:saved.version}))).status,401);
    assert.equal((await api.PATCH(request('alice','PATCH',{record:changed,version:saved.version},{origin:'https://evil.local'}))).status,403);
    assert.equal((await api.PATCH(request('alice','PATCH',{record:changed,version:saved.version},{'sec-fetch-site':'cross-site'}))).status,403);
    assert.equal((await api.PATCH(request('bob','PATCH',{record:changed,version:saved.version}))).status,404);
    assert.equal((await api.PATCH(request('alice','PATCH',{record:changed}))).status,400);
    const response=await api.PATCH(request('alice','PATCH',{record:changed,version:saved.version}));assert.equal(response.status,200);const updated=(await response.json()).record;
    assert.notEqual(updated.version,saved.version);assert.equal(updated.settlement.actualReturn,100);assert.equal(updated.settlement.profit,60);
    const read=(await (await api.GET(request('alice'))).json()).records;assert.equal(read.length,1);assert.equal(read[0].note,changed.note);assert.equal(read[0].legs[0].options[0].odd,2.5);assert.equal(read[0].settlement.actualReturn,100);assert.equal(read[0].version,updated.version);
    assert.equal((await api.PATCH(request('alice','PATCH',{record:changed,version:saved.version}))).status,409);
    assert.equal((await api.POST(request('alice','POST',{record}))).status,409);assert.equal((await api.POST(request('alice','POST',{record:changed}))).status,200);
    const invalid=structuredClone(changed);invalid.stake=99;assert.equal((await api.PATCH(request('alice','PATCH',{record:invalid,version:updated.version}))).status,400);
    assert.equal((await api.DELETE(request('alice','DELETE'))).status,200);assert.equal((await api.PATCH(request('alice','PATCH',{record:changed,version:updated.version}))).status,404);assert.equal((await api.POST(request('alice','POST',{record:changed}))).status,409);assert.deepEqual((await (await api.GET(request('alice'))).json()).records,[]);
  }finally{sqlite.close();if(previous===undefined)delete process.env.NODE_ENV;else process.env.NODE_ENV=previous;delete globalThis.__basketballUpdateDb;delete globalThis.__basketballUpdateHistory;}
});

test('updates lock original identity and provenance and never create or overwrite a concurrent edit/delete',async()=>{
  const {sqlite,db,store}=await database(),record=fixture();
  try{
    await store.mutate('alice',record,record.id);const version=basketballActualVersion(JSON.stringify(record));
    for(const change of [r=>r.entryMode='manual',r=>r.source.sourceId='other',r=>r.source.date='2026-12-04',r=>r.source.capturedAt='2026-12-05T13:00:00Z',r=>r.source.planId='new']){const altered=structuredClone(record);change(altered);await assert.rejects(store.update('alice',altered,version),e=>e.status===400);}
    const absent={...record,id:'22345678-1234-4234-8234-123456789012'};await assert.rejects(store.update('alice',absent,version),e=>e.status===404);assert.equal((await store.rows('alice')).length,1);
    const changed={...record,note:'my edit'},racer={...record,note:'another edit'};
    db.beforeUpdate=()=>sqlite.prepare('UPDATE actual_purchases SET payload_json=? WHERE user_id=? AND id=?').run(JSON.stringify(racer),'basketball-actual-purchases:alice',record.id);
    await assert.rejects(store.update('alice',changed,version),e=>e.status===409);assert.equal(JSON.parse((await store.rows('alice'))[0].payload_json).note,'another edit');
    const next=basketballActualVersion(JSON.stringify(racer));db.beforeUpdate=()=>sqlite.prepare('UPDATE actual_purchases SET deleted_at=? WHERE user_id=? AND id=?').run('deleted','basketball-actual-purchases:alice',record.id);
    await assert.rejects(store.update('alice',changed,next),e=>e.status===404);assert.equal((await store.rows('alice'))[0].deleted_at,'deleted');
  }finally{sqlite.close();}
});

test('recommendation updates retain original source and selections while correcting ticket SP and line',async()=>{
  const {sqlite,db}=await database(),previous=process.env.NODE_ENV;process.env.NODE_ENV='production';
  try{
    const record=fixture();record.entryMode='recommendation';record.source={...record.source,sourceId:'batch-1',planId:'plan-1',batch:'1700',planTitle:'推荐'};record.legs[0].matchId='1';record.legs[0].kickoffAt='2026-12-05T20:00:00Z';record.legs[0].marketKey='hdc';record.legs[0].line=-3.5;
    const archive={records:[{recordId:'batch-1',date:record.source.date,capturedAt:record.source.capturedAt,slot:'1700',plans:[{id:'plan-1',title:'推荐',legs:structuredClone(record.legs)}]}],results:[]},api=await apiFor(db,archive);
    const saved=(await (await api.POST(request('alice','POST',{record}))).json()).record;
    const changed=structuredClone(saved);changed.legs[0].options[0].odd=2.2;changed.legs[0].line=-7.5;changed.note='实购SP';
    for(const change of [r=>r.legs[0].options[0].code='a',r=>r.legs[0].home='另一队',r=>r.source.sourceId='unknown',r=>r.source.date='2026-12-04']){const bad=structuredClone(changed);change(bad);assert.equal((await api.PATCH(request('alice','PATCH',{record:bad,version:saved.version}))).status,400);}
    assert.equal((await api.PATCH(request('alice','PATCH',{record:changed,version:saved.version}))).status,200);const read=(await (await api.GET(request('alice'))).json()).records[0];assert.equal(read.legs[0].options[0].odd,2.2);assert.equal(read.legs[0].line,-7.5);assert.deepEqual(read.source,saved.source);
  }finally{sqlite.close();if(previous===undefined)delete process.env.NODE_ENV;else process.env.NODE_ENV=previous;delete globalThis.__basketballUpdateDb;delete globalThis.__basketballUpdateHistory;}
});

test('local file updates serialize competing edits without adding or reviving tickets',async()=>{
  const directory=await mkdtemp(join(tmpdir(),'basketball-update-')),previous=process.cwd();process.chdir(directory);
  try{
    const store=new BasketballActualStore(undefined,{local:true}),record=fixture(),version=basketballActualVersion(JSON.stringify(record));await store.mutate('alice',record,record.id);
    const results=await Promise.allSettled([store.update('alice',{...record,note:'first'},version),store.update('alice',{...record,note:'second'},version)]);assert.equal(results[0].status,'fulfilled');assert.equal(results[1].reason.status,409);
    const rows=await store.rows('alice');assert.equal(rows.length,1);assert.equal(JSON.parse(rows[0].payload_json).note,'first');assert.equal((await store.rows('bob')).length,0);
    await store.mutate('alice',null,record.id);await assert.rejects(store.update('alice',record,basketballActualVersion(rows[0].payload_json)),e=>e.status===404);await assert.rejects(store.mutate('alice',record,record.id));
  }finally{process.chdir(previous);await rm(directory,{recursive:true,force:true});}
});
