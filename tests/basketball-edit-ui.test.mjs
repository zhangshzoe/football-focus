import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import ts from 'typescript';
import {JSDOM} from 'jsdom';

const moduleURL=source=>'data:text/javascript;base64,'+Buffer.from(source).toString('base64');
const fixture=()=>({
 id:'22345678-1234-4234-8234-123456789012',version:'version-1',sport:'basketball',entryMode:'screenshot',
 purchasedAt:'2026-12-05T12:00:00.000Z',note:'原始票备注',
 source:{sourceId:'screenshot',batch:'截图录入',capturedAt:'2026-12-05T12:01:00.000Z',date:'2026-12-05',planTitle:'自选篮球票'},
 passName:'2串1',multiplier:50,stake:100,
 legs:[
  {matchNum:'周六303',salesDate:'2026-12-05',home:'主队一',away:'客队一',marketKey:'hilo',line:174.5,options:[{code:'h',label:'大',odd:1.74}]},
  {matchNum:'周六305',salesDate:'2026-12-05',home:'主队二',away:'客队二',marketKey:'mnl',line:null,options:[{code:'a',label:'客胜',odd:1.08}]},
 ],
});

async function withEditor(response,run){
 const dom=new JSDOM('<div id="root"></div>',{url:'https://test/basketball/actual-purchases'}),old=new Map();
 for(const [key,value] of Object.entries({window:dom.window,document:dom.window.document,navigator:dom.window.navigator,HTMLElement:dom.window.HTMLElement,Event:dom.window.Event,IS_REACT_ACT_ENVIRONMENT:true})){
  old.set(key,Object.getOwnPropertyDescriptor(globalThis,key));Object.defineProperty(globalThis,key,{configurable:true,writable:true,value});
 }
 const originalFetch=globalThis.fetch,calls=[],saved=[],cancelled=[],record=fixture(),original=structuredClone(record);let root;
 globalThis.fetch=async(url,request={})=>{calls.push({url,method:request.method,body:JSON.parse(request.body)});return response(calls.at(-1));};
 try{
  const file=new URL('../app/basketball/BasketballTicketForm.tsx',import.meta.url),scan=moduleURL('export default function Scan(){return null;}');
  let source=(await readFile(file,'utf8')).replace(/from (['"])([^'"]+)\1/g,(_m,_q,s)=>'from '+JSON.stringify(s==='./BasketballTicketScan'?scan:s.startsWith('.')?new URL(s,file).href:import.meta.resolve(s)));
  source=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX}}).outputText.replace(/from "react\/jsx-runtime"/g,'from '+JSON.stringify(import.meta.resolve('react/jsx-runtime')));
  const Form=(await import(moduleURL(source))).default,{act,createElement}=await import('react'),{createRoot}=await import('react-dom/client');
  root=createRoot(document.getElementById('root'));
  await act(async()=>root.render(createElement(Form,{active:true,ready:true,editing:record,onSaved:r=>saved.push(r),onCancel:()=>cancelled.push(true)})));
  const byLabel=label=>document.querySelector('[aria-label="'+label+'"]'),button=text=>[...document.querySelectorAll('button')].find(node=>node.textContent===text);
  const input=async(label,value)=>act(async()=>{const node=byLabel(label);assert.ok(node,'field '+label);Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype,'value').set.call(node,value);node.dispatchEvent(new Event('input',{bubbles:true}));});
  const select=async(label,value)=>act(async()=>{const node=byLabel(label);assert.ok(node,'field '+label);node.value=value;node.dispatchEvent(new Event('change',{bubbles:true}));});
  const confirm=async()=>act(async()=>byLabel('确认篮球票面信息').click());
  const click=async text=>act(async()=>{const node=button(text);assert.ok(node,'button '+text);node.click();});
  const edit=async()=>{await select('第1场第1项投注选项','l');await input('第1场第1项成交SP','1.95');await input('第1场票面盘口','175.5');await input('篮球投注倍数','6');await input('篮球票面金额','12');await input('篮球购买时间','2026-12-05T20:45');};
  assert.ok(byLabel('编辑篮球实购记录'),'existing ticket renders an edit form');
  await run({record,original,calls,saved,cancelled,byLabel,button,input,select,confirm,click,edit});
  assert.deepEqual(record,original,'editing must not mutate the original record before the server acknowledges it');
 }finally{
  if(root){const {act}=await import('react');await act(async()=>root.unmount());}
  globalThis.fetch=originalFetch;
  for(const [key,value] of old){if(value)Object.defineProperty(globalThis,key,value);else delete globalThis[key];}
  dom.window.close();
 }
}

test('basketball existing-ticket edit PATCH keeps its identity/source and sends reviewed changes with the original version',async()=>{
 await withEditor(({body})=>({ok:true,status:200,json:async()=>({record:{...body.record,version:'version-2'}})}),async({record,calls,saved,byLabel,button,edit,confirm,click})=>{
  assert.equal(byLabel('篮球票面金额').value,'100');assert.equal(byLabel('篮球投注倍数').value,'50');
  assert.equal(byLabel('第1场票面盘口').value,'174.5');assert.equal(byLabel('篮球购买时间').value,'2026-12-05T20:00');
  assert.equal(button('保存修改').disabled,true);await edit();assert.equal(calls.length,0);
  await confirm();assert.equal(button('保存修改').disabled,false);await click('保存修改');
  assert.equal(calls.length,1);const call=calls[0];assert.equal(call.url,'/api/basketball/actual-purchases');assert.equal(call.method,'PATCH');assert.equal(call.body.version,record.version);
  assert.equal(call.body.record.id,record.id);assert.deepEqual(call.body.record.source,record.source);assert.equal(call.body.record.entryMode,record.entryMode);
  assert.deepEqual([call.body.record.stake,call.body.record.multiplier,call.body.record.legs[0].options[0].code,call.body.record.legs[0].options[0].odd,call.body.record.legs[0].line],[12,6,'l',1.95,175.5]);
  assert.equal(call.body.record.purchasedAt,'2026-12-05T12:45:00.000Z');assert.equal(saved.length,1);assert.equal(saved[0].version,'version-2');
 });
});

test('basketball existing-ticket cancel leaves the original ticket unchanged and performs no write',async()=>{
 await withEditor(()=>{throw Error('cancel must not issue a request');},async({calls,saved,cancelled,edit,click})=>{
  await edit();await click('取消编辑');assert.equal(cancelled.length,1);assert.equal(calls.length,0);assert.equal(saved.length,0);
 });
});

test('basketball edit save blockers focus the exact field and clear after correction',async()=>{
 await withEditor(()=>{throw Error('no save expected');},async({input,confirm,button,byLabel,calls})=>{
  let panel=document.querySelector('[aria-label="保存前待处理事项"]');
  assert.match(panel.textContent,/尚未勾选/);
  panel.querySelector('a').click();assert.equal(document.activeElement,byLabel('确认篮球票面信息'));
  await input('第2场第1项成交SP','');await confirm();
  panel=document.querySelector('[aria-label="保存前待处理事项"]');
  const issue=[...panel.querySelectorAll('a')].find(a=>a.textContent.includes('第2场（周六305）第1项')&&a.textContent.includes('成交 SP'));
  assert.ok(issue);issue.click();assert.equal(document.activeElement,byLabel('第2场第1项成交SP'));
  assert.equal(button('保存修改').disabled,true);
  await input('第2场第1项成交SP','1.8');await confirm();
  assert.equal(document.querySelector('[aria-label="保存前待处理事项"]'),null);
  assert.equal(button('保存修改').disabled,false);assert.equal(calls.length,0);
 });
});

test('basketball edit 409 retains all user corrections and never reports a successful save',async()=>{
 await withEditor(()=>({ok:false,status:409,json:async()=>({error:'票单已在其他设备修改，请刷新后重试。'})}),async({record,calls,saved,byLabel,edit,confirm,click})=>{
  await edit();await confirm();await click('保存修改');
  assert.equal(calls.length,1);assert.equal(calls[0].method,'PATCH');assert.equal(calls[0].body.version,record.version);assert.equal(saved.length,0);
  assert.deepEqual(['第1场第1项投注选项','第1场第1项成交SP','第1场票面盘口','篮球投注倍数','篮球票面金额','篮球购买时间'].map(label=>byLabel(label).value),['l','1.95','175.5','6','12','2026-12-05T20:45']);
  assert.match([...document.querySelectorAll('[role=alert]')].map(node=>node.textContent).join(' '),/其他设备修改|刷新|冲突/);
  assert.ok(byLabel('编辑篮球实购记录'));
 });
});
