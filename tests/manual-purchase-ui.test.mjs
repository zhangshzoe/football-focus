import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import ts from 'typescript';
import {JSDOM} from 'jsdom';
const data=source=>`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`;
test('manual and OCR drafts require identity, exact ticket amount and explicit review before saving',async()=>{
  const dom=new JSDOM('<div id="root"></div>',{url:'https://football.test/actual-purchases'}),previous=new Map();
  for(const [key,value] of Object.entries({window:dom.window,document:dom.window.document,navigator:dom.window.navigator,HTMLElement:dom.window.HTMLElement,Event:dom.window.Event,IS_REACT_ACT_ENVIRONMENT:true})){
    previous.set(key,Object.getOwnPropertyDescriptor(globalThis,key));Object.defineProperty(globalThis,key,{configurable:true,writable:true,value});
  }
  const originalFetch=globalThis.fetch, originalURL=URL.createObjectURL,originalRevoke=URL.revokeObjectURL;
  URL.createObjectURL=()=> 'blob:test-ticket';URL.revokeObjectURL=()=>{};
  const date='2026-11-08',matches=['101','102'].map((id,i)=>({officialMatchId:id,matchId:`周日00${i+1}`,salesDate:date,matchDate:date,kickoffAt:`${date}T12:00:00Z`,home:`主队${i+1}`,away:'客队',handicap:'-1'}));
  let posts=[],received=[];
  globalThis.__ticketText='2026-11-08 18:30\n周日001 胜平负 胜@1.85\n周日002 胜平负 平@3.25\n2串1 倍数 3 合计 6.00元';
  globalThis.fetch=async(url,options={})=>{
    if(url.startsWith('/api/prediction-snapshots?'))return {ok:true,json:async()=>({matches})};
    if(url==='/api/actual-purchases' && options.method==='POST'){const record=JSON.parse(options.body).record;posts.push(record);return {ok:true,json:async()=>({record})};}
    throw Error(`Unexpected request ${url}`);
  };
  let root;
  try{
    const url=new URL('../app/components/ManualPurchaseEntry.tsx',import.meta.url);
    const ocr=data('export async function recognizeTicket(){return {text:globalThis.__ticketText,texts:globalThis.__ticketPanels,confidence:86};}');
    const cropper=data('export default function TicketImageCropper(){return null;}');
    let source=(await readFile(url,'utf8')).replace(/from "([^"]+)"/g,(_match,name)=>`from ${JSON.stringify(name==='../ticket-ocr.js'?ocr:name==='./TicketImageCropper'?cropper:name.startsWith('.')?new URL(name,url).href:import.meta.resolve(name))}`);
    source=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX}}).outputText.replace(/from "react\/jsx-runtime"/g,`from ${JSON.stringify(import.meta.resolve('react/jsx-runtime'))}`);
    const Component=(await import(data(source))).default,{act,createElement}=await import('react'),{createRoot}=await import('react-dom/client');
    root=createRoot(document.getElementById('root'));
    const render=async (mode,extra={})=>act(async()=>root.render(createElement(Component,{key:mode,mode,sources:[],enabled:true,onBusy:()=>{},onSaved:record=>received.push(record),...extra})));
    const button=label=>[...document.querySelectorAll('button')].find(node=>node.textContent===label);
    const click=async label=>act(async()=>button(label).click());
    const input=async(label,value)=>act(async()=>{const node=document.querySelector(`input[aria-label="${label}"]`);Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype,'value').set.call(node,value);node.dispatchEvent(new Event('input',{bubbles:true}));});
    const select=async(label,value)=>act(async()=>{const node=document.querySelector(`select[aria-label="${label}"]`);node.value=value;node.dispatchEvent(new Event('change',{bubbles:true}));});
    const confirm=async()=>act(async()=>document.querySelector('input[aria-label="确认票面信息"]').click());
    const submit=async()=>act(async()=>document.querySelector('form').dispatchEvent(new Event('submit',{bubbles:true,cancelable:true})));
    await render('manual');
    const summary=()=>document.querySelector('[aria-label="当前票面汇总"]').textContent;
    assert.match(summary(),/单关/);
    const issues=()=>document.querySelector('[aria-label="保存前待处理事项"]');
    const issueLink=pattern=>[...issues().querySelectorAll('a')].find(a=>pattern.test(a.textContent));
    assert.match(issues().textContent,/第 1 场.*赛事/);
    const manualCorrection=document.querySelector('[aria-label="第1场赛事"]').closest('details');manualCorrection.open=false;
    await act(async()=>issueLink(/第 1 场.*赛事/).click());
    assert.equal(manualCorrection.open,true,'issue link expands the containing correction panel');
    assert.equal(document.activeElement,document.querySelector('[aria-label="第1场赛事"]'));
    assert.equal(button('确认并保存实购').disabled,true);
    await click('＋ 添加购买场次');assert.match(summary(),/2串1/);
    await act(async()=>document.querySelectorAll('.manual-leg header button')[1].click());
    assert.match(summary(),/单关/,'removing a leg updates the pass display');
    assert.equal(document.querySelectorAll('.actual-step-heading').length,3);
    await input('自选销售日',date);await select('第1场赛事',`${date}|101`);await click('胜');assert.equal(!!issueLink(/第 1 场.*投注选项/),false,'resolved selection prompt disappears immediately');assert.ok(issueLink(/第 1 场.*成交 SP/));await click('平');assert.match(summary(),/复式/);assert.match(summary(),/2 注/);await click('平');assert.match(summary(),/单式/);await input('第1场 胜 SP','1.85');await input('自选投注倍数','3');await input('实际票面金额','100');await confirm();await submit();
    assert.equal(posts.length,0);assert.match(document.querySelector('[role="alert"]').textContent,/票面金额/);
    await input('实际票面金额','6');assert.equal(document.querySelector('input[aria-label="确认票面信息"]').checked,false,'changes require another review');
    await confirm();await submit();assert.equal(posts.length,1);assert.equal(posts[0].entryMode,'manual');assert.equal(posts[0].stake,6);assert.equal(received.length,1);
    await render('screenshot');
    const upload=async()=>act(async()=>{const node=document.querySelector('input[type=file]');Object.defineProperty(node,'files',{configurable:true,value:[new dom.window.File(['fixture'],'ticket.png',{type:'image/png'})]});node.dispatchEvent(new Event('change',{bubbles:true}));});
    await upload();assert.equal(posts.length,1,'automatic OCR never saves without review');
    assert.equal(document.querySelector('input[aria-label="实际票面金额"]').value,'6');
    assert.match(summary(),/2串1/);assert.match(summary(),/已匹配 2 \/ 2 场/);
    assert.equal(document.querySelectorAll('.actual-step-heading').length,4);
    assert.equal(document.querySelector('select[aria-label="第1场赛事"]').value,`${date}|101`);
    assert.equal(button('确认并保存实购').disabled,true);await confirm();await submit();
    assert.equal(posts.length,2);assert.equal(posts[1].entryMode,'screenshot');assert.equal(posts[1].plan.items.length,2);assert.equal(posts[1].plan.items[1].picks[0].odd,3.25);
    assert.equal(button('确认并保存实购').disabled,true,'saved candidate cannot be saved twice');
    assert.match(issues().textContent,/这张票已保存/);
    globalThis.__ticketText=globalThis.__ticketText.replace('2串1','3串4');await upload();await confirm();assert.equal(button('确认并保存实购').disabled,true);assert.equal(posts.length,2);
    globalThis.__ticketText='周日001 胜平负 胜@1.85\n单关 倍数3 合计6元';await upload();
    assert.equal(document.querySelector('input[aria-label="自选销售日"]').value,'','missing date never inherits another image');
    assert.equal(document.querySelector('input[aria-label="自选购买时间"]').value,'');
    assert.equal(document.querySelector('select[aria-label="第1场赛事"]').value,'');
    globalThis.__ticketText='第2611081期\n竞彩足球让球胜平负\n过关方式 单关 50倍 合计100元\n第1场周日001 主队受让1球\n负@3.180元\n单倍注数:单关*1注;共1注\n第2611081期\n竞彩足球胜平负\n过关方式 单关 50倍 合计100元\n第1场周日002\n胜@1.400元\n单倍注数:单关*1注;共1注';
    await upload();
    assert.equal(document.querySelector('input[aria-label="第1场票面让球"]').value,'1');
    assert.equal(document.querySelector('input[aria-label="自选购买时间"]').value,'','issue never invents purchase time');
    await input('自选购买时间','2026-11-08T18:30');await confirm();await submit();
    assert.equal(posts.length,3);assert.equal(posts[2].plan.items[0].handicap,'1');
    const candidateButtons=[...document.querySelectorAll('[aria-label="识别票面选择"] button')];
    await act(async()=>candidateButtons[1].click());
    assert.equal(document.querySelector('input[aria-label="第1场 胜 SP"]').value,'1.4');
    assert.equal(document.querySelector('input[aria-label="确认票面信息"]').checked,false);
    assert.equal(posts.length,3,'choosing another ticket does not save it');
    globalThis.__ticketPanels=[
      '竞彩篮球混合过关\n过关方式2x1 15倍 合计30元\n周六311 大小分 预设总分:164.5\n客队:蓝队 Vs 主队:白队\n大@1.790元\n周六312 胜负\n负@1.120元',
      '',
      '过关方式 单关 1倍 合计2元\n周日002 胜平负\n胜@1.400元\n26/11/08 18:31:43',
    ];
    await upload();
    assert.equal(document.querySelectorAll('[aria-label="识别票面选择"] button').length,3,'an empty panel keeps its position');
    assert.match(document.querySelector('[aria-label="篮球票面预览"]').textContent,/客队 蓝队 · 主队 白队/);
    assert.match(document.querySelector('[aria-label="篮球票面预览"]').textContent,/164.5/);
    assert.equal(document.querySelector('form'),null,'basketball never enters the football purchase form');
    await act(async()=>document.querySelectorAll('[aria-label="识别票面选择"] button')[1].click());
    assert.equal(document.querySelector('input[aria-label="实际票面金额"]').value,'');
    await act(async()=>document.querySelectorAll('[aria-label="识别票面选择"] button')[2].click());
    assert.match(document.querySelector('input[aria-label="自选购买时间"]').value,/18:31:43/);
    await confirm();await submit();assert.equal(posts.length,4);assert.equal(posts[3].purchasedAt,'2026-11-08T10:31:43.000Z');
    globalThis.__ticketPanels=['竞彩足球混合过关\n过关方式 单关 1倍 合计2元\n第1场周日001 比分\n(1:0)87.650元\n单倍注数:单关*1注;共1注\n26/11/08 18:32:00',globalThis.__ticketPanels[2]];
    await upload();
    const spLabel='第1场 1:0 SP',byLabel=s=>document.querySelector(`[aria-label="${s}"]`);
    assert.equal(byLabel(spLabel).value,'','ambiguous price stays empty');
    assert.ok(byLabel('第1场待核对'));
    const correction=byLabel('第1场赛事').closest('details');correction.open=false;
    await act(async()=>issueLink(/第 1 场.*成交 SP/).click());
    assert.equal(document.activeElement,byLabel(spLabel));
    assert.ok(issueLink(/第 1 场.*成交 SP/));
    await confirm();await submit();assert.equal(posts.length,4);
    await act(async()=>[...byLabel('第1场 1:0 候选 SP').querySelectorAll('button')].find(b=>b.textContent==='7.650').click());
    assert.equal(byLabel(spLabel).value,'7.650');
    await act(async()=>issueLink(/第 1 场.*票面核对/).click());
    assert.equal(document.activeElement,byLabel('已核对第1场票面'));
    assert.equal(!!issueLink(/第 1 场.*成交 SP/),false);
    const tickets=()=>document.querySelectorAll('[aria-label="识别票面选择"] button');
    await act(async()=>tickets()[1].click());await act(async()=>tickets()[0].click());assert.equal(Number(byLabel(spLabel).value),7.65,'correction stays with this physical ticket');
    await act(async()=>byLabel('已核对第1场票面').click());await confirm();await submit();assert.equal(posts.length,5);assert.equal(posts[4].plan.items[0].picks[0].odd,7.65);
    globalThis.__ticketPanels=['过关方式 单关 1倍 合计2元\n周日002 胜平负\n胜@1.400元\n第2611081期'];
    await upload();assert.equal(byLabel('自选购买时间').value,'');
    await input('自选销售日',date);await select('第1场赛事',`${date}|102`);
    await act(async()=>byLabel('仅记录购买日期').click());
    assert.equal(byLabel('实际购买日期').value,'','date-only purchase day must be explicitly supplied, never inherited from sales day');
    assert.ok(issueLink(/购买日期/));await confirm();await submit();assert.equal(posts.length,5);
    await input('实际购买日期',date);assert.equal(byLabel('确认票面信息').checked,false);
    assert.equal(!!issueLink(/购买日期/),false);await confirm();await submit();assert.equal(posts.length,6,document.querySelector('[role="alert"]')?.textContent+' / '+issues()?.textContent);
    assert.equal(posts[5].purchasedAt,date);assert.equal(posts[5].purchasedAtPrecision,'date');
    await render('manual',{initialRecord:posts[5]});
    assert.equal(byLabel('仅记录购买日期').checked,true);assert.equal(byLabel('实际购买日期').value,date);
    assert.equal(byLabel('自选购买时间'),null,'copy does not invent a timestamp');
    await confirm();await submit();assert.equal(posts.length,7);assert.equal(posts[6].purchasedAt,date);
    assert.equal(posts[6].purchasedAtPrecision,'date');assert.equal(posts[6].copiedFrom.purchasedAt,date);
    assert.equal(posts[6].copiedFrom.purchasedAtPrecision,'date');
  }finally{
    if(root){const {act}=await import('react');await act(async()=>root.unmount());}
    globalThis.fetch=originalFetch;URL.createObjectURL=originalURL;URL.revokeObjectURL=originalRevoke;delete globalThis.__ticketText;delete globalThis.__ticketPanels;
    for(const [key,value] of previous){if(value)Object.defineProperty(globalThis,key,value);else delete globalThis[key];}dom.window.close();
  }
});
