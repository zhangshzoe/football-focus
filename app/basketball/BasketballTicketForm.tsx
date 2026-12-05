"use client";
import {useEffect,useRef,useState,type FormEvent} from 'react';
import BasketballTicketScan from './BasketballTicketScan';
import {markets,options,blankOption,blankLeg,chinaInput,fromScan,baseCost,passName,payloadLegs} from './ledger-draft.js';
import type {HistoryRecord} from './history-types';

type Data=Record<string,any>;
type Mode='screenshot'|'recommendation'|'manual';
const opts=options as Record<string,Record<string,string>>;
const names=markets as Record<string,string>;
const today=()=>chinaInput(new Date().toISOString());
export default function BasketballTicketForm({active,ready,onSaved,photoRequest,onSaving,onLeavePhoto,editing,onCancel}:{editing?:Data;onCancel?:()=>void;active:boolean,ready:boolean,onSaved:(record:Data)=>void,photoRequest?:{id:number;file:File}|null,onSaving?:(value:boolean)=>void,onLeavePhoto?:()=>void}){
 const [mode,setMode]=useState<Mode>(editing?.entryMode||'screenshot'),[scan,setScan]=useState<Data|null>(null),[scanBusy,setScanBusy]=useState(false);
 const [date,setDate]=useState<string>(editing?.source.date||''),[time,setTime]=useState(editing?chinaInput(editing.purchasedAt):''),[amount,setAmount]=useState(editing?String(editing.stake):''),[multiple,setMultiple]=useState(editing?String(editing.multiplier):''),[note,setNote]=useState<string>(editing?.note||'');
 const [legs,setLegs]=useState<Data[]>(()=>editing?editing.legs.map((l:Data)=>({...l,line:l.line??'',options:l.options.map((o:Data)=>({...o,odd:String(o.odd)}))})):[]),[history,setHistory]=useState<HistoryRecord[]>([]),[histError,setHistError]=useState(''),[histLoad,setHistLoad]=useState(false),[histTry,setHistTry]=useState(0);
 const [batch,setBatch]=useState(''),[plan,setPlan]=useState(''),[confirmed,setConfirmed]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(''),[message,setMessage]=useState('');
 const sending=useRef(false),request=useRef<{record:Data}|null>(null),seen=useRef(new WeakSet<object>()),[saved,setSaved]=useState(false);
 const edits=useRef(new WeakMap<object,Data>()),currentScan=useRef<Data|null>(null),currentDraft=useRef<Data>({});
 currentDraft.current={date,time,amount,multiple,note,legs,request:request.current};
 useEffect(()=>{onSaving?.(busy);return()=>onSaving?.(false);},[busy,onSaving]);
 useEffect(()=>{if(photoRequest){setMode('screenshot');setConfirmed(false);setError('');setMessage('');}},[photoRequest]);
 const batchRow=history.find(r=>r.recordId===batch),planRow=batchRow?.plans.find(p=>p.id===plan);
 useEffect(()=>{if(editing||mode!=='recommendation')return;const a=new AbortController();setHistError('');setHistLoad(true);
 (async()=>{try{const res=await fetch('/api/basketball/history',{cache:'no-store',signal:a.signal});if(!res.ok)throw Error();const body=await res.json();if(!Array.isArray(body.records))throw Error();if(!a.signal.aborted)setHistory(body.records.filter((r:HistoryRecord)=>r.plans.length).sort((a:HistoryRecord,b:HistoryRecord)=>b.capturedAt.localeCompare(a.capturedAt)));}catch{if(!a.signal.aborted)setHistError('暂时无法读取推荐批次。');}finally{if(!a.signal.aborted)setHistLoad(false);}})();return()=>a.abort();},[mode,histTry,editing]);
 function changed(){setConfirmed(false);setError('');setMessage('');request.current=null;}
 function reset(next:Mode){if(mode==='screenshot'&&next!=='screenshot')onLeavePhoto?.();if(currentScan.current)edits.current.set(currentScan.current,currentDraft.current);currentScan.current=null;changed();setSaved(false);setMode(next);setScan(null);setScanBusy(false);setBatch('');setPlan('');setTime(next==='screenshot'?'':today());setDate(next==='screenshot'?'':today().slice(0,10));setAmount('');setMultiple(next==='screenshot'?'':'1');setNote('');setLegs(next==='manual'?[blankLeg()]:[]);}
 function importScan(t:Data|null){
  if(t&&t.sport!=='basketball'){importScan(null);setError('请上传或选择竞彩篮球票，足球票不能存入篮球台账。');return;}
  if(currentScan.current)edits.current.set(currentScan.current,currentDraft.current);
  currentScan.current=t;changed();setScan(t);setSaved(!!t&&seen.current.has(t));const d=t?(edits.current.get(t)||fromScan(t)):null;
  setNote(d?.note||'');setDate(d?.date||'');setTime(d?.time||'');setAmount(d?.amount||'');setMultiple(d?.multiple||'');setLegs(d?.legs||[]);request.current=d?.request||null;
 }
 function pickPlan(id:string,b=batchRow){changed();setSaved(false);setPlan(id);const p=b?.plans.find(row=>row.id===id);setLegs(p?p.legs.map(l=>({...l,salesDate:b!.date,line:l.line??'',options:l.options.map(o=>({code:o.code,odd:String(o.odd)}))})):[]);setDate(b?.date||'');setMultiple('1');setAmount(p?String(p.baseStake):'');}
 function modify(n:number,patch:Data){changed();setLegs(prev=>prev.map((l,i)=>i===n?{...l,...patch}:l));}
 function editOption(n:number,k:number,patch:Data){modify(n,{options:legs[n].options.map((o:Data,i:number)=>i===k?{...o,...patch}:o)});}
 const base=baseCost(legs),expected=multiple?base*Number(multiple):null,locked=mode==='recommendation',pass=passName(legs.length);
 const passProblem=mode==='screenshot'&&!!scan&&(scan.unsupportedPass||scan.passType!==pass);
 const mismatch=expected!==null&&amount!==''&&expected!==Number(amount);
 const validDay=/^\d{4}-\d{2}-\d{2}$/.test(date)&&Number.isFinite(Date.parse(date))&&new Date(date).toISOString().slice(0,10)===date;
 const legProblems=legs.map((l,n)=>{
  const errors=[];
  if(!l.matchNum?.trim()||!l.away?.trim()||!l.home?.trim())errors.push('补齐场号、客队和主队');
  if(!opts[l.marketKey])errors.push('选择玩法');
  if(['hdc','hilo'].includes(l.marketKey)&&(!Number.isFinite(Number(l.line))||Math.abs(Number(l.line)%1)!==.5||l.marketKey==='hilo'&&Number(l.line)<=0))errors.push('核对票面半分盘口');
  if(!l.options?.length||l.options.some((o:Data)=>!opts[l.marketKey]?.[o.code]))errors.push('选择投注结果');
  if(l.options.some((o:Data)=>!Number.isFinite(Number(o.odd))||Number(o.odd)<=1||Number(o.odd)>100000))errors.push('填写有效成交 SP');
  if(new Set(l.options.map((o:Data)=>o.code)).size!==l.options.length)errors.push('移除重复选项');
  if(legs.some((a,i)=>i<n&&a.matchNum?.trim()===l.matchNum?.trim()))errors.push('同一张票不能重复比赛');
  return errors;
 });
 const problems=[...(!validDay?['竞彩销售日期']:[]),...(!time||!Number.isFinite(Date.parse(time+'+08:00'))?['购买时间']:[]),
  ...(!Number.isSafeInteger(Number(multiple))||Number(multiple)<1||Number(multiple)>1000000?['投注倍数须为正整数']:[]),
  ...(!amount||!Number.isFinite(Number(amount))||Number(amount)<=0?['票面金额']:[]),...(mismatch?['金额与注数、倍数不一致']:[]),
  ...(passProblem?['票面过关方式与当前场次不一致']:[]),...legProblems.flatMap((issues,n)=>issues.map(issue=>'第'+(n+1)+'场 '+issue))];
 async function submit(e:FormEvent){e.preventDefault();if(sending.current||!ready||!confirmed||scanBusy||saved)return;setError('');setMessage('');
  try{if(!legs.length||problems.length||(locked&&!editing&&!planRow))throw Error('请核对'+(problems.join('、')||'场次和推荐方案')+'。');
   const clean=payloadLegs(legs,date);if(clean.some((l:Data)=>!l.home||!l.away||!l.matchNum||!opts[l.marketKey]||!l.options.length||l.options.some((o:Data)=>!o.label||!(o.odd>1))||new Set(l.options.map((o:Data)=>o.code)).size!==l.options.length))throw Error('请补齐每场比赛的双方、选项和成交 SP，且同一场的选项不能重复。');
   if(editing&&!editing.version)throw Error('请先刷新台账，读取最新票面后再编辑。');
   if(!request.current){const iso=new Date(time+'+08:00').toISOString(),source=editing?editing.source:locked?{sourceId:batch,planId:plan,batch:batchRow!.slot==='1700'?'17:00':'21:00',capturedAt:batchRow!.capturedAt,date:batchRow!.date,planTitle:planRow!.title}:{sourceId:mode,batch:mode==='manual'?'自选录入':'截图录入',capturedAt:new Date().toISOString(),date,planTitle:'自选篮球票'};request.current={record:{id:editing?.id||crypto.randomUUID(),sport:'basketball',entryMode:mode,purchasedAt:iso,source,passName:pass,multiplier:Number(multiple),stake:Number(amount),legs:clean,note}};}
   sending.current=true;setBusy(true);const res=await fetch('/api/basketball/actual-purchases',{method:editing?'PATCH':'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(editing?{...request.current,version:editing.version}:request.current)}),body=await res.json();if(!res.ok||!body.record)throw Error(editing&&res.status===409?'这张票已在其他页面更新。当前修改仍保留，请先对照原值，再取消并刷新台账后重试。':body.error||'未确认保存成功，可重试同一笔。');
   if(scan)seen.current.add(scan);setSaved(true);setConfirmed(false);onSaved(body.record);setMessage('已保存到篮球实购台账。');
  }catch(e){setError(e instanceof Error?e.message:'保存失败，请重试。');}finally{sending.current=false;setBusy(false);}
 }
 return <section className="bl-panel">{editing?<header className="bl-title"><div><h2>编辑已保存的篮球票</h2><p>{editing.source.date} · {editing.source.batch} · {editing.source.planTitle}。保存后按新票面重新结算。</p></div><button type="button" disabled={busy} onClick={onCancel}>取消编辑</button></header>:<><h2>登记实购</h2><div className="bl-tabs" aria-label="篮球票录入方式">{([['screenshot','票面识别'],['recommendation','选择推荐批次'],['manual','手动录入']] as const).map(([k,s])=><button type="button" aria-pressed={mode===k} disabled={busy} key={k} onClick={()=>{if(k!==mode)reset(k);}}>{s}</button>)}</div></>}
 {!editing&&mode==='screenshot'&&<BasketballTicketScan disabled={busy||!active} photoRequest={photoRequest} onBusy={setScanBusy} onTicket={importScan}/>}
 {locked&&!editing&&<div className="bl-grid"><label>推荐批次<select disabled={busy||histLoad} value={batch} onChange={e=>{setBatch(e.target.value);pickPlan('',history.find(r=>r.recordId===e.target.value));}}><option value="">{histLoad?'正在读取批次…':'选择留档日期与时段'}</option>{history.map(r=><option key={r.recordId} value={r.recordId}>{r.date} · {r.slot==='1700'?'17:00':'21:00'}</option>)}</select></label>
 <label>推荐方案<select value={plan} disabled={!batch||busy} onChange={e=>pickPlan(e.target.value)}><option value="">选择方案</option>{batchRow?.plans.map(p=><option key={p.id} value={p.id}>{p.title}</option>)}</select></label>
 {histError&&<p role="alert">{histError} <button type="button" onClick={()=>setHistTry(n=>n+1)}>重新读取</button></p>}</div>}
 {!!legs.length&&<form className={mode==='screenshot'?'bl-draft-form':undefined} aria-label={editing?'编辑篮球实购记录':mode==='screenshot'?'篮球实购记录草稿':undefined} onSubmit={submit}><fieldset disabled={busy||scanBusy||saved}><legend>{editing?'核对修改后的票面':mode==='screenshot'?'篮球实购记录草稿':'核对投注内容'} · {pass}</legend>
 {!editing&&mode==='screenshot'&&<div className="bl-draft-head"><p>识别内容已填入下方，可直接修改。核对后保存到你的篮球台账。</p><strong>{saved?'已保存':problems.length?'待补齐 '+problems.length+' 项':'可确认保存'}</strong></div>}
 {(editing||mode==='screenshot')&&problems.length>0&&<p className="bl-draft-problems" aria-live="polite">待核对　{problems.join(' · ')}</p>}
 {legs.map((l,n)=><article key={n} className="bl-leg"><header><strong>第 {n+1} 场 · {l.matchNum||'编号待补'}</strong>{!locked&&legs.length>1&&<button type="button" onClick={()=>{changed();setLegs(legs.filter((_,i)=>i!==n));}}>移除此场</button>}</header>
 {mode==='screenshot'&&<p className="bl-draft-teams">{l.away||'客队待补'}（客） vs {l.home||'主队待补'}（主） · {names[l.marketKey]||'玩法待补'}</p>}
 {legProblems[n].length>0&&<p className="bl-field-problem">{legProblems[n].join(' · ')}</p>}
 <div className="bl-grid">{([['matchNum','竞彩编号','周五303'],['away','客队','客队名称'],['home','主队','主队名称']] as const).map(([k,label,ph])=><label key={k}>{label}<input aria-label={`第${n+1}场${label}`} value={l[k]||''} required readOnly={locked} placeholder={ph} onChange={e=>modify(n,{[k]:e.target.value})}/></label>)}
 <label>玩法<select aria-label={`第${n+1}场玩法`} value={l.marketKey} disabled={locked} required onChange={e=>modify(n,{marketKey:e.target.value,line:'',options:[blankOption()]})}><option value="">选择玩法</option>{Object.entries(names).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>
 {['hdc','hilo'].includes(l.marketKey)&&<label>{l.marketKey==='hdc'?'主队让分（让为负，受让为正）':'预设总分'}<input aria-label={`第${n+1}场票面盘口`} required type="number" step="0.5" value={l.line} onChange={e=>modify(n,{line:e.target.value})}/></label>}</div>
 {l.options.map((o:Data,k:number)=><div className="bl-pick" key={k}><label>投注选项<select aria-label={`第${n+1}场第${k+1}项投注选项`} required disabled={locked} value={o.code} onChange={e=>editOption(n,k,{code:e.target.value})}><option value="">选择结果</option>{Object.entries(opts[l.marketKey]||{}).map(([code,label])=><option key={code} value={code}>{label}</option>)}</select></label><label>成交 SP<input aria-label={`第${n+1}场第${k+1}项成交SP`} type="number" min="1.001" step="0.001" inputMode="decimal" value={o.odd} required onChange={e=>editOption(n,k,{odd:e.target.value})}/></label>{mode==='screenshot'&&o.oddCandidates?.length>0&&<div className="bl-sp-candidates"><span>对照原票选择 SP</span>{o.oddCandidates.map((value:number)=><button type="button" key={value} aria-pressed={Number(o.odd)===value} onClick={()=>editOption(n,k,{odd:String(value)})}>{Number(value).toFixed(3)}</button>)}</div>}{!locked&&l.options.length>1&&<button type="button" onClick={()=>modify(n,{options:l.options.filter((_:Data,i:number)=>i!==k)})}>移除选项</button>}</div>)}
 {!locked&&l.options.length<Object.keys(opts[l.marketKey]||{}).length&&<button type="button" onClick={()=>modify(n,{options:[...l.options,blankOption()]})}>添加选项</button>}</article>)}
 {!locked&&legs.length<8&&<button type="button" onClick={()=>{changed();setLegs(a=>[...a,blankLeg()]);}}>添加一场比赛</button>}
 <div className="bl-grid bl-ticket-fields"><label>竞彩销售日期<input aria-label="篮球竞彩销售日期" type="date" required value={date} readOnly={locked||!!editing} onChange={e=>{changed();setDate(e.target.value);}}/></label><label>购买时间（北京时间）<input aria-label="篮球购买时间" type="datetime-local" step="1" required value={time} onChange={e=>{changed();setTime(e.target.value);}}/></label>
 <label>投注倍数<input aria-label="篮球投注倍数" type="number" min="1" step="1" required value={multiple} onChange={e=>{changed();setMultiple(e.target.value);if(mode!=='screenshot'&&!editing)setAmount(e.target.value?String(base*Number(e.target.value)):'');}}/></label><label>实际票面金额（元）<input aria-label="篮球票面金额" type="number" min="2" step="0.01" required value={amount} onChange={e=>{changed();setAmount(e.target.value);}}/></label><label>备注（选填）<input value={note} maxLength={500} onChange={e=>{changed();setNote(e.target.value);}}/></label></div>
 <p>{base/2} 注 × 2 元 × {multiple||'—'} 倍，计算金额 {expected===null?'待填写':'¥'+expected.toFixed(2)}。</p>
 {mismatch&&<p role="alert">计算金额与票面不符，请核对注数、倍数和金额。</p>}{passProblem&&<p role="alert">过关方式或场次数未核对一致，请核对识别原文后重新解析。本页支持单关及 N 串 1。</p>}
 <label className="bl-confirm"><input aria-label="确认篮球票面信息" type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/>我已核对场次、玩法、盘口、选项、成交 SP、倍数及金额。</label>
 {!ready&&<p className="bl-notice">草稿可先在本页修改，登录并读取账号后才能保存。</p>}
 <button type="submit" className="bl-primary" disabled={!ready||!confirmed||saved||problems.length>0}>{busy?'保存中…':editing?'保存修改':'确认并保存实购'}</button></fieldset></form>}
 {error&&<p role="alert">{error}</p>}{message&&<p role="status">{message}</p>}{saved&&!editing&&<p>此票已保存。{mode==='screenshot'?'可选择另一张候选票或导入新照片。':<button onClick={()=>reset(mode)} type="button">登记下一张</button>}</p>}
 </section>;
}

