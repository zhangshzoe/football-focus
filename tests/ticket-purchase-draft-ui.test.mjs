import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import ts from 'typescript';
import {JSDOM} from 'jsdom';

const data=source=>`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`;
// No ticket identifier or image is retained. The OCR boundary is stubbed so
// this test exercises parsed fields, catalogue matching and actual POST data.
const ticket=`竞彩足球混合过关
第2702061期
过关方式 2x1 20倍 合计80元
第1场周六016 让球胜平负 主队受让1球
主队:海城甲队 Vs 客队:山城乙队
平@3.220元
第2场周六027 比分
主队:布伦特福德 Vs 客队:曼彻斯特城
(1:1)@7.500元+(1:2)@6.750元
本票最高可能固定奖金:966.00元
单倍注数:2x1*2注;共2注`;

test('mixed ticket OCR creates a complete editable draft and saves only the reviewed actual selections',async()=>{
  const dom=new JSDOM('<div id="root"></div>',{url:'https://football.test/actual-purchases'}),previous=new Map();
  for(const [key,value] of Object.entries({window:dom.window,document:dom.window.document,navigator:dom.window.navigator,HTMLElement:dom.window.HTMLElement,Event:dom.window.Event,IS_REACT_ACT_ENVIRONMENT:true})){
    previous.set(key,Object.getOwnPropertyDescriptor(globalThis,key));Object.defineProperty(globalThis,key,{configurable:true,writable:true,value});
  }
  const originalFetch=globalThis.fetch,originalCreate=URL.createObjectURL,originalRevoke=URL.revokeObjectURL;
  URL.createObjectURL=()=> 'blob:synthetic-ticket';URL.revokeObjectURL=()=>{};
  const date='2027-02-06',matches=[
    {officialMatchId:'91019',matchId:'周六016',home:'海城甲队',away:'山城乙队',handicap:'1',league:'葡超'},
    {officialMatchId:'91023',matchId:'周六027',home:'布伦特',away:'曼城',league:'英超'},
  ].map(match=>({...match,salesDate:date,matchDate:date,kickoffAt:`${date}T18:00:00Z`}));
  const posts=[],received=[];globalThis.__draftTicketText=ticket;
  globalThis.fetch=async(url,options={})=>{
    if(url.startsWith('/api/prediction-snapshots?'))return {ok:true,json:async()=>({matches})};
    if(url==='/api/actual-purchases'&&options.method==='POST'){const record=JSON.parse(options.body).record;posts.push(record);return {ok:true,json:async()=>({record})};}
    throw Error(`Unexpected request ${url}`);
  };
  let root;
  try{
    const url=new URL('../app/components/ManualPurchaseEntry.tsx',import.meta.url);
    const ocr=data('export async function recognizeTicket(){return {text:globalThis.__draftTicketText,confidence:91};}');
    const cropper=data('export default function TicketImageCropper(){return null;}');
    let source=(await readFile(url,'utf8')).replace(/from "([^"]+)"/g,(_match,name)=>`from ${JSON.stringify(name==='../ticket-ocr.js'?ocr:name==='./TicketImageCropper'?cropper:name.startsWith('.')?new URL(name,url).href:import.meta.resolve(name))}`);
    source=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX}}).outputText.replace(/from "react\/jsx-runtime"/g,`from ${JSON.stringify(import.meta.resolve('react/jsx-runtime'))}`);
    const Component=(await import(data(source))).default,{act,createElement}=await import('react'),{createRoot}=await import('react-dom/client');
    root=createRoot(document.getElementById('root'));
    await act(async()=>root.render(createElement(Component,{mode:'screenshot',sources:[],enabled:true,onBusy:()=>{},onSaved:record=>received.push(record)})));
    const byLabel=label=>document.querySelector(`[aria-label="${label}"]`);
    const saveButton=()=>[...document.querySelectorAll('button')].find(button=>button.textContent==='确认并保存实购');
    const input=async(label,value)=>act(async()=>{const node=byLabel(label);assert.ok(node,label);Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype,'value').set.call(node,value);node.dispatchEvent(new Event('input',{bubbles:true}));});
    const upload=async()=>act(async()=>{const node=byLabel('彩票图片');Object.defineProperty(node,'files',{configurable:true,value:[new dom.window.File(['synthetic'],'ticket.png',{type:'image/png'})]});node.dispatchEvent(new Event('change',{bubbles:true}));});
    const confirm=async()=>act(async()=>byLabel('确认票面信息').click());
    const submit=async()=>act(async()=>document.querySelector('form').dispatchEvent(new Event('submit',{bubbles:true,cancelable:true})));
    await upload();
    assert.equal(posts.length,0,'recognition creates a draft without saving');
    const draft=()=>byLabel('实购记录草稿').textContent;
    assert.match(draft(),/80\.00/);assert.match(draft(),/2串1/);assert.match(draft(),/20 倍/);assert.match(draft(),/966\.00/);
    assert.equal(byLabel('第1场赛事').value,`${date}|91019`);assert.equal(byLabel('第2场赛事').value,`${date}|91023`,'full team name matches the catalogue abbreviation');
    assert.equal(byLabel('第1场票面让球').value,'1');
    for(const [label,value] of [['第1场 让平 SP',3.22],['第2场 1:1 SP',7.5],['第2场 1:2 SP',6.75]])assert.equal(Number(byLabel(label).value),value);
    assert.match(byLabel('当前票面汇总').textContent,/2 注 · 20 倍/);
    assert.equal(byLabel('实际票面金额').value,'80');assert.equal(byLabel('自选购买时间').value,'');
    assert.match(draft(),/购买时间/);assert.equal(saveButton().disabled,true);
    await confirm();await submit();assert.equal(posts.length,0,'an issue date does not invent a purchase time');
    await input('自选购买时间',`${date}T19:30`);assert.equal(byLabel('确认票面信息').checked,false);
    assert.equal(saveButton().disabled,true,'filling time still requires explicit review');
    await confirm();assert.equal(saveButton().disabled,false);await submit();
    assert.equal(posts.length,1);assert.equal(received.length,1);assert.equal(posts[0].stake,80);assert.equal(posts[0].multiplier,20);assert.equal(posts[0].plan.betCount,2);assert.equal(posts[0].purchasedAt,'2027-02-06T11:30:00.000Z');
    assert.deepEqual(posts[0].plan.items.map(item=>item.picks),[[{pick:'让平',odd:3.22}],[{pick:'1:1',odd:7.5},{pick:'1:2',odd:6.75}]]);
    assert.equal(posts[0].plan.items[0].handicap,'1');assert.equal(saveButton().disabled,true);
    await confirm();await submit();assert.equal(posts.length,1,'a saved candidate is protected from duplicate posting');

    globalThis.__draftTicketText=ticket.replace('过关方式 2x1 20倍','20倍').replace('单倍注数:2x1*2注;共2注','共2注');
    await upload();assert.ok(byLabel('核对票面过关方式'));assert.equal(byLabel('核对票面过关方式').value,'');
    await input('自选购买时间',`${date}T19:31`);await confirm();await submit();assert.equal(posts.length,1,'missing pass cannot save');
    await act(async()=>{const select=byLabel('核对票面过关方式');select.value='2串1';select.dispatchEvent(new Event('change',{bubbles:true}));});
    assert.equal(byLabel('确认票面信息').checked,false);await confirm();assert.equal(saveButton().disabled,false);await submit();
    assert.equal(posts.length,2);assert.equal(posts[1].stake,80);assert.equal(posts[1].plan.items[1].picks.length,2);

    globalThis.__draftTicketText=ticket.replaceAll('2x1','3x4');await upload();
    assert.equal(byLabel('核对票面过关方式'),null,'explicit complex passes do not offer a bypass');
    await input('自选购买时间',`${date}T19:32`);await confirm();assert.equal(saveButton().disabled,true);await submit();assert.equal(posts.length,2);
  }finally{
    if(root){const {act}=await import('react');await act(async()=>root.unmount());}
    globalThis.fetch=originalFetch;URL.createObjectURL=originalCreate;URL.revokeObjectURL=originalRevoke;delete globalThis.__draftTicketText;
    for(const [key,value] of previous){if(value)Object.defineProperty(globalThis,key,value);else delete globalThis[key];}dom.window.close();
  }
});
