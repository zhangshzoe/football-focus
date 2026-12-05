"use client";
import {useCallback,useEffect,useRef,useState} from 'react';
import BasketballTicketForm from './BasketballTicketForm';
import TicketPhotoInput from '../components/FootballPhotoInput';
import {markets,options} from './ledger-draft.js';

type Data=Record<string,any>;
const api='/api/basketball/actual-purchases';
const currency=(v:unknown)=>typeof v==='number'&&Number.isFinite(v)?'¥'+v.toFixed(2):'—';
const status:Record<string,string>={won:'中奖',lost:'未中',pending:'待结算',conflict:'待核验',void:'取消 / 退款'};
const when=(v:string)=>new Date(v).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai',hour12:false});
const fmt=(n:number,ready:boolean)=>ready?currency(n):'—';
export default function BasketballLedger(){
 const [photoRequest,setPhotoRequest]=useState<{id:number;file:File}|null>(null),[savingTicket,setSavingTicket]=useState(false);
 const photoSequence=useRef(0);
 const [editing,setEditing]=useState<Data|null>(null),[updateMessage,setUpdateMessage]=useState('');
 const [rows,setRows]=useState<Data[]>([]),[ready,setReady]=useState(false),[loading,setLoading]=useState(true),[needsLogin,setNeedsLogin]=useState(false),[error,setError]=useState(''),[query,setQuery]=useState(''),[entry,setEntry]=useState(true),[removing,setRemoving]=useState('');
 const current=useRef<AbortController|null>(null);
 const load=useCallback(async()=>{current.current?.abort();const ctrl=new AbortController();current.current=ctrl;setLoading(true);setError('');
 try{const items:Data[]=[],seen=new Set<string>();let cursor='';do{const res=await fetch(api+(cursor?'?cursor='+encodeURIComponent(cursor):''),{cache:'no-store',signal:ctrl.signal});
 if(res.status===401){if(!ctrl.signal.aborted){setReady(false);setNeedsLogin(true);setRows([]);setEditing(null);}return;}const body=await res.json();if(!res.ok||!Array.isArray(body.records))throw Error(body.error||'台账读取失败，请重试。');items.push(...body.records);cursor=body.nextCursor||'';if(cursor&&seen.has(cursor))throw Error('台账分页异常，请重试。');seen.add(cursor);}while(cursor);
 if(!ctrl.signal.aborted){setRows(items);setReady(true);setNeedsLogin(false);}
 }catch(e){if(!ctrl.signal.aborted)setError(e instanceof Error?e.message:'台账读取失败。');}finally{if(!ctrl.signal.aborted)setLoading(false);}
 },[]);
 useEffect(()=>{void load();return()=>current.current?.abort();},[load]);
 const settled=rows.filter(r=>['won','lost','void'].includes(r.settlement?.status)&&Number.isFinite(r.settlement.actualReturn));
 const invested=rows.reduce((s,r)=>s+r.stake,0),returned=settled.reduce((s,r)=>s+r.settlement.actualReturn,0),net=returned-settled.reduce((s,r)=>s+r.stake,0);
 const list=rows.filter(r=>!query||r.source?.date===query).sort((a,b)=>b.purchasedAt.localeCompare(a.purchasedAt));
 async function remove(r:Data){if(removing||!window.confirm('确定删除这张篮球实购记录吗？删除后会从本账号的篮球统计中移除。'))return;setRemoving(r.id);setError('');
 try{const res=await fetch(api+'?id='+encodeURIComponent(r.id),{method:'DELETE'}),body=await res.json();if(!res.ok||!body.deleted)throw Error(body.error||'删除未完成。');await load();}catch(e){setError(e instanceof Error?e.message:'删除失败。');}finally{setRemoving('');}}
 return <main className="bl-page"><header className="bl-head"><div><span>竞彩篮球 · 账号私有</span><h1>篮球实购台账</h1><p>保存实际票面，按购买时的盘口和成交 SP 核对返还。</p></div><button aria-expanded={entry} onClick={()=>setEntry(v=>!v)}>{entry?'收起登记':'登记篮球票'}</button></header>
 <div className="bl-photo-intake"><TicketPhotoInput sport="basketball" disabled={savingTicket||!!editing} onFile={file=>{setEntry(true);setPhotoRequest({id:++photoSequence.current,file});}}/></div>
 {needsLogin&&<aside className="bl-notice">可在本机预览票面。要跨设备保存和查看私人记录，请先<a href="/signin-with-chatgpt?return_to=%2Fbasketball%2Factual-purchases" target="_top">登录当前账号</a>。登录前的草稿不会同步。</aside>}
 {error&&<p className="bl-notice" role="alert">{error}</p>}
 <div hidden={!entry||!!editing}><BasketballTicketForm active={entry&&!editing} ready={ready&&!loading} photoRequest={photoRequest} onLeavePhoto={()=>setPhotoRequest(null)} onSaving={setSavingTicket} onSaved={record=>{setRows(old=>[record,...old.filter(r=>r.id!==record.id)]);void load();}}/></div>
 <dl className="bl-stats"><div><dt>累计实购投入</dt><dd>{fmt(invested,ready)}</dd></div><div><dt>已结算返还</dt><dd>{fmt(returned,ready)}</dd></div><div><dt>已结算净收益</dt><dd>{fmt(net,ready)}</dd></div><div><dt>待结算 / 待核验</dt><dd>{ready?String(rows.filter(r=>!['won','lost','void'].includes(r.settlement?.status)).length)+' 笔':'—'}</dd></div></dl>
 <section className="bl-panel" aria-label="篮球购买明细"><div className="bl-title"><div><h2>购买明细</h2><p>列出实际投入。官方赛果尚未核验的场次保留待结算。</p></div><button type="button" disabled={loading} onClick={()=>void load()}>{loading?'读取中…':'刷新台账与赛果'}</button></div>
 <div className="bl-filter"><label>按竞彩销售日期查看<input aria-label="筛选购买明细日期" type="date" disabled={!!editing} value={query} onChange={e=>setQuery(e.target.value)}/></label>{query&&<button type="button" disabled={!!editing} onClick={()=>setQuery('')}>全部日期</button>}</div>
 {!loading&&ready&&!list.length&&<p className="bl-empty">{query?'该日期没有篮球实购记录。':'还没有篮球实购记录。可在上方导入第一张票。'}</p>}
 {updateMessage&&<p role="status" className="bl-notice">{updateMessage}</p>}
 {list.map(r=>{const s=r.settlement||{},st=s.status||'pending';return <details key={r.id} className="bl-record"><summary><span><b>{r.source?.date} · {r.passName}</b><small>{r.source?.batch} · {r.multiplier} 倍</small></span><strong>{currency(r.stake)}</strong><span className={'bl-status is-'+st}>{status[st]||'待核验'}</span></summary>
 <p>{r.source?.planTitle} · 购买于 {when(r.purchasedAt)}（北京时间）</p>{r.entryMode==='recommendation'&&<p>推荐来源 {r.source.date} {r.source.batch}，留档于 {when(r.source.capturedAt)}</p>}
 <p>结算返还 <b>{currency(s.actualReturn)}</b>　净收益 <b>{currency(s.profit)}</b></p>
 {r.legs.map((l:Data,i:number)=>{const settledLeg=s.legs?.[i];return <article key={i} className="bl-record-leg"><b>{l.matchNum} · {l.away}（客） vs {l.home}（主）</b><p>{(markets as Record<string,string>)[l.marketKey]} {l.marketKey==='hdc'?'主队盘口 '+l.line:l.marketKey==='hilo'?'总分 '+l.line:''}　{l.options.map((o:Data)=>(o.label||(options as Record<string,Record<string,string>>)[l.marketKey]?.[o.code]||o.code)+' @ '+o.odd).join(' / ')}</p><p>客 : 主　{Number.isFinite(settledLeg?.awayScore)&&Number.isFinite(settledLeg?.homeScore)?settledLeg.awayScore+' : '+settledLeg.homeScore:'待核验'}　{status[settledLeg?.status]||''}</p></article>;})}
 {r.note&&<p>备注　{r.note}</p>}
 {editing?.id===r.id?<BasketballTicketForm key={r.id} editing={editing} active={true} ready={ready&&!loading} onSaving={setSavingTicket} onCancel={()=>{setEditing(null);setUpdateMessage('已取消编辑，原票未改动。');}} onSaved={record=>{setRows(old=>old.map(x=>x.id===record.id?record:x));setEditing(null);setUpdateMessage('已更新原票，投入与结算已重新计算。');void load();}}/>:<div className="bl-filter"><button type="button" disabled={!ready||loading||savingTicket||!!editing||!!removing} onClick={()=>{setUpdateMessage('');setEditing(r);}}>编辑票单</button><button type="button" disabled={!!removing||!!editing||savingTicket} onClick={()=>void remove(r)}>删除误录</button></div>}</details>;})}
 </section></main>;
}

