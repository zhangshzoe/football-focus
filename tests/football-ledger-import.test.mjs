import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import ts from 'typescript';
import {JSDOM} from 'jsdom';

const data=source=>'data:text/javascript;base64,'+Buffer.from(source).toString('base64');
test('ledger accepts a photo before account load and while signed out, opens from every entry state, and requires login to save',async()=>{
 const dom=new JSDOM('<div id="root"></div><p id="outside">页面</p><input id="outside-note">',{url:'https://football.test/actual-purchases'}),previous=new Map();
 for(const [key,value] of Object.entries({window:dom.window,document:dom.window.document,navigator:dom.window.navigator,HTMLElement:dom.window.HTMLElement,Element:dom.window.Element,Node:dom.window.Node,File:dom.window.File,Event:dom.window.Event,IS_REACT_ACT_ENVIRONMENT:true})){
  previous.set(key,Object.getOwnPropertyDescriptor(globalThis,key));Object.defineProperty(globalThis,key,{configurable:true,writable:true,value});
 }
 const originalFetch=globalThis.fetch,originalURL={create:URL.createObjectURL,revoke:URL.revokeObjectURL};URL.createObjectURL=()=> 'blob:ledger-ticket';URL.revokeObjectURL=()=>{};
 const ocrCalls=[],requests=[],key='__footballLedgerImportMock';globalThis[key]=(file,options)=>new Promise((resolve,reject)=>ocrCalls.push({file,options,resolve,reject}));
 let accountResponse,deny=false;const accountWait=new Promise(resolve=>accountResponse=resolve);
 const date='2026-11-08',match={officialMatchId:'101',matchId:'周日001',salesDate:date,matchDate:date,kickoffAt:date+'T12:00:00Z',home:'主队1',away:'客队'};
 const plan={id:'had-safe-1',title:'胜平负单关',items:[{...match,market:'had',marketName:'胜平负',picks:[{pick:'胜',odd:1.85}]}]};
 const saved={id:'c783315b-dce4-4600-864b-90d8d625899a',purchasedAt:date+'T10:00:00Z',note:'',source:{date,sourceId:'old-batch',batch:'17:00',planTitle:'胜平负单关'},originalPlan:plan,plan,multiplier:1,stake:2,settlement:{...plan,status:'pending',actualReturn:null,profit:null}};
 globalThis.fetch=async(url,options={})=>{
  requests.push({url,...options});
  if(url==='/api/actual-purchases'){if(options.method==='POST')throw Error('test must not write a real or mocked record');if(deny)return {ok:false,status:401,json:async()=>({error:'请先登录'})};return accountWait;}
  if(url==='/api/prediction-snapshots?view=recommendations')return {ok:true,json:async()=>({purchasePlanSnapshots:[],resultCache:{}})};
  if(url.startsWith('/api/prediction-snapshots?view=purchase-matches'))return {ok:true,json:async()=>({matches:[match]})};
  if(url==='/api/purchase-trials')return {ok:true,json:async()=>({trials:[]})};
  if(url==='/api/actual-purchases/settle')return {ok:true,json:async()=>({checked:0,updated:0,nextCursor:null})};
  if(url.startsWith('/api/sporttery/results?'))return {ok:true,json:async()=>({results:[]})};
  throw Error('Unexpected request '+url);
 };
 const image=name=>new dom.window.File(['ticket'],name,{type:'image/jpeg'}),runtimeErrors=[];
 dom.window.addEventListener('error',event=>runtimeErrors.push(event.error));
 const clipboard=file=>({types:file?['Files']:['text/plain'],files:file?[file]:[],items:file?[{kind:'file',type:file.type,getAsFile:()=>file}]:[{kind:'string',type:'text/plain',getAsFile:()=>null}]});
 const fire=(kind,name,value,target)=>{const e=new Event(kind,{bubbles:true,cancelable:true});Object.defineProperty(e,name,{value});target.dispatchEvent(e);return e;};
 const text='2026-11-08 18:30\n竞彩足球胜平负\n过关方式 单关 3倍 合计6元\n第1场周日001 胜平负\n主队:主队1 Vs 客队:客队\n胜@1.85元\n单倍注数:单关*1注;共1注';
 const {act,createElement}=await import('react');let reactRoot;
 try{
  const cache=new Map(),storage=data('export async function readBrowserData(){return []}'),ocr=data('export function recognizeTicket(file,options){return globalThis.'+key+'(file,options)}'),cropper=data('export default function TicketImageCropper(){return null}');
  async function load(url){
   if(cache.has(url.href))return cache.get(url.href);
   let source=await readFile(url,'utf8'),replacements=[];
   for(const match of source.matchAll(/from "([^"]+)"/g)){
    const name=match[1];let target;
    if(name==='../browser-storage')target=storage;
    else if(name==='../ticket-ocr.js')target=ocr;
    else if(name==='./TicketImageCropper')target=cropper;
    else if(name.startsWith('.')){const child=new URL(name,url);target=/\.(js|json)$/.test(child.pathname)?child.href:await load(new URL(child.href+'.tsx'));}
    else target=import.meta.resolve(name);
    replacements.push([match[0],'from '+JSON.stringify(target)]);
   }
   for(const [from,to] of replacements)source=source.replaceAll(from,to);
   source=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX}}).outputText.replace(/from "react\/jsx-runtime"/g,'from '+JSON.stringify(import.meta.resolve('react/jsx-runtime')));
   const compiled=data(source);cache.set(url.href,compiled);return compiled;
  }
  const Component=(await import(await load(new URL('../app/components/ActualPurchases.tsx',import.meta.url)))).default,{createRoot}=await import('react-dom/client');
  reactRoot=createRoot(document.getElementById('root'));await act(async()=>reactRoot.render(createElement(Component)));
  const button=label=>[...document.querySelectorAll('button')].find(b=>b.textContent===label);
  const input=()=>document.querySelector('input[aria-label="选择足球票图片"]');
  assert.ok(input(),'quick import is present on the initial recommendation view');assert.equal(input().disabled,false,'account loading cannot disable local image reading');
  await act(async()=>{Object.defineProperty(input(),'files',{configurable:true,value:[image('loading.jpg')]});input().dispatchEvent(new Event('change',{bubbles:true}));});
  assert.equal(ocrCalls.length,1);assert.equal(document.getElementById('actual-entry-body').hidden,false,'photo opens screenshot draft immediately');
  await act(async()=>ocrCalls[0].resolve({text,confidence:90}));
  assert.equal(document.querySelector('input[aria-label="实际票面金额"]').value,'6');
  assert.equal(button('确认并保存实购').disabled,true);
  await act(async()=>accountResponse({ok:true,json:async()=>({records:[saved],nextCursor:null})}));
  assert.equal(document.getElementById('actual-entry-body').hidden,false,'late account response with saved records must not collapse the active photo draft');
  assert.equal(document.querySelector('input[aria-label="实际票面金额"]').value,'6');
  await act(async()=>button('收起录入').click());assert.equal(document.getElementById('actual-entry-body').hidden,true);
  const dropped=image('anywhere.jpg');await act(async()=>fire('drop','dataTransfer',{types:['Files'],files:[dropped],items:[{kind:'file',type:'image/jpeg',getAsFile:()=>dropped}]},document.getElementById('outside')));
  assert.equal(ocrCalls.length,2,'dropping on the page opens a collapsed draft');assert.equal(document.getElementById('actual-entry-body').hidden,false);
  await act(async()=>ocrCalls[1].resolve({text,confidence:90}));
  deny=true;await act(async()=>button('刷新记录与赛果').click());
  assert.equal(document.querySelectorAll('.actual-record').length,0,'private ledger is cleared after authentication denial');assert.equal(input().disabled,false,'local import remains available without an account');
  let pasteEvent;await act(async()=>{pasteEvent=fire('paste','clipboardData',clipboard(image('anonymous.jpg')),document.getElementById('outside'));});
  assert.equal(pasteEvent.defaultPrevented,true);assert.equal(ocrCalls.length,3,'anonymous paste still starts local recognition exactly once');
  await act(async()=>ocrCalls[2].resolve({text,confidence:90}));
  assert.equal(document.querySelector('input[aria-label="实际票面金额"]').value,'6');
  await act(async()=>document.querySelector('input[aria-label="确认票面信息"]').click());assert.equal(button('确认并保存实购').disabled,true,'review cannot bypass login to save');
  let ordinary;await act(async()=>{ordinary=fire('paste','clipboardData',clipboard(null),document.getElementById('outside'));});assert.equal(ordinary.defaultPrevented,false);
  let editable;await act(async()=>{editable=fire('paste','clipboardData',clipboard(image('ignored.jpg')),document.getElementById('outside-note'));});assert.equal(editable.defaultPrevented,false);assert.equal(ocrCalls.length,3);
  Object.defineProperty(navigator,'clipboard',{configurable:true,value:{read:async()=>{throw Error('permission denied');}}});
  await act(async()=>button('粘贴图片').click());assert.match(document.querySelector('[aria-label="导入足球票图片"]').textContent,/Ctrl\+V/);assert.equal(ocrCalls.length,3,'denied clipboard permission gives a keyboard alternative');
  Object.defineProperty(navigator,'clipboard',{configurable:true,value:{read:async()=>[{types:['image/png'],getType:async()=>image('button.png')}] }});
  await act(async()=>button('粘贴图片').click());assert.equal(ocrCalls.length,4,'button clipboard read starts recognition once');
  await act(async()=>ocrCalls[3].resolve({text,confidence:90}));
  assert.equal(requests.filter(r=>r.method==='POST'&&r.url==='/api/actual-purchases').length,0,'import only produces a draft');
  assert.deepEqual(runtimeErrors,[],'input events do not throw runtime errors');
 }finally{
  if(reactRoot)await act(async()=>reactRoot.unmount());globalThis.fetch=originalFetch;URL.createObjectURL=originalURL.create;URL.revokeObjectURL=originalURL.revoke;delete globalThis[key];
  for(const [name,descriptor] of previous){if(descriptor)Object.defineProperty(globalThis,name,descriptor);else delete globalThis[name];}dom.window.close();
 }
});

