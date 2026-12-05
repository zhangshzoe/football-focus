import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {DatabaseSync} from 'node:sqlite';
import ts from 'typescript';
import {validateBasketballActualPurchase,settleBasketballActualPurchase,checkBasketballRecommendation,actualPurchaseFingerprint} from '../app/basketball/actual-purchases.js';
import {BasketballActualStore} from '../app/basketball/actual-store.js';
import {BASKETBALL_RESULTS_URL,BASKETBALL_RESULT_VERIFICATION} from '../app/basketball/results.js';
const fixture=()=>({id:'12345678-1234-4234-8234-123456789012',sport:'basketball',entryMode:'screenshot',purchasedAt:'2026-12-05T12:00:00Z',note:'',source:{sourceId:'screenshot',batch:'截图录入',capturedAt:'2026-12-05T12:00:00Z',date:'2026-12-05',planTitle:'自选篮球票'},passName:'2串1',multiplier:50,stake:100,legs:[{matchNum:'周六301',salesDate:'2026-12-05',home:'主队一',away:'客队一',marketKey:'hdc',line:-3.5,options:[{code:'h',label:'主胜',odd:1.75}]},{matchNum:'周六302',salesDate:'2026-12-05',home:'主队二',away:'客队二',marketKey:'hilo',line:200.5,options:[{code:'l',label:'小分',odd:1.8}]}]});
const result=(n,extra={})=>({sport:'basketball',matchId:String(n),matchNum:`周六30${n}`,salesDate:'2026-12-05',matchDate:'2026-12-05',home:n===1?'主队一':'主队二',away:n===1?'客队一':'客队二',homeScore:110,awayScore:90,status:'verified',outcome:'final',officialStatus:'2',officialFinalScore:'90:110',sourceUrl:BASKETBALL_RESULTS_URL,verification:BASKETBALL_RESULT_VERIFICATION,fetchedAt:'2026-12-06T02:00:00Z',...extra});
test('basketball photographed lines and SP settle without a recommendation or current odds',()=>{
  const r=fixture(),settled=settleBasketballActualPurchase(r,{results:[result(1),result(2)]});assert.equal(settled.status,'won');assert.equal(settled.actualReturn,315);assert.equal(settled.profit,215);
  assert.equal(settleBasketballActualPurchase(r,{results:[]}).status,'pending');
  const loss=settleBasketballActualPurchase(r,{results:[result(1,{homeScore:93})]});assert.equal(loss.status,'lost');assert.equal(loss.actualReturn,0);
  const bad=result(1,{home:'不符球队'});assert.equal(settleBasketballActualPurchase(r,{results:[bad,result(2)]}).status,'conflict');
  for(const extra of [{sourceUrl:'https://evil.test/results'},{matchDate:'2026-11-01'},{verification:'unchecked'}])assert.equal(settleBasketballActualPurchase(r,{results:[result(1,extra),result(2)]}).status,'conflict');
  assert.equal(settleBasketballActualPurchase(r,{results:[result(1),result(1,{homeScore:111}),result(2)]}).status,'conflict');
});
test('single, multiple choices, refunds and four basketball markets use actual bet combinations',()=>{
  const r=fixture();r.legs=[r.legs[0]];r.passName='单关';r.legs[0].marketKey='wnm';r.legs[0].line=null;r.legs[0].options=[{code:'w4',label:'主16-20',odd:3.2},{code:'w5',label:'主21-25',odd:4}];r.stake=200;
  assert.equal(settleBasketballActualPurchase(r,{results:[result(1)]}).actualReturn,320);
  assert.equal(settleBasketballActualPurchase(r,{results:[result(1,{outcome:'void',officialStatus:'0'})]}).actualReturn,200);
  r.legs[0].marketKey='mnl';r.legs[0].options=[{code:'h',label:'主胜',odd:1.8}];r.stake=100;assert.equal(settleBasketballActualPurchase(r,{results:[result(1)]}).actualReturn,180);
  for(const change of [r=>r.stake=99,r=>r.legs[0].line=0,r=>r.legs[0].options[0].odd=Infinity,r=>r.multiplier=1.1,r=>r.legs[0].salesDate='2026-02-31']){const bad=structuredClone(r);change(bad);assert.throws(()=>validateBasketballActualPurchase(bad));}
});
test('recommendation reference locks selections and keeps original batch authoritative',()=>{
  const r=fixture();r.entryMode='recommendation';r.source.planId='plan-1';r.source.sourceId='record-1';r.legs.forEach((leg,i)=>{leg.matchId=String(i+1);leg.kickoffAt='2026-12-05T20:00:00Z';});
  const history={records:[{recordId:'record-1',date:r.source.date,capturedAt:r.source.capturedAt,slot:'1700',plans:[{id:'plan-1',title:'原始推荐',legs:structuredClone(r.legs)}]}]};r.legs[0].options[0].odd=1.9;r.legs[0].line=-7.5;checkBasketballRecommendation(r,history);assert.equal(r.legs[0].line,-7.5);assert.equal(r.source.batch,'1700');assert.equal(r.source.planTitle,'原始推荐');r.legs[0].options[0].code='a';assert.throws(()=>checkBasketballRecommendation(r,history));
});
test('fixture conflicts and known team IDs or schedule mismatches never fall through to an apparently matching score',()=>{
  const r=fixture(),match={id:'1',...r.legs[0],league:'NBA',kickoffAt:'2026-12-05T20:00:00Z',homeTeamId:'11',awayTeamId:'12'},history={records:[{snapshot:{matches:[match]}}],results:[result(1,{league:'NBA',homeTeamId:'11',awayTeamId:'12'}),result(2)]};
  assert.equal(settleBasketballActualPurchase(r,history).status,'won');
  for(const change of [m=>m.teamIdentity={status:'conflict'},m=>m.status='conflict',m=>m.homeTeamId='99',m=>m.league='另一联赛']){const bad=structuredClone(history);change(bad.records[0].snapshot.matches[0]);assert.equal(settleBasketballActualPurchase(r,bad).status,'conflict');}
  for(const extra of [{homeTeamId:'99'},{awayTeamId:'99'},{league:'另一联赛'},{kickoffAt:'2026-12-05T21:00:00Z'}])assert.equal(settleBasketballActualPurchase(r,{...history,results:[result(1,{league:'NBA',homeTeamId:'11',awayTeamId:'12',...extra}),result(2)]}).status,'conflict');
  const bought=structuredClone(r);bought.legs[0].homeTeamId='99';assert.equal(settleBasketballActualPurchase(bought,history).status,'conflict');bought.legs[0].homeTeamId='11';bought.legs[0].kickoffAt='2026-12-05T21:00:00Z';assert.equal(settleBasketballActualPurchase(bought,history).status,'conflict');
  assert.equal(settleBasketballActualPurchase(bought,{results:history.results}).status,'pending');bought.legs[0].kickoffAt='';bought.legs[0].league='另一联赛';assert.equal(settleBasketballActualPurchase(bought,{results:history.results}).status,'conflict');
});
test('idempotency fingerprint includes all normalized basketball identity, selection, odds, source and amount fields',()=>{
  const original=validateBasketballActualPurchase(fixture()),fp=actualPurchaseFingerprint(original);
  for(const change of [r=>r.id='22345678-1234-4234-8234-123456789012',r=>r.purchasedAt='2026-12-05T12:01:00Z',r=>r.note='备注',r=>r.source.sourceId='other',r=>r.source.batch='other',r=>r.source.date='2026-12-04',r=>r.legs[0].line=-9.5,r=>r.legs[0].options[0].odd=1.9,r=>r.legs[0].options[0].code='a',r=>r.legs[0].home='其他队',r=>r.legs[0].homeTeamId='99',r=>r.legs[0].league='NBA',r=>r.legs[0].kickoffAt='2026-12-05T23:00:00Z',r=>{r.multiplier=100;r.stake=200;}]){const value=structuredClone(original);change(value);assert.notEqual(actualPurchaseFingerprint(validateBasketballActualPurchase(value)),fp);}
  const reversed=Object.fromEntries(Object.entries(original).reverse());assert.equal(actualPurchaseFingerprint(reversed),fp);
});
test('D1 namespace separates basketball from football and other accounts, immutable save and soft delete',async()=>{
  const sqlite=new DatabaseSync(':memory:');sqlite.exec(await readFile(new URL('../drizzle/0008_majestic_prism.sql',import.meta.url),'utf8'));
  const db={prepare(sql){return {bind(...values){return {async all(){return {results:sqlite.prepare(sql).all(...values)};},async run(){return sqlite.prepare(sql).run(...values);}};}};}};
  const store=new BasketballActualStore(db),record=validateBasketballActualPurchase(fixture());
  try{
    sqlite.prepare('INSERT INTO actual_purchases(user_id,id,purchased_at,payload_json,created_at) VALUES(?,?,?,?,?)').run('alice',record.id,record.purchasedAt,'{"sport":"football"}',record.purchasedAt);
    await store.mutate('alice',record,record.id);await store.mutate('alice',record,record.id);assert.equal((await store.rows('alice')).length,1);assert.equal((await store.rows('bob')).length,0);
    await assert.rejects(store.mutate('alice',{...record,note:'changed'},record.id));await store.mutate('bob',null,record.id);assert.equal((await store.rows('alice'))[0].deleted_at,null);
    await store.mutate('alice',null,record.id);await assert.rejects(store.mutate('alice',record,record.id));assert.equal(JSON.parse(sqlite.prepare('SELECT payload_json FROM actual_purchases WHERE user_id=?').get('alice').payload_json).sport,'football');
    globalThis.__basketballActualTestDb={DB:db};const previous=process.env.NODE_ENV;process.env.NODE_ENV='production';
    try{let code=ts.transpileModule(await readFile(new URL('../app/api/basketball/actual-purchases/route.ts',import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText;
      code=code.replace("import { env } from 'cloudflare:workers';",'const env=globalThis.__basketballActualTestDb;').replace(/import history from [^;]+;/,'const history={records:[],results:[]};').replace("'../../../basketball/actual-store.js'",JSON.stringify(new URL('../app/basketball/actual-store.js',import.meta.url).href)).replace("'../../../basketball/actual-purchases.js'",JSON.stringify(new URL('../app/basketball/actual-purchases.js',import.meta.url).href));
      const api=await import('data:text/javascript;base64,'+Buffer.from(code).toString('base64')),request=(user,method='GET',body,origin='https://test.local')=>new Request('https://test.local/api/basketball/actual-purchases',{method,headers:{...(user?{'oai-authenticated-user-id':user}:{}),origin},...(body?{body:JSON.stringify(body)}:{})});
      assert.equal((await api.GET(request(''))).status,401);assert.equal((await api.POST(request('bob','POST',{record},'https://evil.local'))).status,403);assert.equal((await api.POST(request('bob','POST',{record}))).status,200);assert.equal((await (await api.GET(request('bob'))).json()).records[0].settlement.status,'pending');assert.equal((await api.POST(request('bob','POST',{record:{...record,note:'x'.repeat(100001)}}))).status,400);
    }finally{if(previous===undefined)delete process.env.NODE_ENV;else process.env.NODE_ENV=previous;delete globalThis.__basketballActualTestDb;}
  }finally{sqlite.close();}
});
