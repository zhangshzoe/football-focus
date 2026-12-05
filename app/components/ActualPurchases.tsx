"use client";

import {useCallback, useEffect, useMemo, useRef, useState} from "react";
import {readBrowserData} from "../browser-storage";
import {PURCHASE_PLAN_STORAGE_KEY} from "../purchase-plan-engine.js";
import {collectPurchaseSources, sourceForPurchase, loadActualPurchaseResults} from "../actual-purchase-sources.js";
import {validateActualPurchase, settleActualPurchase} from "../actual-purchases.js";
import {purchaseTimeLabel,purchaseTimeSortKey} from "../purchase-time.js";
import {MARKET_META} from "../purchase-plan-engine.js";
import ManualPurchaseEntry from "./ManualPurchaseEntry";
import PurchaseSaveIssues from "./PurchaseSaveIssues.js";
import FootballPhotoInput from "./FootballPhotoInput";

type Data = Record<string, any>;
const time = (value: string) => Number.isFinite(Date.parse(value)) ? new Date(value).toLocaleString("zh-CN", {timeZone:"Asia/Shanghai",hour12:false}) : "未记录";
const localTime = () => new Date(Date.now()+8*3600000).toISOString().slice(0,16);
const money = (value: number | null) => value === null ? "待结算" : `¥${value.toLocaleString("zh-CN",{minimumFractionDigits:2,maximumFractionDigits:2})}`;
const copies = (plan: Data | null) => plan?.items?.reduce((n:number,item:Data)=>n*(item.picks?.length || 1),1) || 0;
const picks = (item: Data) => item.picks?.length ? item.picks : [{pick:item.pick,odd:item.odd}];
const passLabel = (plan:Data) => plan.items.length === 1 ? "单关" : `${plan.items.length}串1`;
const marketLabel = (item:Data) => item.marketName || (MARKET_META as Data)[item.market]?.name || item.market;
const planMarkets = (plan:Data) => [...new Set(plan.items.map(marketLabel))].join(" / ");
const selectionLabel = (plan:Data) => plan.items.some((item:Data)=>picks(item).length>1) ? "复式多选" : "每场单选";
const clonePlan = (plan:Data) => ({...structuredClone(plan),items:plan.items.map((item:Data)=>({...structuredClone(item),picks:structuredClone(picks(item))}))});
const batch = (source:Data) => `${source.batch === "current" ? "其他批次" : source.batch}${source.sourceKind === "manual" ? " · 已保存试算" : source.sourceKind === "local" ? " · 本机推荐" : ""}`;
const statusLabels:Record<string,string> = {won:"中奖",corrected_won:"中奖 · 已订正",void_won:"中奖 · 含无效场",lost:"未中奖",corrected_lost:"未中奖 · 已订正",void_lost:"未中奖",refunded:"退回本金",pending:"待赛 / 待结算",awaiting_result:"赛果待补",field_pending:"赛果字段待补",postponed:"延期 · 待结算",void:"取消规则待确认"};
const winning = (status:string) => ["won","corrected_won","void_won"].includes(status);
const oddsRange = (plan:Data) => {
  const low=plan.items.reduce((n:number,item:Data)=>n*Math.min(...picks(item).map((p:Data)=>Number(p.odd))),1);
  const high=plan.items.reduce((n:number,item:Data)=>n*Math.max(...picks(item).map((p:Data)=>Number(p.odd))),1);
  return Number.isFinite(low) && low>0 && Number.isFinite(high) ? low===high ? low.toFixed(3) : `${low.toFixed(3)}～${high.toFixed(3)}` : "—";
};
async function json(url:string, options:RequestInit={}) {
  const timeout=new AbortController(),cancel=()=>timeout.abort();
  options.signal?.addEventListener("abort",cancel,{once:true});
  if(options.signal?.aborted)timeout.abort();
  const timer=setTimeout(()=>timeout.abort(),45000);
  try {
    const response=await fetch(url,{cache:"no-store",...options,signal:timeout.signal});
    const body=await response.json();
    if(!response.ok)throw new Error(body.error || `读取失败（${response.status}）`);
    return body;
  } catch(error){if(timeout.signal.aborted && !options.signal?.aborted)throw new Error("请求超时，请稍后重试");throw error;}
  finally{clearTimeout(timer);options.signal?.removeEventListener("abort",cancel);}
}
async function loadRecords(signal:AbortSignal) {
  const records:Data[]=[], seen=new Set<string>(); let cursor="";
  do {
    const body=await json(`/api/actual-purchases${cursor?`?cursor=${encodeURIComponent(cursor)}`:""}`,{signal});
    if(!Array.isArray(body.records))throw new Error("实购台账返回格式无效");
    records.push(...body.records); cursor=body.nextCursor || "";
    if(cursor && seen.has(cursor))throw new Error("台账分页异常，请重新读取");
    seen.add(cursor);
  } while(cursor);
  return records;
}

export default function ActualPurchases() {
  const [sources,setSources]=useState<Data[]>([]),[records,setRecords]=useState<Data[]>([]),[results,setResults]=useState<Data[]>([]);
  const [pendingIds,setPendingIds]=useState<string[]>([]),[loading,setLoading]=useState(true),[ready,setReady]=useState(false);
  const [loadError,setLoadError]=useState(""),[notices,setNotices]=useState<string[]>([]),[loadedAt,setLoadedAt]=useState("");
  const [day,setDay]=useState(""),[sourceId,setSourceId]=useState(""),[key,setKey]=useState(""),[draft,setDraft]=useState<Data|null>(null);
  const [multiplier,setMultiplier]=useState("1"),[purchasedAt,setPurchasedAt]=useState(localTime),[note,setNote]=useState("");
  const [saving,setSaving]=useState(false),[formError,setFormError]=useState(""),[message,setMessage]=useState("");
  const [removing,setRemoving]=useState(""),[confirmDelete,setConfirmDelete]=useState(""),[filter,setFilter]=useState("all");
  const [entryMode,setEntryMode]=useState<"recommendation"|"manual"|"screenshot">("recommendation"),[childBusy,setChildBusy]=useState(false),[acknowledging,setAcknowledging]=useState("");
  const [copyDraft,setCopyDraft]=useState<{token:string;record:Data}|null>(null);
  const [entryOpen,setEntryOpen]=useState(false),[search,setSearch]=useState("");
  const [photoRequest,setPhotoRequest]=useState<{id:number;file:File}|null>(null),[childSaving,setChildSaving]=useState(false);
  const photoSequence=useRef(0);
  const initialViewApplied=useRef(false);
  const controller=useRef<AbortController|null>(null),draftId=useRef(""),savingRef=useRef(false),selectionApplied=useRef(false),resultCache=useRef<Data[]>([]);
  useEffect(()=>{resultCache.current=results;},[results]);
  const load=useCallback(async (refresh=false) => {
    controller.current?.abort(); const active=new AbortController();controller.current=active;
    setLoading(true);setLoadError("");
    try {
      const settlementNotes:string[]=[];
      if(refresh){
        try {
          let cursor="";let pages=0;
          do {
            const update=await json("/api/actual-purchases/settle",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(cursor?{cursor}:{}),signal:active.signal});
            if(update.failedDates?.length)settlementNotes.push("部分赛果源暂不可用，已保留原结算结果。");
            if(update.deferred)settlementNotes.push("部分历史赛果待后续核验，请稍后刷新或等待定时核验。");
            cursor=update.nextCursor || "";pages++;
          }while(cursor && pages<4);
          if(cursor)settlementNotes.push("本次已完成部分记录核验，剩余记录将在下一次继续。");
        }catch(reason){if(active.signal.aborted)return;settlementNotes.push(reason instanceof Error?reason.message:"后台赛果核验暂不可用");}
      }
      const responses=await Promise.allSettled([
        loadRecords(active.signal),json("/api/prediction-snapshots?view=recommendations",{signal:active.signal}),
        json("/api/purchase-trials",{signal:active.signal}),readBrowserData<Data[]>(PURCHASE_PLAN_STORAGE_KEY,[]),
      ]);
      if(active.signal.aborted)return;
      const notes:string[]=[...new Set(settlementNotes)];
      const account=responses[0];
      if(account.status === "fulfilled"){setRecords(account.value);setReady(true);if(!initialViewApplied.current){setEntryOpen(!account.value.length || new URLSearchParams(window.location.search).has("source"));initialViewApplied.current=true;}}
      else {setLoadError(account.reason?.message || "账号记录读取失败");setReady(false);setRecords([]);setResults([]);setSources([]);setCopyDraft(null);}
      const archive=responses[1].status === "fulfilled" ? responses[1].value : null;
      if(!archive)notes.push("原始推荐暂未读取成功，已保存的实购仍可查看。");
      if(responses[2].status === "rejected")notes.push("账号内保存的推荐试算暂不可用。");
      if(responses[3].status === "rejected")notes.push("本机推荐暂不可用。");
      if(archive || responses[2].status === "fulfilled" || responses[3].status === "fulfilled")setSources(collectPurchaseSources({archive:archive || {},trials:responses[2].status === "fulfilled" ? responses[2].value.trials : [],locals:responses[3].status === "fulfilled" ? responses[3].value : []}));
      if(archive?.persistenceError)notes.push(`推荐存储读取受限：${archive.persistenceError}`);
      const blocked=Array.isArray(archive?.resultIdentityPendingIds) ? archive.resultIdentityPendingIds.map(String) : [];
      if(archive)setPendingIds(blocked);
      if(account.status === "fulfilled"){
        const cached=[...(Object.values(archive?.resultCache || {}) as Data[]),...resultCache.current].filter(row=>!blocked.includes(String(row.officialMatchId || row.matchId || "")));
        const fresh=await loadActualPurchaseResults(account.value,cached,{refresh,signal:active.signal});
        if(active.signal.aborted)return;
        setResults(fresh.results);
        if(fresh.failedDates.length)notes.push(`${fresh.failedDates.length} 个比赛日的赛果暂未刷新成功；保留已有赛果，缺失部分待结算。`);
      }
      if(!active.signal.aborted){setNotices(notes);setLoadedAt(new Date().toISOString());}
    } catch(error){if(!active.signal.aborted)setLoadError(error instanceof Error ? error.message : "读取失败");}
    finally {if(!active.signal.aborted)setLoading(false);}
  },[]);
  useEffect(()=>{void load();return()=>controller.current?.abort();},[load]);
  useEffect(()=>{
    if(!sources.length || selectionApplied.current)return;
    selectionApplied.current=true;
    const query=new URLSearchParams(window.location.search);
    const selected=sources.find(row=>row.sourceId === query.get("source") && row.plan.id === query.get("plan"));
    setDay(selected?.planSet.date || sources[0].planSet.date);
    if(selected){setSourceId(selected.sourceId);setKey(selected.key);setDraft(clonePlan(selected.plan));draftId.current=crypto.randomUUID();}
    else if(query.has("source"))setFormError("该推荐批次暂未读取到，请按销售日重新选择。");
  },[sources]);
  const dates=[...new Set(sources.map(row=>row.planSet.date))].sort().reverse();
  const batches=[...new Map(sources.filter(row=>row.planSet.date===day).map(row=>[row.sourceId,row])).values()];
  const plans=sources.filter(row=>row.planSet.date===day && row.sourceId===sourceId);
  const selected=sources.find(row=>row.key===key);
  const count=copies(draft), stake=count*2*Number(multiplier);
  const recommendationIssues:{label:string,target:string}[]=[];
  if(draft && selected){
    if(loading || !ready)recommendationIssues.push({label:loading?"正在读取账号台账，请稍候":"账号台账尚未读取，请检查登录状态",target:"purchase-ledger-sync"});
    draft.items.forEach((leg:Data,i:number)=>picks(leg).forEach((selection:Data,j:number)=>{
      const odd=Number(selection.odd);
      if(!Number.isFinite(odd) || odd<1)recommendationIssues.push({label:`第 ${i+1} 场 ${leg.matchId || ""} · ${selection.pick} 的成交 SP 须为有效数字且至少为 1`,target:`recommended-sp-${i}-${j}`});
    }));
    if(!purchasedAt)recommendationIssues.push({label:"请填写实际购买时间",target:"recommended-time"});
    if(!Number.isSafeInteger(Number(multiplier)) || Number(multiplier)<1 || !Number.isSafeInteger(stake*100))recommendationIssues.push({label:"请核对实际投注倍数并填写有效正整数",target:"recommended-multiplier"});
  }
  function choose(value:string) {
    const row=sources.find(item=>item.key===value);
    setKey(value);setDraft(row?clonePlan(row.plan):null);setMultiplier("1");setFormError("");setMessage("");draftId.current=crypto.randomUUID();
  }
  async function save(event:React.FormEvent) {
    event.preventDefault();if(!selected || !draft || savingRef.current || !ready || recommendationIssues.length)return;
    setFormError("");setMessage("");
    try {
      const record=validateActualPurchase({id:draftId.current,purchasedAt:new Date(`${purchasedAt}:00+08:00`).toISOString(),note,
        source:sourceForPurchase(selected),originalPlan:selected.plan,plan:draft,multiplier:Number(multiplier),stake});
      savingRef.current=true;setSaving(true);
      const body=await json("/api/actual-purchases",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({record})});
      if(!body.record)throw new Error("保存结果未确认，请重试；同一记录不会重复入账。");
      setRecords(previous=>[body.record,...previous.filter(item=>item.id!==body.record.id)]);
      setMessage("实购记录已保存到当前账号。");setDraft(null);setKey("");setNote("");setEntryOpen(false);draftId.current="";
      const fresh=await loadActualPurchaseResults([body.record],results);
      setResults(fresh.results);
      if(fresh.failedDates.length)setMessage("实购记录已保存；部分赛果暂不可用，可稍后点击刷新核验。");
    } catch(error){setFormError(error instanceof Error ? error.message : "保存失败，请重试");}
    finally {savingRef.current=false;setSaving(false);}
  }
  async function remove(id:string) {
    setRemoving(id);setFormError("");
    try{await json(`/api/actual-purchases?id=${encodeURIComponent(id)}`,{method:"DELETE"});setRecords(previous=>previous.filter(record=>record.id!==id));setConfirmDelete("");setMessage("误录记录已移出台账。");}
    catch(error){setFormError(error instanceof Error?error.message:"删除失败");}finally{setRemoving("");}
  }
  async function acknowledge(record:Data){
    setAcknowledging(record.id);
    try{
      const version=record.settlement.version;
      const body=await json("/api/actual-purchases/ack",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({id:record.id,version})});
      if(body.acknowledged)setRecords(previous=>previous.map(row=>row.id===record.id && row.settlement?.version===version?{...row,settlement:{...row.settlement,unread:false}}:row));
    }catch(reason){setFormError(reason instanceof Error?reason.message:"标记已读失败");}finally{setAcknowledging("");}
  }
  function copyRecord(record:Data){
    if(!ready || loading || saving || childBusy)return;
    setPhotoRequest(null);
    setCopyDraft({token:crypto.randomUUID(),record:structuredClone(record)});setEntryOpen(true);setEntryMode("manual");setFormError("");setMessage("");setConfirmDelete("");
  }
  useEffect(()=>{if(copyDraft){const heading=document.getElementById("actual-entry");heading?.scrollIntoView?.({behavior:"smooth",block:"start"});heading?.focus();}},[copyDraft]);
  const settled=useMemo(()=>records.map(record=>{
    try{
      return {record,settlement:record.settlement || settleActualPurchase(record,results,{pendingIds})};
    }catch{return {record,settlement:{...record.plan,status:"field_pending",stake:record.stake,actualReturn:null,profit:null}};}
  }).sort((a,b)=>purchaseTimeSortKey(b.record).localeCompare(purchaseTimeSortKey(a.record))),[records,results,pendingIds]);
  const settledRows=settled.filter(row=>row.settlement.actualReturn!==null);
  const invested=records.reduce((sum,row)=>sum+row.stake,0);
  const returned=settledRows.reduce((sum,row)=>sum+row.settlement.actualReturn,0);
  const profit=settledRows.reduce((sum,row)=>sum+row.settlement.profit,0);
  const visible=settled.filter(row=>filter==="all" || (filter==="pending" ? row.settlement.actualReturn===null : filter==="won" ? winning(row.settlement.status) : row.settlement.status.includes("lost"))).filter(({record})=>{
    const text=[record.source.date,record.source.planTitle,batch(record.source),record.note,passLabel(record.plan),...record.plan.items.flatMap((item:Data)=>[item.home,item.away,item.matchId,marketLabel(item)])].join(" ").toLowerCase();
    return search.trim().toLowerCase().split(/\s+/).every(term=>text.includes(term));
  });
  const unread=settled.filter(row=>row.record.settlement?.unread);
  const reviewingPhoto=entryMode==="screenshot" && entryOpen && !!photoRequest;
  const overview=<>
    <div className="actual-summary" aria-label="实购汇总"><div><span>实际投入 · {records.length} 笔</span><strong>{ready?money(invested):"—"}</strong></div><div><span>已结算返还</span><strong>{ready?money(returned):"—"}</strong></div><div><span>已结算净收益</span><strong className={profit>0?"actual-win":""}>{ready?money(profit):"—"}</strong></div><div><span>待结算</span><strong>{ready?`${records.length-settledRows.length} 笔`:"—"}</strong></div></div>
    <div className="actual-sync" id="purchase-ledger-sync" tabIndex={-1}><span>{loadedAt?`读取时间：${time(loadedAt)}`:"正在读取账号数据…"}</span><button type="button" disabled={loading || saving || childBusy || !!removing} onClick={()=>void load(true)}>{loading?"正在读取…":"刷新记录与赛果"}</button></div>
    {unread.length>0 && <div className="actual-settlement-notice" role="status"><strong>有 {unread.length} 笔新结算 / 赛果更新</strong><span>其中 {unread.filter(row=>winning(row.settlement.status)).length} 笔中奖，详情见下方购买记录。</span></div>}
    {loadError && <p className="actual-error" role="alert">{loadError} 请使用已登录的网站账号后重试。</p>}
    {notices.map(text=><p className="actual-notice" key={text}>{text}</p>)}
  </>;
  return <div className="actual-page">
    <header className="actual-intro"><div><span>真实购买 · 账号私有</span><h1>实购台账</h1><p>从推荐、自选场次或彩票截图登记购买，锁定票面并核对赛果。</p></div><a href="/recommendations">查看今日推荐</a></header>
    <FootballPhotoInput disabled={saving||childSaving} onFile={file=>{
      initialViewApplied.current=true;setCopyDraft(null);setFormError("");setMessage("");setEntryOpen(true);setEntryMode("screenshot");setPhotoRequest({id:++photoSequence.current,file});
    }}/>
    {!reviewingPhoto && overview}
    <section className={`actual-panel${entryOpen?"":" actual-panel-collapsed"}`} aria-labelledby="actual-entry"><header><div><h2 id="actual-entry" tabIndex={-1}>{copyDraft?"复制并编辑购买记录":reviewingPhoto?"核对票面并入账":"登记实际购买"}</h2><p>{reviewingPhoto?"草稿只在当前页面编辑，确认保存后才计入账号。":entryOpen?"选择场次与过关方式，核对票面后保存。":"从推荐、手动选场或彩票截图登记；已保存记录可复制后微调。"}</p></div><button type="button" className={entryOpen?"":"actual-primary"} aria-expanded={entryOpen} aria-controls="actual-entry-body" onClick={()=>{initialViewApplied.current=true;setEntryOpen(value=>!value);}}>{entryOpen?"收起录入":"＋ 新增购买"}</button></header>
      <div id="actual-entry-body" hidden={!entryOpen}>
      <div className="actual-entry-modes" role="group" aria-label="实购录入方式">{([["recommendation","选择推荐批次"],["manual","手动选择场次"],["screenshot","彩票截图识别"]] as const).map(([value,label])=><button key={value} type="button" aria-pressed={entryMode===value} disabled={saving || childBusy} onClick={()=>{initialViewApplied.current=true;if(value!==entryMode)setPhotoRequest(null);setCopyDraft(null);setEntryMode(value);}}>{label}</button>)}</div>
      {entryMode!=="recommendation" ? <ManualPurchaseEntry key={copyDraft?.token || entryMode} mode={entryMode} photoRequest={entryMode==="screenshot"?photoRequest:undefined} onSaving={setChildSaving} initialRecord={copyDraft?.record} onCancelCopy={()=>setCopyDraft(null)} sources={sources} enabled={ready && !loading} onBusy={setChildBusy} onSaved={record=>{setRecords(previous=>[record,...previous.filter(row=>row.id!==record.id)]);if(copyDraft){setCopyDraft(null);setChildBusy(false);setEntryOpen(false);setMessage("已另存为一笔新实购记录，原记录保持不变。");}}}/> : <form onSubmit={event=>void save(event)}><fieldset disabled={saving || loading || !ready}>
        <div className="actual-form-grid"><label>推荐销售日<select aria-label="推荐销售日" value={day} onChange={event=>{setDay(event.target.value);setSourceId("");choose("");}}><option value="">请选择日期</option>{dates.map(date=><option key={date}>{date}</option>)}</select></label>
          <label>推荐来源批次<select aria-label="推荐来源批次" value={sourceId} onChange={event=>{setSourceId(event.target.value);choose("");}}><option value="">请选择批次</option>{batches.map(row=><option key={row.sourceId} value={row.sourceId}>{batch(sourceForPurchase(row))} · {time(row.capturedAt)} · {row.sourceId.slice(-8)}</option>)}</select></label>
          <label>购买组合<select aria-label="购买组合" value={key} onChange={event=>choose(event.target.value)}><option value="">请选择推荐组合</option>{plans.map(row=><option key={row.key} value={row.key}>{sourceForPurchase(row).planTitle}</option>)}</select></label></div>
        {!sources.length && !loading && <p className="actual-empty">暂无可选推荐。请先在今日推荐或特别关注中保存推荐批次。</p>}
        {draft && selected && <>
          <div className="actual-ticket-summary" aria-label="推荐票面汇总"><div><span>过关方式</span><strong>{passLabel(draft)}</strong><small>{draft.items.length} 场比赛 · 每注包含全部场次</small></div><div><span>投注玩法</span><b>{planMarkets(draft)}</b><small>{selectionLabel(draft)} · 单倍 {count} 注</small></div><div><span>本次投入</span><strong>{Number.isFinite(stake)?money(stake):"—"}</strong><small>{count} 注 × ¥2 × {multiplier || "—"} 倍</small></div></div>
          <div className="actual-source"><b>{sourceForPurchase(selected).planTitle}</b><span>{selected.planSet.date} · {batch(sourceForPurchase(selected))} · 实际生成 {time(selected.planSet.generatedAt || selected.capturedAt)}</span><small>来源编号：{selected.sourceId}</small></div>
          <div className="actual-purchase-legs">{draft.items.map((item:Data,index:number)=><div className="actual-leg" key={item.officialMatchId || index}><div><small>{item.matchId} · {item.league} · {time(item.kickoffAt)}</small><b>{item.home} <em>vs</em> {item.away}</b><span>{item.marketName || item.market}{item.market==="hhad" ? `（让球 ${item.handicap ?? "见原始推荐"}）` : ""}</span></div><div className="actual-odds">{picks(item).map((pick:Data,pickIndex:number)=><label key={pick.pick}>{pick.pick} · 成交 SP<input aria-label={`${item.home} ${pick.pick} 成交赔率`} id={`recommended-sp-${index}-${pickIndex}`} type="number" min="1" step="any" required value={pick.odd} onChange={event=>setDraft(previous=>previous?{...previous,items:previous.items.map((leg:Data,i:number)=>i!==index?leg:{...leg,picks:leg.picks.map((selection:Data,j:number)=>j!==pickIndex?selection:{...selection,odd:event.target.value===""?"":Number(event.target.value)})})}:null)}/><small>推荐 @{picks(selected.plan.items[index])[pickIndex].odd}</small></label>)}</div></div>)}</div>
          <div className="actual-form-grid actual-amounts"><label>购买时间（北京时间）<input id="recommended-time" aria-label="购买时间" type="datetime-local" required value={purchasedAt} onChange={event=>setPurchasedAt(event.target.value)}/></label><label>实际投注倍数<input id="recommended-multiplier" aria-label="实际投注倍数" type="number" min="1" step="1" required value={multiplier} onChange={event=>setMultiplier(event.target.value)}/></label><div className="actual-stake"><span>购买金额</span><strong>{Number.isFinite(stake)?money(stake):"—"}</strong><small>{count} 注 × ¥2 × {multiplier || "—"} 倍</small></div></div>
          <p className="actual-caption">单注成交组合赔率：{oddsRange(draft)}。多选组合按各注的命中赔率分别结算。</p>
          <label className="actual-note">备注（选填）<input aria-label="购买备注" maxLength={1000} value={note} onChange={event=>setNote(event.target.value)} placeholder="例如票号、购买渠道，便于核对"/></label>
          <div className="actual-submit">{recommendationIssues.length?<PurchaseSaveIssues issues={recommendationIssues}/>:<span>购买场次和选项沿用所选推荐，请按实际票面核对成交 SP。</span>}<button type="submit" className="actual-primary" disabled={saving || recommendationIssues.length>0}>{saving?"正在保存…":"保存实购记录"}</button></div>
        </>}
      </fieldset></form>}
      </div>
    </section>
    {formError && <p className="actual-error" role="alert">{formError}</p>}{message && <p className="actual-success" role="status">{message}</p>}
    {reviewingPhoto && overview}
    <section className="actual-ledger" aria-labelledby="actual-history"><header><div><h2 id="actual-history">购买记录 <span className="actual-count">{visible.length} 笔</span></h2><p>最新购买在前 · 复制并编辑后另存为新记录</p></div><div className="actual-filters"><label>查找记录<input aria-label="查找购买记录" type="search" value={search} placeholder="球队、日期、串关或来源" onChange={event=>setSearch(event.target.value)}/></label><label>结算状态<select aria-label="结算状态" value={filter} onChange={event=>setFilter(event.target.value)}><option value="all">全部记录</option><option value="pending">待结算</option><option value="won">中奖</option><option value="lost">未中奖</option></select></label></div></header>
      {!visible.length && <div className="actual-empty">{loading?"正在读取实购记录…":!ready?"登录并成功读取账号记录后可查看台账。":records.length?"此筛选下暂无记录。":"尚未登记真实购买，推荐不会自动转为实购记录。"}</div>}
      {visible.map(({record,settlement})=><article className="actual-record" key={record.id} data-record-id={record.id}><header><div className="actual-record-heading"><div className="actual-record-kicker"><span className="actual-pass">{passLabel(record.plan)}</span><span>{selectionLabel(record.plan)} · {record.plan.items.length} 场 · 单倍 {copies(record.plan)} 注</span></div><h3>{planMarkets(record.plan)}</h3><small>购买于 {purchaseTimeLabel(record)}</small></div><div className="actual-record-state"><strong className={`actual-status ${winning(settlement.status)?"actual-win":settlement.actualReturn===null?"actual-pending":"actual-result"}`}>{statusLabels[settlement.status] || "待核验"}</strong><button className="actual-copy" type="button" disabled={loading || saving || childBusy || !!removing || !ready} onClick={()=>copyRecord(record)}>复制并编辑</button></div></header>
        <div className="actual-record-values"><div><span>购买金额</span><b>{money(record.stake)}</b></div><div><span>实际倍数</span><b>{record.multiplier} 倍</b></div><div><span>按成交赔率返还</span><b className={winning(settlement.status)?"actual-win":""}>{money(settlement.actualReturn)}</b></div><div><span>净收益</span><b className={settlement.profit>0?"actual-win":""}>{money(settlement.profit)}</b></div></div>
        <div className="actual-record-source"><span>{["manual","screenshot"].includes(record.entryMode)?"录入来源":"推荐来源"}</span><b>{record.source.planTitle}</b><span>{record.source.date} · {batch(record.source)}</span>{record.copiedFrom && <span className="actual-copy-origin">由已保存记录复制 · 原始来源：{record.copiedFrom.source.date} · {batch(record.copiedFrom.source)} · {record.copiedFrom.source.planTitle}</span>}</div>
        {record.settlement?.unread && <div className="actual-record-unread"><span>{winning(settlement.status)?"这笔购买已中奖，请核对返奖。":"这笔购买的赛果 / 结算已更新。"}</span><button type="button" disabled={!!acknowledging} onClick={()=>void acknowledge(record)}>{acknowledging===record.id?"正在标记…":"已查看"}</button></div>}
        <div className="actual-match-table"><div className="actual-match-labels" aria-hidden="true"><span>比赛</span><span>所选结果 / 成交 SP</span><span>最终赛果</span></div>{settlement.items.map((item:Data,index:number)=><div className="actual-match-row" key={index}><div className="actual-match-teams"><small><span className="actual-leg-number">{index+1}</span>{item.matchId || item.officialMatchId} · {item.league}</small><b>{item.home} <em>vs</em> {item.away}</b><small>{time(item.kickoffAt)}</small></div><div className="actual-match-picks"><span>{marketLabel(item)}{item.market==="hhad"?`（主队${Number(item.handicap)>0?"受让":"让"}${Math.abs(Number(item.handicap))}球）`:""}</span><div>{picks(item).map((pick:Data)=><b className="actual-pick-chip" key={pick.pick}>{pick.pick}<span>@ {pick.odd}</span></b>)}</div></div><div className={`actual-match-outcome${item.result==="命中"?" actual-win":""}`}><span className="actual-mobile-label">赛果</span><b>{item.finalScore || "—"}</b><span>{item.actual || "待结算"} · {item.result || "待结算"}</span></div></div>)}</div>
        {record.note && <p className="actual-record-note"><b>备注</b> {record.note}</p>}
        <details className="actual-record-detail"><summary>来源、赔率与票面详情</summary><p>过关方式：{passLabel(record.plan)} · {selectionLabel(record.plan)} · {copies(record.plan)} 注 × ¥2 × {record.multiplier} 倍 = {money(record.stake)}</p><p>来源生成时间：{time(record.source.capturedAt)}{record.settlement?.checkedAt && ` · 赛果核验：${time(record.settlement.checkedAt)}`}</p>{record.copiedFrom && <p>原始来源时间：{time(record.copiedFrom.source.capturedAt)}</p>}<p>来源编号：{record.source.sourceId}</p><p>单注成交组合赔率：{oddsRange(record.plan)}</p><p>原票面 / 推荐赔率：{record.originalPlan.items.map((item:Data)=>`${item.home} ${picks(item).map((pick:Data)=>`${pick.pick}@${pick.odd}`).join(" / ")}`).join("；")}</p>{record.source.contentHash && <p>推荐哈希：{record.source.contentHash}</p>}<p>记录编号：{record.id}</p></details>
        <footer>{confirmDelete===record.id ? <><span>确认这是误录？删除后将从台账及汇总中移除。</span><button type="button" disabled={!!removing} onClick={()=>void remove(record.id)}>{removing===record.id?"正在移除…":"确认删除误录"}</button><button type="button" disabled={!!removing} onClick={()=>setConfirmDelete("")}>取消</button></> : <><span>过关 {passLabel(record.plan)} · 成交组合 SP {oddsRange(record.plan)}</span><button type="button" disabled={loading || saving || childBusy || !!removing || !ready} onClick={()=>setConfirmDelete(record.id)}>删除误录</button></>}</footer>
      </article>)}
      <p className="actual-footnote">返还按已保存的成交赔率和实际投注倍数计算，未确认的赛果不计入已结算收益；整组任一场已确认未中，组合返还为 0。取消比赛仅在结算规则确认后处理。金额可用于核对票面返奖，实际兑付以出票方为准。页面仅在打开或手动刷新时读取数据。</p>
    </section>
  </div>;
}
