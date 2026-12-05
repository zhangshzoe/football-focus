import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import ts from 'typescript';
import {JSDOM} from 'jsdom';

const data=source=>`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`;
const ticket=`竞彩足球混合过关
过关方式 2x1 4倍 合计8元
第1场周六008 胜平负
主队:海城甲队 Vs 客队:山城乙队
胜@1.800元
第2场周六012 胜平负
主队:湖城丙队 Vs 客队:林海丁队
平@3.500元
单倍注数:2x1*1注;共1注
27/02/06 17:20:00`;

test('image upload exposes one editable purchase card and posts only its corrected reviewed values',async()=>{
  const dom=new JSDOM('<div id="root"></div>',{url:'https://football.test/actual-purchases'}),previous=new Map();
  for(const [key,value] of Object.entries({window:dom.window,document:dom.window.document,navigator:dom.window.navigator,HTMLElement:dom.window.HTMLElement,Event:dom.window.Event,IS_REACT_ACT_ENVIRONMENT:true})){
    previous.set(key,Object.getOwnPropertyDescriptor(globalThis,key));Object.defineProperty(globalThis,key,{configurable:true,writable:true,value});
  }
  const originalFetch=globalThis.fetch,originalCreate=URL.createObjectURL,originalRevoke=URL.revokeObjectURL;
  URL.createObjectURL=()=> 'blob:synthetic-inline-ticket';URL.revokeObjectURL=()=>{};
  const date='2027-02-06',matches=[
    {officialMatchId:'92008',matchId:'周六008',home:'海城甲队',away:'山城乙队'},
    {officialMatchId:'92012',matchId:'周六012',home:'湖城丙队',away:'林海丁队'},
  ].map(match=>({...match,salesDate:date,matchDate:date,kickoffAt:`${date}T18:00:00Z`,league:'合成联赛'}));
  const posts=[];globalThis.__inlineTicketText=ticket;
  globalThis.fetch=async(url,options={})=>{
    if(url.startsWith('/api/prediction-snapshots?'))return {ok:true,json:async()=>({matches})};
    if(url==='/api/actual-purchases'&&options.method==='POST'){const record=JSON.parse(options.body).record;posts.push(record);return {ok:true,json:async()=>({record})};}
    throw Error(`Unexpected request ${url}`);
  };
  let root;
  try{
    const url=new URL('../app/components/ManualPurchaseEntry.tsx',import.meta.url);
    const ocr=data('export async function recognizeTicket(){return {text:globalThis.__inlineTicketText,confidence:93};}');
    const cropper=data('export default function TicketImageCropper(){return null;}');
    let source=(await readFile(url,'utf8')).replace(/from "([^"]+)"/g,(_match,name)=>`from ${JSON.stringify(name==='../ticket-ocr.js'?ocr:name==='./TicketImageCropper'?cropper:name.startsWith('.')?new URL(name,url).href:import.meta.resolve(name))}`);
    source=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX}}).outputText.replace(/from "react\/jsx-runtime"/g,`from ${JSON.stringify(import.meta.resolve('react/jsx-runtime'))}`);
    const Component=(await import(data(source))).default,{act,createElement}=await import('react'),{createRoot}=await import('react-dom/client');
    root=createRoot(document.getElementById('root'));
    await act(async()=>root.render(createElement(Component,{mode:'screenshot',sources:[],enabled:true,onBusy:()=>{},onSaved:()=>{}})));
    const card=()=>document.querySelector('[aria-label="实购记录草稿"]');
    const byLabel=label=>document.querySelector(`[aria-label="${label}"]`);
    const input=async(label,value)=>act(async()=>{const node=byLabel(label);assert.ok(node,label);Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype,'value').set.call(node,value);node.dispatchEvent(new Event('input',{bubbles:true}));});
    const upload=async()=>act(async()=>{const node=byLabel('彩票图片');Object.defineProperty(node,'files',{configurable:true,value:[new dom.window.File(['synthetic'],'ticket.png',{type:'image/png'})]});node.dispatchEvent(new Event('change',{bubbles:true}));});
    const confirm=async()=>act(async()=>byLabel('确认票面信息').click());
    const save=()=>[...card().querySelectorAll('button')].find(button=>button.textContent==='确认并保存实购');
    const submit=async()=>act(async()=>document.querySelector('form').dispatchEvent(new Event('submit',{bubbles:true,cancelable:true})));
    await upload();
    assert.equal(posts.length,0,'upload creates an unsaved editable card');
    assert.equal(document.querySelectorAll('form').length,1,'one form owns the ticket');
    for(const label of ['第1场 胜 SP','第2场 平 SP','自选投注倍数','实际票面金额','自选购买时间','确认票面信息']){
      assert.ok(card().contains(byLabel(label)),`${label} can be edited within the ticket card`);
      assert.equal(document.querySelectorAll(`[aria-label="${label}"]`).length,1,'fields are not duplicated');
    }
    assert.ok(save(),'save action is available within the same card');
    const correction=card().querySelector('details.ticket-correction');
    assert.ok(correction,'advanced match and option editing can be expanded');
    assert.equal(correction.open,false,'a complete recognised match keeps advanced choices collapsed');
    assert.equal(byLabel('第1场 胜 SP').closest('details'),null,'SP stays directly editable without expanding advanced choices');
    assert.equal(save().disabled,true);
    await confirm();assert.equal(save().disabled,false);
    await input('第1场 胜 SP','1.95');assert.equal(byLabel('确认票面信息').checked,false,'SP correction invalidates confirmation');
    await input('自选投注倍数','6');await confirm();assert.equal(save().disabled,true,'amount inconsistency blocks the action');
    await submit();assert.equal(posts.length,0);
    await input('实际票面金额','12');assert.equal(byLabel('确认票面信息').checked,false);
    await input('自选购买时间','2027-02-06T18:45');
    await confirm();assert.equal(save().disabled,false);await submit();
    assert.equal(posts.length,1);assert.equal(posts[0].multiplier,6);assert.equal(posts[0].stake,12);
    assert.equal(posts[0].purchasedAt,'2027-02-06T10:45:00.000Z');
    assert.equal(posts[0].plan.items[0].picks[0].odd,1.95);
    assert.equal(save().disabled,true,'the saved candidate cannot be submitted again');
    globalThis.__inlineTicketText='第2702061期\n'+ticket.replace('27/02/06 17:20:00','').replace('胜@1.800元','胜@元');
    await upload();
    assert.equal(byLabel('自选购买时间').value,'');assert.equal(byLabel('第1场 胜 SP').value,'');
    assert.ok(card().contains(byLabel('第1场 胜 SP')));assert.ok(card().contains(byLabel('自选购买时间')));
    await confirm();await submit();assert.equal(posts.length,1,'missing time and SP do not create a record');
  }finally{
    if(root){const {act}=await import('react');await act(async()=>root.unmount());}
    globalThis.fetch=originalFetch;URL.createObjectURL=originalCreate;URL.revokeObjectURL=originalRevoke;delete globalThis.__inlineTicketText;
    for(const [key,value] of previous){if(value)Object.defineProperty(globalThis,key,value);else delete globalThis[key];}dom.window.close();
  }
});
