import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import ts from 'typescript';
import {JSDOM} from 'jsdom';

const data=source=>'data:text/javascript;base64,'+Buffer.from(source).toString('base64');
test('football photo selection, drop and paste read once, preserve review and reject stale results',async()=>{
 const dom=new JSDOM('<div id="root"></div><p id="outside">页面</p><input id="note"><textarea id="text"></textarea><div id="editable" contenteditable="true">备注</div>',{url:'https://football.test/actual-purchases'}),previous=new Map();
 for(const [key,value] of Object.entries({window:dom.window,document:dom.window.document,navigator:dom.window.navigator,HTMLElement:dom.window.HTMLElement,Element:dom.window.Element,Node:dom.window.Node,Event:dom.window.Event,IS_REACT_ACT_ENVIRONMENT:true})){
  previous.set(key,Object.getOwnPropertyDescriptor(globalThis,key));Object.defineProperty(globalThis,key,{configurable:true,writable:true,value});
 }
 const originalFetch=globalThis.fetch,originalURL={create:URL.createObjectURL,revoke:URL.revokeObjectURL},calls=[],posted=[],revoked=[];let serial=0;
 URL.createObjectURL=()=> 'blob:football-'+(++serial);URL.revokeObjectURL=url=>revoked.push(url);
 const mock='__footballPhotoInputMock';globalThis[mock]=(file,options)=>new Promise((resolve,reject)=>calls.push({file,options,resolve,reject}));
 const date='2026-11-08',matches=['101','102'].map((id,i)=>({officialMatchId:id,matchId:'周日00'+(i+1),salesDate:date,matchDate:date,kickoffAt:date+'T12:00:00Z',home:'主队'+(i+1),away:'客队'}));
 globalThis.fetch=async(url,options={})=>{
  if(url.startsWith('/api/prediction-snapshots?'))return {ok:true,json:async()=>({matches})};
  if(url==='/api/actual-purchases'&&options.method==='POST'){const {record}=JSON.parse(options.body);posted.push(record);return {ok:true,json:async()=>({record})};}
  throw Error('Unexpected fetch '+url);
 };
 const text=(odd='1.85')=>'2026-11-08 18:30\n竞彩足球胜平负\n过关方式 单关 3倍 合计6元\n第1场周日001 胜平负\n主队:主队1 Vs 客队:客队\n胜@'+odd+'元\n单倍注数:单关*1注;共1注';
 const image=name=>new dom.window.File(['ticket'],name,{type:'image/jpeg'});
 const clipboard=file=>({files:file?[file]:[],items:file?[{type:file.type,getAsFile:()=>file}]:[{type:'text/plain',getAsFile:()=>null}]});
 const event=(type,field,value,target)=>{const e=new Event(type,{bubbles:true,cancelable:true});Object.defineProperty(e,field,{value});target.dispatchEvent(e);return e;};
 const {act,createElement}=await import('react');let root;
 try{
  const componentURL=new URL('../app/components/ManualPurchaseEntry.tsx',import.meta.url);
  const ocr=data('export function recognizeTicket(file,options){return globalThis.'+mock+'(file,options)}');
  const cropper=data('import {createElement} from '+JSON.stringify(import.meta.resolve('react'))+';export default function Cropper({onCrop}){return createElement("button",{type:"button",onClick:()=>onCrop({x:.1,y:.1,width:.8,height:.8})},"测试框选票面")}');
  let source=(await readFile(componentURL,'utf8')).replace(/from "([^"]+)"/g,(_match,name)=>'from '+JSON.stringify(name==='../ticket-ocr.js'?ocr:name==='./TicketImageCropper'?cropper:name.startsWith('.')?new URL(name,componentURL).href:import.meta.resolve(name)));
  source=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX}}).outputText.replace(/from "react\/jsx-runtime"/g,'from '+JSON.stringify(import.meta.resolve('react/jsx-runtime')));
  const Component=(await import(data(source))).default,{createRoot}=await import('react-dom/client');root=createRoot(document.getElementById('root'));
  const render=async props=>act(async()=>root.render(createElement(Component,{mode:'screenshot',sources:[],enabled:true,onBusy:()=>{},onSaved:()=>{},...props})));
  const button=label=>[...document.querySelectorAll('button')].find(b=>b.textContent===label);
  const zone=()=>document.querySelector('[aria-label="拖入或粘贴足球彩票图片"]');
  const amount=()=>document.querySelector('input[aria-label="实际票面金额"]');
  const upload=async name=>act(async()=>{const input=document.querySelector('input[aria-label="彩票图片"]');Object.defineProperty(input,'files',{configurable:true,value:[image(name)]});input.dispatchEvent(new Event('change',{bubbles:true}));});
  await render();
  await upload('selected.jpg');assert.equal(calls.length,1,'selection starts automatically');assert.equal(calls[0].file.name,'selected.jpg');assert.equal(posted.length,0);
  await act(async()=>event('drop','dataTransfer',{files:[image('dropped.jpg')]},zone()));
  assert.equal(calls.length,2,'drop starts once');assert.equal(calls[0].options.signal.aborted,true);
  await act(async()=>calls[1].resolve({text:text('2.25'),confidence:90}));
  assert.equal(amount().value,'6');assert.equal(document.querySelector('input[aria-label="第1场 胜 SP"]').value,'2.25');
  assert.equal(button('确认并保存实购').disabled,true,'OCR remains subject to explicit review');
  await act(async()=>calls[0].resolve({text:text('1.85'),confidence:90}));
  assert.equal(document.querySelector('input[aria-label="第1场 胜 SP"]').value,'2.25','older recognition cannot overwrite the newer ticket');
  let pasted;await act(async()=>{pasted=event('paste','clipboardData',clipboard(image('pasted.jpg')),zone());});
  assert.equal(calls.length,3,'zone and document do not process the same paste twice');assert.equal(pasted.defaultPrevented,true);
  await act(async()=>calls[2].resolve({text:text(),confidence:90}));assert.equal(posted.length,0,'paste cannot save a purchase');
  await act(async()=>document.querySelector('input[aria-label="确认票面信息"]').click());
  assert.equal(button('确认并保存实购').disabled,false);await act(async()=>document.querySelector('form').dispatchEvent(new Event('submit',{bubbles:true,cancelable:true})));
  assert.equal(posted.length,1);assert.equal(posted[0].entryMode,'screenshot');assert.equal(posted[0].stake,6);
  assert.equal(button('确认并保存实购').disabled,true,'saved ticket stays protected from duplicate save');
  await act(async()=>event('paste','clipboardData',clipboard(image('page.jpg')),document.getElementById('outside')));assert.equal(calls.length,4);
  await act(async()=>calls[3].resolve({text:text(),confidence:90}));assert.equal(document.querySelector('input[aria-label="确认票面信息"]').checked,false);
  for(const id of ['outside','note','text','editable']){
   let e;await act(async()=>{e=event('paste','clipboardData',clipboard(id==='outside'?null:image('ignored.jpg')),document.getElementById(id));});
   assert.equal(e.defaultPrevented,false,'normal text and editable controls keep normal paste');
  }
  assert.equal(calls.length,4);
  await act(async()=>button('测试框选票面').click());await act(async()=>button('识别框选票面').click());
  assert.equal(calls.length,5);assert.deepEqual(calls[4].options.crop,{x:.1,y:.1,width:.8,height:.8});
  await act(async()=>calls[4].resolve({text:text(),confidence:90}));
  await render({enabled:false});let denied;await act(async()=>{denied=event('paste','clipboardData',clipboard(image('disabled.jpg')),document.getElementById('outside'));});
  assert.equal(calls.length,6);assert.equal(denied.defaultPrevented,true,'local recognition works without a loaded account');
  await act(async()=>calls[5].resolve({text:text(),confidence:90}));assert.equal(amount().value,'6');
  await act(async()=>document.querySelector('input[aria-label="确认票面信息"]').click());
  assert.equal(button('确认并保存实购').disabled,true,'local preview cannot bypass account permission');
  await render({enabled:true});await upload('cancel.jpg');assert.equal(calls.length,7);await act(async()=>button('取消识别').click());assert.equal(calls[6].options.signal.aborted,true);
  await act(async()=>calls[6].resolve({text:text('9.99'),confidence:90}));assert.equal(amount(),null,'cancelled OCR never renders an editable purchase form');assert.equal(document.querySelector('form[aria-label="实购记录草稿"]'),null);
  await upload('unmount.jpg');await act(async()=>root.unmount());root=null;assert.equal(calls[7].options.signal.aborted,true);
  let ignored;await act(async()=>{ignored=event('paste','clipboardData',clipboard(image('after.jpg')),document.getElementById('outside'));});assert.equal(ignored.defaultPrevented,false);assert.equal(calls.length,8);
  assert.equal(revoked.length,serial,'all previews are released');
 }finally{
  if(root)await act(async()=>root.unmount());globalThis.fetch=originalFetch;URL.createObjectURL=originalURL.create;URL.revokeObjectURL=originalURL.revoke;delete globalThis[mock];
  for(const [key,descriptor] of previous){if(descriptor)Object.defineProperty(globalThis,key,descriptor);else delete globalThis[key];}dom.window.close();
 }
});

