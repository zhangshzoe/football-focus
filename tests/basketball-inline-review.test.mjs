import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import ts from 'typescript';
import {JSDOM} from 'jsdom';
const moduleURL=s=>'data:text/javascript;base64,'+Buffer.from(s).toString('base64');
test('basketball scan drafts edit options, SP, multiplier and amount before saving, preserve independent tickets, and require review',async()=>{
 const dom=new JSDOM('<div id="root"></div>',{url:'https://test/basketball/actual-purchases'}),old=new Map();
 for(const [key,value] of Object.entries({window:dom.window,document:dom.window.document,navigator:dom.window.navigator,HTMLElement:dom.window.HTMLElement,Event:dom.window.Event,IS_REACT_ACT_ENVIRONMENT:true})){
  old.set(key,Object.getOwnPropertyDescriptor(globalThis,key));Object.defineProperty(globalThis,key,{configurable:true,writable:true,value});
 }
 const originalFetch=globalThis.fetch,posts=[],records=[];let root;
 const make=code=>({sport:'basketball',passType:'2串1',date:'2027-02-06',amount:10,multiplier:5,legs:[
  {matchCode:'周六'+code,home:'主甲',away:'客乙',market:'basketballTotal',totalLine:174.5,picks:[{pick:'大',odd:1.74}]},
  {matchCode:'周六305',home:'主丙',away:'客丁',market:'basketballMoneyline',picks:[{pick:'负',odd:1.08}]},
 ]});
 globalThis.__basketballDraftQA={a:make('303'),b:make('304')};
 globalThis.fetch=async(url,request={})=>{assert.equal(url,'/api/basketball/actual-purchases');assert.equal(request.method,'POST');const record=JSON.parse(request.body).record;posts.push(record);return {ok:true,json:async()=>({record})};};
 try{
  const file=new URL('../app/basketball/BasketballTicketForm.tsx',import.meta.url),scan=moduleURL('import {createElement as h} from '+JSON.stringify(import.meta.resolve('react'))+';export default function Scan({onTicket}){return h("div",{},h("button",{onClick:()=>onTicket(globalThis.__basketballDraftQA.a)},"票A"),h("button",{onClick:()=>onTicket(globalThis.__basketballDraftQA.b)},"票B"),h("button",{onClick:()=>onTicket(null)},"读取新票"))}');
  let source=(await readFile(file,'utf8')).replace(/from (['"])([^'"]+)\1/g,(_m,_q,s)=>'from '+JSON.stringify(s==='./BasketballTicketScan'?scan:s.startsWith('.')?new URL(s,file).href:import.meta.resolve(s)));
  source=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX}}).outputText.replace(/from "react\/jsx-runtime"/g,'from '+JSON.stringify(import.meta.resolve('react/jsx-runtime')));
  const Form=(await import(moduleURL(source))).default,{act,createElement}=await import('react'),{createRoot}=await import('react-dom/client');root=createRoot(document.getElementById('root'));
  await act(async()=>root.render(createElement(Form,{active:true,ready:true,onSaved:r=>records.push(r)})));
  const byLabel=name=>document.querySelector('[aria-label="'+name+'"]'),button=s=>[...document.querySelectorAll('button')].find(b=>b.textContent===s);
  const click=async s=>act(async()=>button(s).click());
  const input=async(label,value)=>act(async()=>{const node=byLabel(label);Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype,'value').set.call(node,value);node.dispatchEvent(new Event('input',{bubbles:true}));});
  const select=async(label,value)=>act(async()=>{const node=byLabel(label);node.value=value;node.dispatchEvent(new Event('change',{bubbles:true}));});
  const confirm=async()=>act(async()=>byLabel('确认篮球票面信息').click());
  const submit=async()=>act(async()=>document.querySelector('form').dispatchEvent(new Event('submit',{bubbles:true,cancelable:true})));
  await click('票A');const form=byLabel('篮球实购记录草稿');assert.equal(document.querySelectorAll('form').length,1);assert.ok(form.contains(byLabel('篮球票面金额')));assert.equal(posts.length,0);
  assert.equal(button('确认并保存实购').disabled,true);await input('篮球购买时间','2027-02-06T19:30');await confirm();
  await select('第1场第1项投注选项','l');assert.equal(byLabel('确认篮球票面信息').checked,false);
  await input('第1场第1项成交SP','1.95');await input('第1场票面盘口','175.5');await input('篮球投注倍数','6');await input('篮球票面金额','10');await confirm();await submit();assert.equal(posts.length,0);
  await input('篮球票面金额','12');await confirm();assert.equal(button('确认并保存实购').disabled,false);
  await click('票B');await input('篮球购买时间','2027-02-06T19:31');await input('篮球票面金额','10');await click('票A');
  assert.equal(byLabel('第1场第1项成交SP').value,'1.95');assert.equal(byLabel('第1场第1项投注选项').value,'l');assert.equal(byLabel('篮球票面金额').value,'12');assert.equal(byLabel('篮球投注倍数').value,'6');assert.equal(byLabel('确认篮球票面信息').checked,false);
  await confirm();await submit();assert.equal(posts.length,1);assert.equal(records.length,1);
  assert.deepEqual([posts[0].stake,posts[0].multiplier,posts[0].legs[0].options[0].code,posts[0].legs[0].options[0].odd,posts[0].legs[0].line],[12,6,'l',1.95,175.5]);assert.equal(posts[0].purchasedAt,'2027-02-06T11:30:00.000Z');
  await submit();assert.equal(posts.length,1);await click('票B');await click('票A');assert.equal(button('确认并保存实购').disabled,true);
  await click('票B');await input('第2场竞彩编号','周六304');await confirm();await submit();assert.equal(posts.length,1);assert.match(form.textContent,/不能重复比赛/);
 }finally{
  if(root){const {act}=await import('react');await act(async()=>root.unmount());}
  globalThis.fetch=originalFetch;delete globalThis.__basketballDraftQA;
  for(const [key,value] of old){if(value)Object.defineProperty(globalThis,key,value);else delete globalThis[key];}dom.window.close();
 }
});
