import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import ts from 'typescript';
import {JSDOM} from 'jsdom';

const dataModule=source=>`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`;
test('basketball image selection, drop and paste start once and discard stale OCR',async()=>{
 const dom=new JSDOM('<!doctype html><div id="root"></div><p id="outside">页面</p><input id="note"><textarea id="text"></textarea><div id="editable" contenteditable="true">备注</div>',{url:'https://football.test/basketball/actual-purchases'});
 const previous=new Map(),globals={window:dom.window,document:dom.window.document,navigator:dom.window.navigator,HTMLElement:dom.window.HTMLElement,Element:dom.window.Element,Node:dom.window.Node,IS_REACT_ACT_ENVIRONMENT:true};
 for(const [key,value] of Object.entries(globals)){previous.set(key,Object.getOwnPropertyDescriptor(globalThis,key));Object.defineProperty(globalThis,key,{configurable:true,writable:true,value});}
 const originalURL={create:URL.createObjectURL,revoke:URL.revokeObjectURL};let serial=0;const revoked=[];URL.createObjectURL=()=>`blob:test-${++serial}`;URL.revokeObjectURL=url=>revoked.push(url);
 const calls=[],results=[],busy=[],key='__basketballTicketInputMock';globalThis[key]=(file,options)=>new Promise((resolve,reject)=>calls.push({file,options,resolve,reject}));
 const {act,createElement}=await import('react');let root;
 try{
  const mockOCR=dataModule(`export function recognizeTicket(file,options){return globalThis.${key}(file,options)}`),cropper=dataModule('export default function Cropper(){return null}');
  let source=await readFile(new URL('../app/basketball/BasketballTicketScan.tsx',import.meta.url),'utf8');
  source=source.replace(/from "([^"]+)"/g,(_match,specifier)=>`from ${JSON.stringify(specifier==='../ticket-ocr.js'?mockOCR:specifier==='../components/TicketImageCropper'?cropper:specifier==='./ticket-parser.js'?new URL('../app/basketball/ticket-parser.js',import.meta.url).href:import.meta.resolve(specifier))}`);
  const compiled=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX}}).outputText.replace(/from "react\/jsx-runtime"/g,`from ${JSON.stringify(import.meta.resolve('react/jsx-runtime'))}`);
  const Scan=(await import(dataModule(compiled))).default,{createRoot}=await import('react-dom/client');root=createRoot(document.getElementById('root'));
  const render=async props=>act(async()=>root.render(createElement(Scan,{onTicket:ticket=>results.push(ticket),onBusy:value=>busy.push(value),...props})));
  await render();const input=document.querySelector('input[type=file]'),zone=document.querySelector('[aria-label="拖入或粘贴篮球彩票图片"]');
  const image=name=>new dom.window.File(['ticket'],name,{type:'image/jpeg'});
  const event=(type,field,value,target)=>{const e=new dom.window.Event(type,{bubbles:true,cancelable:true});Object.defineProperty(e,field,{value});target.dispatchEvent(e);return e;};
  const clipboard=file=>({files:file?[file]:[],items:file?[{type:file.type,getAsFile:()=>file}]:[{type:'text/plain',getAsFile:()=>null}]});
  const text=code=>`竞彩篮球胜负\n过关方式1x1 50倍 合计100元\n周五${code} 胜负\n客队:客甲 Vs 主队:主乙\n胜@1.8元\n单倍注数:单关*1注;共1注`;
  await act(async()=>{Object.defineProperty(input,'files',{configurable:true,value:[image('selected.jpg')]});input.dispatchEvent(new dom.window.Event('change',{bubbles:true}));});
  assert.equal(calls.length,1,'file selection starts automatically');assert.equal(calls[0].file.name,'selected.jpg');
  await act(async()=>event('drop','dataTransfer',{files:[image('dropped.jpg')]},zone));assert.equal(calls.length,2,'drop starts exactly once');assert.equal(calls[0].options.signal.aborted,true);
  await act(async()=>calls[1].resolve({text:text('302'),confidence:80}));assert.equal(results.at(-1).legs[0].matchCode,'周五302');
  const count=results.length;await act(async()=>calls[0].resolve({text:text('301'),confidence:80}));assert.equal(results.length,count,'old OCR cannot replace a newer ticket');
  let pasted;await act(async()=>{pasted=event('paste','clipboardData',clipboard(image('pasted.jpg')),zone);});assert.equal(calls.length,3,'zone paste is not also handled by document');assert.equal(pasted.defaultPrevented,true);
  await act(async()=>calls[2].resolve({text:text('303'),confidence:80}));assert.equal(results.at(-1).legs[0].matchCode,'周五303');
  await act(async()=>event('paste','clipboardData',clipboard(image('page-paste.jpg')),document.getElementById('outside')));assert.equal(calls.length,4,'page paste outside fields starts automatically');
  await act(async()=>calls[3].resolve({text:text('304'),confidence:80}));
  for(const id of ['outside','note','text','editable']){let e;await act(async()=>{e=event('paste','clipboardData',clipboard(id==='outside'?null:image('ignored.jpg')),document.getElementById(id));});assert.equal(e.defaultPrevented,false,'ordinary text and editable-field paste remain available');}
  assert.equal(calls.length,4,'text paste and input controls never start OCR');
  await render({disabled:true});await act(async()=>event('paste','clipboardData',clipboard(image('disabled.jpg')),document.getElementById('outside')));assert.equal(calls.length,4,'saving state does not intercept new images');
  await render({disabled:false});await act(async()=>event('paste','clipboardData',clipboard(image('unmount.jpg')),document.getElementById('outside')));assert.equal(calls.length,5);
  await act(async()=>root.unmount());root=null;assert.equal(calls[4].options.signal.aborted,true);const remaining=results.length;await act(async()=>calls[4].resolve({text:text('305'),confidence:80}));assert.equal(results.length,remaining);
  let collapsed;await act(async()=>{collapsed=event('paste','clipboardData',clipboard(image('closed.jpg')),document.getElementById('outside'));});assert.equal(calls.length,5,'collapsed/unmounted form stops listening');assert.equal(collapsed.defaultPrevented,false);assert.equal(revoked.length,serial);assert.equal(busy.at(-1),false);
 }finally{
  if(root)await act(async()=>root.unmount());delete globalThis[key];URL.createObjectURL=originalURL.create;URL.revokeObjectURL=originalURL.revoke;
  for(const [key,descriptor] of previous){if(descriptor)Object.defineProperty(globalThis,key,descriptor);else delete globalThis[key];}dom.window.close();
 }
});
