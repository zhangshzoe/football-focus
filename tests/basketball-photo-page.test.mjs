import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import ts from 'typescript';
import {JSDOM} from 'jsdom';

const moduleURL=s=>'data:text/javascript;base64,'+Buffer.from(s).toString('base64');
test('global basketball drop and paste open a draft from a collapsed manual form while signed out',async()=>{
 const dom=new JSDOM('<div id="root"></div><p id="outside"></p><input id="note">',{url:'https://example.test/basketball/actual-purchases'}),previous=new Map();
 for(const [key,value] of Object.entries({window:dom.window,document:dom.window.document,navigator:dom.window.navigator,Element:dom.window.Element,HTMLElement:dom.window.HTMLElement,Node:dom.window.Node,File:dom.window.File,IS_REACT_ACT_ENVIRONMENT:true})){
  previous.set(key,Object.getOwnPropertyDescriptor(globalThis,key));Object.defineProperty(globalThis,key,{configurable:true,writable:true,value});
 }
 const oldFetch=globalThis.fetch,oldUrls=[URL.createObjectURL,URL.revokeObjectURL],calls=[],requests=[];
 globalThis.fetch=async(url,opts={})=>{requests.push([url,opts.method||'GET']);return {ok:false,status:401,json:async()=>({})};};
 URL.createObjectURL=()=> 'blob:basket';URL.revokeObjectURL=()=>{};
 globalThis.__basketballPageOcr=(file,opts)=>new Promise(resolve=>calls.push({file,opts,resolve}));
 const {act,createElement,StrictMode}=await import('react');let root;
 try{
  const ocr=moduleURL('export function recognizeTicket(...args){return globalThis.__basketballPageOcr(...args)}'),cropper=moduleURL('export default function Crop(){return null}'),cache=new Map();
  async function load(url){
   if(cache.has(url.href))return cache.get(url.href);
   let source=ts.transpileModule(await readFile(url,'utf8'),{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX}}).outputText;
   for(const [full,,spec] of [...source.matchAll(/from (['"])([^'"]+)\1/g)]){
    let target=spec.endsWith('/ticket-ocr.js')?ocr:spec.endsWith('/TicketImageCropper')?cropper:!spec.startsWith('.')?import.meta.resolve(spec):spec.endsWith('.js')?new URL(spec,url).href:await load(new URL(spec+'.tsx',url));
    source=source.replace(full,'from '+JSON.stringify(target));
   }
   const result=moduleURL(source);cache.set(url.href,result);return result;
  }
  const Ledger=(await import(await load(new URL('../app/basketball/BasketballLedger.tsx',import.meta.url)))).default;
  root=(await import('react-dom/client')).createRoot(document.getElementById('root'));await act(async()=>root.render(createElement(StrictMode,null,createElement(Ledger))));
  const button=s=>[...document.querySelectorAll('button')].find(b=>b.textContent===s),label=s=>document.querySelector('[aria-label="'+s+'"]');
  const click=async s=>act(async()=>button(s).click());
  async function send(kind,name,id='outside'){
   const file=new File(['example'],name,{type:'image/png'}),data={types:['Files'],files:[file],items:[{kind:'file',type:file.type,getAsFile:()=>file}]};
   const e=new dom.window.Event(kind,{cancelable:true,bubbles:true});Object.defineProperty(e,kind==='drop'?'dataTransfer':'clipboardData',{value:data});await act(async()=>document.getElementById(id).dispatchEvent(e));return e.defaultPrevented;
  }
  const sample='竞彩篮球胜负\n过关方式 单关 3倍 合计6元\n第1场周五301 胜负\n客队:客甲 Vs 主队:主乙\n负@1.780元\n单倍注数:单关*1注;共1注';
  assert.equal(document.querySelectorAll('input[type=file]').length,1);await click('手动录入');await click('收起登记');
  assert.ok(await send('drop','example-a.png'));assert.equal(calls.length,1);assert.equal(button('收起登记').getAttribute('aria-expanded'),'true');
  await act(async()=>calls[0].resolve({text:sample,confidence:90}));
  assert.ok(label('篮球实购记录草稿'));assert.equal(label('篮球票面金额').value,'6');assert.equal(label('第1场第1项成交SP').value,'1.78');
  assert.equal(label('篮球购买时间').value,'');assert.equal(button('确认并保存实购').disabled,true);
  assert.equal(await send('paste','ignored.png','note'),false);assert.equal(calls.length,1);
  await click('手动录入');await click('票面识别');assert.equal(calls.length,1,'returning to photo mode cannot reimport an old ticket');
  assert.ok(await send('paste','example-b.png'));assert.equal(calls.length,2);assert.equal(calls[1].file.name,'example-b.png');
  assert.equal(document.querySelectorAll('input[type=file]').length,1);assert.ok(document.querySelector('img[alt="刚导入的篮球票预览"]'));
  assert.ok(requests.every(([url,method])=>url==='/api/basketball/actual-purchases'&&method==='GET'));
 }finally{
  if(root)await act(async()=>root.unmount());globalThis.fetch=oldFetch;[URL.createObjectURL,URL.revokeObjectURL]=oldUrls;delete globalThis.__basketballPageOcr;
  for(const [key,old] of previous){if(old)Object.defineProperty(globalThis,key,old);else delete globalThis[key];}dom.window.close();
 }
});
