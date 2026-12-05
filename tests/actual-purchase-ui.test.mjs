import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import ts from 'typescript';
import {JSDOM} from 'jsdom';

const dataModule=source=>`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`;
async function loadComponent(){
  const url=new URL('../app/components/ActualPurchases.tsx',import.meta.url);
  const storage=dataModule('export async function readBrowserData(){return [];}');
  const manualUrl=new URL('../app/components/ManualPurchaseEntry.tsx',import.meta.url),cropper=dataModule('export default function TicketImageCropper(){return null;}');
  let manualCode=(await readFile(manualUrl,'utf8')).replace(/from "([^"]+)"/g,(_match,name)=>`from ${JSON.stringify(name==='./TicketImageCropper'?cropper:name.startsWith('.')?new URL(name,manualUrl).href:import.meta.resolve(name))}`);
  manualCode=ts.transpileModule(manualCode,{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX}}).outputText.replace(/from "react\/jsx-runtime"/g,`from ${JSON.stringify(import.meta.resolve('react/jsx-runtime'))}`);
  const manual=dataModule(manualCode);
  const photoUrl=new URL('../app/components/FootballPhotoInput.tsx',import.meta.url);
  let photoCode=(await readFile(photoUrl,'utf8')).replace(/from "([^"]+)"/g,(_match,name)=>`from ${JSON.stringify(name.startsWith('.')?new URL(name,photoUrl).href:import.meta.resolve(name))}`);
  photoCode=ts.transpileModule(photoCode,{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX}}).outputText.replace(/from "react\/jsx-runtime"/g,`from ${JSON.stringify(import.meta.resolve('react/jsx-runtime'))}`);
  const photo=dataModule(photoCode);
  let source=(await readFile(url,'utf8')).replace(/from "([^"]+)"/g,(_match,name)=>`from ${JSON.stringify(name==='../browser-storage'?storage:name==='./ManualPurchaseEntry'?manual:name==='./FootballPhotoInput'?photo:name.startsWith('.')?new URL(name,url).href:import.meta.resolve(name))}`);
  source=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX}}).outputText;
  source=source.replace(/from "react\/jsx-runtime"/g,`from ${JSON.stringify(import.meta.resolve('react/jsx-runtime'))}`);
  return (await import(dataModule(source))).default;
}

test('user selects exact batch, saves locked odds and amount once, sees settled results, and never auto buys',async()=>{
  const date='2026-11-01';
  const plan={id:'had-safe-2',title:'胜平负单选2串1',status:'pending',items:['101','102'].map((id,index)=>({officialMatchId:id,matchId:`周日00${index+1}`,salesDate:date,matchDate:date,kickoffAt:`${date}T10:00:00Z`,market:'had',marketName:'胜平负',home:`主队${index+1}`,away:'客队',picks:[{pick:'胜',odd:2}]}))};
  const set=(id,slot)=>({snapshotId:id,date,scheduledTime:slot,generatedAt:`${date}T09:00:00Z`,plans:[structuredClone(plan)]});
  const archive={purchasePlanSnapshots:[{planSet:set('batch-17','17:00')},{planSet:set('batch-21','21:00')}],resultCache:{a:{officialMatchId:'101',date,fullScore:'1:0'},b:{officialMatchId:'102',date,fullScore:'2:0'}}};
  const dom=new JSDOM('<!doctype html><div id="root"></div>',{url:'https://football.test/actual-purchases'}),previous=new Map();
  for(const [key,value] of Object.entries({window:dom.window,document:dom.window.document,navigator:dom.window.navigator,HTMLElement:dom.window.HTMLElement,Event:dom.window.Event,IS_REACT_ACT_ENVIRONMENT:true})){
    previous.set(key,Object.getOwnPropertyDescriptor(globalThis,key));Object.defineProperty(globalThis,key,{configurable:true,writable:true,value});
  }
  const originalFetch=globalThis.fetch,requests=[],saved=[];let failSave=true,unauthorized=false;
  globalThis.fetch=async (url,options={})=>{
    requests.push({url,...options});
    if(url==='/api/prediction-snapshots?view=recommendations')return {ok:true,json:async()=>structuredClone(archive)};
    if(url.startsWith('/api/prediction-snapshots?view=purchase-matches'))return {ok:true,json:async()=>({matches:plan.items})};
    if(url==='/api/purchase-trials')return {ok:true,json:async()=>({trials:[]})};
    if(url==='/api/actual-purchases/settle')return {ok:true,json:async()=>({checked:0,updated:0,nextCursor:null})};
    if(url==='/api/actual-purchases' && options.method==='POST'){
      if(failSave)return {ok:false,status:503,json:async()=>({error:'暂不可用'})};
      const body=JSON.parse(options.body);saved.push(body.record);return {ok:true,json:async()=>body};
    }
    if(url==='/api/actual-purchases')return unauthorized?{ok:false,status:401,json:async()=>({error:'请先登录'})}:{ok:true,json:async()=>({records:saved,nextCursor:null})};
    if(url.startsWith('/api/actual-purchases?id=') && options.method==='DELETE'){const index=saved.findIndex(record=>record.id===new URL(url,'https://football.test').searchParams.get('id'));if(index>=0)saved.splice(index,1);return {ok:true,json:async()=>({deleted:true})};}
    if(url.startsWith('/api/sporttery/results?'))return {ok:true,json:async()=>({results:Object.values(archive.resultCache)})};
    throw new Error(`unexpected request ${url}`);
  };
  let root;
  try{
    const {act,createElement}=await import('react'),{createRoot}=await import('react-dom/client');
    root=createRoot(document.getElementById('root'));const Component=await loadComponent();
    await act(async()=>root.render(createElement(Component)));
    const select=async(label,value)=>act(async()=>{const node=document.querySelector(`select[aria-label="${label}"]`);node.value=value;node.dispatchEvent(new Event('change',{bubbles:true}));});
    const input=async(label,value)=>act(async()=>{const node=document.querySelector(`input[aria-label="${label}"]`);Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype,'value').set.call(node,value);node.dispatchEvent(new Event('input',{bubbles:true}));});
    const button=label=>[...document.querySelectorAll('button')].find(node=>node.textContent===label);
    const click=async label=>act(async()=>{assert.ok(button(label),label);button(label).click();});
    const submit=async()=>act(async()=>document.querySelector('form').dispatchEvent(new Event('submit',{bubbles:true,cancelable:true})));
    assert.equal(requests.filter(r=>r.method==='POST').length,0);
    await select('推荐来源批次','batch-21');await select('购买组合','batch-21|had-safe-2');
    await input('主队2 胜 成交赔率','');await input('实际投注倍数','');
    const hintList=()=>document.querySelector('[aria-label="保存前待处理事项"]');
    assert.equal(button('保存实购记录').disabled,true);
    const oddsHint=[...hintList().querySelectorAll('a')].find(a=>/第 2 场.*周日002.*胜.*SP/.test(a.textContent));
    assert.ok(oddsHint);await act(async()=>oddsHint.click());
    assert.equal(document.activeElement.getAttribute('aria-label'),'主队2 胜 成交赔率');
    await input('主队2 胜 成交赔率','2');
    assert.doesNotMatch(hintList().textContent,/第 2 场/);assert.match(hintList().textContent,/投注倍数/);
    await input('实际投注倍数','100');await input('主队1 胜 成交赔率','2.5');
    assert.equal(hintList(),null);assert.equal(button('保存实购记录').disabled,false);
    assert.match(document.querySelector('.actual-stake').textContent,/¥200.00/);
    await submit();assert.match(document.querySelector('[role="alert"]').textContent,/暂不可用/);
    const first=JSON.parse(requests.find(r=>r.method==='POST').body).record;
    failSave=false;await submit();assert.equal(saved.length,1);
    assert.equal(saved[0].id,first.id,'failed save retry retains idempotency key');
    assert.equal(saved[0].source.sourceId,'batch-21');assert.equal(saved[0].source.batch,'21:00');
    assert.equal(saved[0].multiplier,100);assert.equal(saved[0].stake,200);
    assert.equal(saved[0].originalPlan.items[0].picks[0].odd,2);assert.equal(saved[0].plan.items[0].picks[0].odd,2.5);
    const record=document.querySelector('.actual-record');assert.match(record.textContent,/中奖/);assert.match(record.textContent,/¥1,000.00/);assert.match(record.textContent,/¥800.00/);
    assert.ok(record.querySelector('header .actual-win'));
    assert.equal(record.querySelector('.actual-pass').textContent,'2串1');
    assert.equal(record.querySelectorAll('.actual-match-row').length,2);
    assert.equal(document.getElementById('actual-entry-body').hidden,true,'saved ticket returns focus to ledger');
    await click('＋ 新增购买');assert.equal(document.getElementById('actual-entry-body').hidden,false);
    await click('收起录入');assert.equal(document.getElementById('actual-entry-body').hidden,true);
    await input('查找购买记录','不存在的球队');assert.equal(document.querySelectorAll('.actual-record').length,0);
    await input('查找购买记录','主队1 2串1');assert.equal(document.querySelectorAll('.actual-record').length,1);
    await select('结算状态','lost');assert.equal(document.querySelectorAll('.actual-record').length,0);
    await select('结算状态','won');assert.equal(document.querySelectorAll('.actual-record').length,1);
    await input('查找购买记录','');await select('结算状态','all');
    const original=structuredClone(saved[0]),writesBeforeCopy=requests.filter(r=>r.method==='POST').length;
    await click('复制并编辑');
    assert.equal(document.getElementById('actual-entry-body').hidden,false,'copy opens the collapsed editor');
    assert.equal(requests.filter(r=>r.method==='POST').length,writesBeforeCopy,'copy only opens a draft');
    assert.equal(document.querySelector('input[aria-label="第1场 胜 SP"]').value,'2.5','copy purchased odds, not original recommendation odds');
    assert.equal(document.querySelector('input[aria-label="自选投注倍数"]').value,'100');
    assert.equal(document.querySelector('input[aria-label="实际票面金额"]').value,'200');
    assert.equal(document.querySelector('input[aria-label="确认票面信息"]').checked,false);
    assert.match(document.querySelector('.actual-copy-banner').textContent,/21:00/);
    await act(async()=>{const leg=document.querySelector('[aria-label="自选第1场"]');[...leg.querySelectorAll('.manual-picks button')].find(b=>b.textContent==='胜').click();});
    await act(async()=>{const leg=document.querySelector('[aria-label="自选第1场"]');[...leg.querySelectorAll('.manual-picks button')].find(b=>b.textContent==='平').click();});
    await input('第1场 平 SP','3.4');await input('自选投注倍数','50');assert.equal(document.querySelector('input[aria-label="实际票面金额"]').value,'100');await input('实际票面金额','120');assert.equal(document.querySelector('input[aria-label="自选投注倍数"]').value,'60');await input('实际票面金额','100');
    await submit();assert.equal(saved.length,1,'review is required after copying');
    await act(async()=>document.querySelector('input[aria-label="确认票面信息"]').click());
    failSave=true;await submit();const failedCopy=JSON.parse(requests.filter(r=>r.url==='/api/actual-purchases'&&r.method==='POST').at(-1).body).record;
    failSave=false;await submit();assert.equal(saved.length,2);assert.equal(saved[1].id,failedCopy.id,'copy save retry is idempotent');
    assert.notEqual(saved[1].id,original.id);assert.equal(saved[1].copiedFrom.recordId,original.id);assert.equal(saved[1].copiedFrom.source.sourceId,'batch-21');
    assert.equal(saved[1].stake,100);assert.equal(saved[1].plan.items[0].picks[0].pick,'平');assert.equal(saved[1].originalPlan.items[0].picks[0].odd,3.4);
    assert.equal(saved[1].settlement,undefined);assert.deepEqual(saved[0],original,'editing/saving copy leaves original untouched');
    assert.equal(document.querySelectorAll('.actual-record').length,2);assert.match(document.body.textContent,/原始来源：.*21:00/);
    await click('删除误录');await click('确认删除误录');assert.equal(saved.length,1);assert.equal(saved[0].id,original.id);
    const beforeCancel=requests.filter(r=>r.method==='POST').length;await click('复制并编辑');await click('取消复制');assert.equal(requests.filter(r=>r.method==='POST').length,beforeCancel);
    const reads=requests.length;await act(async()=>{window.dispatchEvent(new Event('focus'));document.dispatchEvent(new Event('visibilitychange'));});assert.equal(requests.length,reads);
    await click('刷新记录与赛果');assert.equal(saved.length,1);assert.equal(document.querySelectorAll('.actual-record').length,1);
    await click('删除误录');assert.equal(saved.length,1);await click('取消');assert.equal(saved.length,1);
    await click('删除误录');await click('确认删除误录');assert.equal(document.querySelectorAll('.actual-record').length,0);
    saved.push(first);await click('刷新记录与赛果');assert.equal(document.querySelectorAll('.actual-record').length,1);
    await click('复制并编辑');unauthorized=true;await click('刷新记录与赛果');assert.equal(document.querySelectorAll('.actual-record').length,0,'logout/read denial clears prior private records');assert.equal(document.querySelector('.actual-copy-banner'),null,'private copied draft cleared after account denial');
    assert.ok(document.querySelector('fieldset').disabled);
  }finally{if(root){const {act}=await import('react');await act(async()=>root.unmount());}globalThis.fetch=originalFetch;for(const [key,value] of previous){if(value)Object.defineProperty(globalThis,key,value);else delete globalThis[key];}dom.window.close();}
});
