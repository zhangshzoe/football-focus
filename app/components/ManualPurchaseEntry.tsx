"use client";
import {useEffect,useId,useMemo,useRef,useState} from "react";
import {MARKET_META} from "../purchase-plan-engine.js";
import {collectManualMatches,makeManualPurchase,matchTicketLeg} from "../manual-purchase.js";
import {validateActualPurchase} from "../actual-purchases.js";
import {parseTicketText} from "../ticket-text-parser.js";
import {readTicketPanel} from "../ticket-panel-reading.js";
import {recognizeTicket} from "../ticket-ocr.js";
import {checkEditedTicket} from "../ticket-live-check.js";
import {ticketDraftIssues} from "../ticket-draft-review.js";
import {draftFromActualPurchase} from "../actual-purchase-copy.js";
import {manualPurchaseSaveIssues} from "../manual-purchase-save-issues.js";
import PurchaseSaveIssues from "./PurchaseSaveIssues.js";
import TicketImageCropper,{type TicketCrop} from "./TicketImageCropper";

type Data=Record<string,any>;
const ticketImageTypes=["image/jpeg","image/png","image/webp"];
function transferredFile(data:DataTransfer|null){
  if(!data)return;
  const files=Array.from(data.files||[]);
  return files.find(f=>ticketImageTypes.includes(f.type))||files.find(f=>f.type.startsWith("image/"))||
    Array.from(data.items||[]).find(i=>i.type.startsWith("image/"))?.getAsFile()||undefined;
}
const currentDate=()=>new Date(Date.now()+8*3600000).toISOString().slice(0,10);
const currentTime=()=>new Date(Date.now()+8*3600000).toISOString().slice(0,16);
const emptyLeg=()=>({uid:crypto.randomUUID(),match:null,market:"had",picks:[] as Data[],matchCode:""});
const meta=MARKET_META as Record<string,{name:string;labels:string[];maxPass:number}>;
function TicketPhotoDetail({src,rect,angle}:{src:string;rect:TicketCrop;angle:number}){
  const [open,setOpen]=useState(false),[zoom,setZoom]=useState(false),ref=useRef<HTMLCanvasElement>(null);
  useEffect(()=>{
    if(!open)return;
    let done=false;const img=new Image();
    img.onload=()=>{const canvas=ref.current;if(done || !canvas)return;
      const {naturalWidth:w,naturalHeight:h}=img,sw=angle%180?h:w,sh=angle%180?w:h;
      const scale=Math.min(1,2200/Math.max(rect.width*sw,rect.height*sh));
      canvas.width=Math.max(1,Math.round(rect.width*sw*scale));canvas.height=Math.max(1,Math.round(rect.height*sh*scale));
      const ctx=canvas.getContext("2d");if(!ctx)return;
      ctx.scale(scale,scale);ctx.translate(sw*(.5-rect.x),sh*(.5-rect.y));ctx.rotate(angle*Math.PI/180);ctx.drawImage(img,-w/2,-h/2);
    };img.src=src;return()=>{done=true;};
  },[open,src,rect,angle]);
  return <div className="ticket-photo-detail"><button type="button" aria-expanded={open} onClick={()=>setOpen(!open)}>{open?"收起票面":"查看本张票面原图"}</button>{open && <><button type="button" aria-pressed={zoom} onClick={()=>setZoom(!zoom)}>{zoom?"适应宽度":"放大查看 SP"}</button><div className="ticket-photo-scroll"><canvas ref={ref} role="img" aria-label="当前票的原图局部" style={{width:zoom?"200%":"100%"}}/></div></>}</div>;
}
async function request(url:string,options:RequestInit={}){
  const response=await fetch(url,{cache:"no-store",...options});const body=await response.json();
  if(!response.ok)throw new Error(body.error || "请求失败");return body;
}

export default function ManualPurchaseEntry({mode,sources,enabled,onSaved,onBusy,initialRecord,onCancelCopy,photoRequest,onSaving}: {mode:"manual"|"screenshot";sources:Data[];enabled:boolean;onSaved:(record:Data)=>void;onBusy:(busy:boolean)=>void;initialRecord?:Data|null;onCancelCopy?:()=>void;photoRequest?:{id:number;file:File}|null;onSaving?:(value:boolean)=>void}){
  const prefix=useId(),fieldId=(field:string)=>`${prefix}-${field}`;
  const [date,setDate]=useState(currentDate),[catalog,setCatalog]=useState<Data[]>([]),[legs,setLegs]=useState<Data[]>([]);
  const [loading,setLoading]=useState(false),[catalogError,setCatalogError]=useState(""),[error,setError]=useState(""),[message,setMessage]=useState("");
  const [multiplier,setMultiplier]=useState("1"),[amount,setAmount]=useState(""),[purchasedAt,setPurchasedAt]=useState(currentTime),[note,setNote]=useState("");
  const [dateOnly,setDateOnly]=useState(false),[purchaseDate,setPurchaseDate]=useState("");
  const [confirmed,setConfirmed]=useState(false),[saving,setSaving]=useState(false),[ocrBusy,setOcrBusy]=useState(false),[progress,setProgress]=useState("");
  const [rawText,setRawText]=useState(""),[preview,setPreview]=useState(""),[warnings,setWarnings]=useState<string[]>([]),[unsupported,setUnsupported]=useState(false);
  const [imported,setImported]=useState<Data|null>(null),[recognizedPass,setRecognizedPass]=useState("");
  const [imageFile,setImageFile]=useState<File|null>(null),[crop,setCrop]=useState<TicketCrop|null>(null),[rotation,setRotation]=useState(0);
  const [tickets,setTickets]=useState<Data[]>([]),[selectedTicket,setSelectedTicket]=useState(0),[savedTickets,setSavedTickets]=useState<number[]>([]);
  const ticketEdits=useRef(new Map<number,Data>());
  const photoZone=useRef<HTMLDivElement>(null),acceptPhoto=useRef<(file?:File)=>void>(()=>{});
  const [dragging,setDragging]=useState(false);
  const [copiedFrom,setCopiedFrom]=useState<Data|null>(null);
  const basketballPreview=mode==="screenshot" && (imported?.sport==="basketball" || tickets[selectedTicket]?.sport==="basketball");
  const recordId=useRef(""),attempt=useRef<Data|null>(null),active=useRef<AbortController|null>(null),ocr=useRef<AbortController|null>(null),lock=useRef(false);
  useEffect(()=>{
    recordId.current=crypto.randomUUID();setConfirmed(false);attempt.current=null;
    if(initialRecord){
      try{
        const seed=draftFromActualPurchase(initialRecord);setDate(seed.date);setDateOnly(seed.purchasedAtPrecision==="date");setPurchaseDate(seed.purchasedAtPrecision==="date"?seed.purchasedAt:"");setPurchasedAt(seed.purchasedAtPrecision==="date"?"":new Date(Date.parse(seed.purchasedAt)+8*3600000).toISOString().slice(0,16));setMultiplier(String(seed.multiplier));setAmount(String(seed.amount));setNote(seed.note);setCopiedFrom(seed.copiedFrom);
        setLegs(seed.legs.map((leg:Data)=>({...leg,uid:crypto.randomUUID()})));
      }catch(reason){setLegs([]);setError(reason instanceof Error?reason.message:"原记录信息不完整，请重新选择场次");}
    }else{setCopiedFrom(null);setDateOnly(false);setPurchaseDate("");setLegs(mode==="manual"?[emptyLeg()]:[]);}
    return()=>{active.current?.abort();ocr.current?.abort();};
  },[mode,initialRecord]);
  useEffect(()=>()=>{if(preview)URL.revokeObjectURL(preview);},[preview]);
  useEffect(()=>{onBusy(saving || ocrBusy);},[saving,ocrBusy,onBusy]);
  useEffect(()=>{onSaving?.(saving);return()=>onSaving?.(false);},[onSaving,saving]);
  useEffect(()=>{
    if(!photoRequest||mode!=="screenshot")return;
    let active=true;queueMicrotask(()=>{if(active)acceptPhoto.current(photoRequest.file);});return()=>{active=false;};
  },[photoRequest,mode]);
  useEffect(()=>{
    if(mode!=="screenshot"||photoRequest!==undefined||saving)return;
    function paste(event:ClipboardEvent){
      if(event.defaultPrevented||lock.current||!photoZone.current||photoZone.current.closest('[hidden],[aria-hidden="true"]'))return;
      const target=event.target as HTMLElement|null;
      if(target?.closest?.('input,textarea,select,[contenteditable]:not([contenteditable="false"])'))return;
      const file=transferredFile(event.clipboardData);if(!file)return;
      event.preventDefault();acceptPhoto.current(file);
    }
    document.addEventListener("paste",paste);return()=>document.removeEventListener("paste",paste);
  },[mode,photoRequest,saving]);
  const matches=useMemo(()=>collectManualMatches({sources,official:[...(initialRecord?.plan?.items || []),...catalog]}).filter(match=>match.salesDate===date),[sources,catalog,date,initialRecord]);
  useEffect(()=>{
    if(basketballPreview || !/^\d{4}-\d{2}-\d{2}$/.test(date))return;
    active.current?.abort();const control=new AbortController();active.current=control;setLoading(true);setCatalogError("");
    const timer=setTimeout(()=>control.abort(),45000);
    request(`/api/prediction-snapshots?view=purchase-matches&date=${date}`,{signal:control.signal}).then(body=>{if(!control.signal.aborted)setCatalog(body.matches || []);}).catch(()=>{if(active.current===control)setCatalogError("历史赛事目录暂不可用，仍可选择已有推荐中的赛事或读取最新赛程。");}).finally(()=>{clearTimeout(timer);if(active.current===control)setLoading(false);});
    return()=>control.abort();
  },[date,basketballPreview]);
  useEffect(()=>{
    if(!imported || basketballPreview)return;
    const next=legs.map(leg=>{
      if(leg.match || !leg.matchCode)return leg;
      const match=matchTicketLeg(leg,matches,date);
      return match?{...leg,match}:leg;
    });
    if(next.some((leg,index)=>leg!==legs[index])){setLegs(next);setConfirmed(false);attempt.current=null;}
  },[matches,date,imported,legs,basketballPreview]);
  function changed(){setConfirmed(false);attempt.current=null;setError("");setMessage("");}
  function changeLeg(index:number,patch:Data){changed();setLegs(previous=>previous.map((leg,i)=>i===index?{...leg,reviewed:false,...patch}:leg));}
  async function latest(){
    setLoading(true);setCatalogError("");
    const control=new AbortController();active.current?.abort();active.current=control;const timer=setTimeout(()=>control.abort(),45000);
    try{const body=await request("/api/sporttery",{signal:control.signal});setCatalog(previous=>[...previous,...(body.matches || [])]);setMessage("最新赛程已读取，成交赔率仍请按实际票面填写。");}
    catch(reason){setCatalogError(reason instanceof Error?reason.message:"最新赛程读取失败");}finally{clearTimeout(timer);setLoading(false);}
  }
  function applyParsed(parsed:Data){
    setImported(parsed);setWarnings(parsed.warnings || []);setUnsupported(Boolean(parsed.unsupportedPass && parsed.passReviewKind!=="incomplete"));setRecognizedPass(parsed.passType || "");
    setDate(parsed.date || "");setDateOnly(false);setPurchaseDate("");
    setPurchasedAt(parsed.purchasedAt?new Date(Date.parse(parsed.purchasedAt)+8*3600000).toISOString().slice(0,19):"");
    const draftAmount=parsed.amount ?? (parsed.calculatedAmountEvidence==="printed-count-and-multiplier"?parsed.calculatedAmount:undefined);
    setMultiplier(parsed.multiplier===undefined?"":String(parsed.multiplier));setAmount(draftAmount===undefined?"":String(draftAmount));
    setLegs(parsed.previewOnly?[]:(parsed.legs || []).map((leg:Data)=>({...leg,uid:crypto.randomUUID(),match:parsed.date?matchTicketLeg(leg,matches,parsed.date):null,matchCode:leg.matchCode,market:leg.market || "",picks:(leg.picks || []).map((pick:Data)=>({...pick,odd:pick.odd===undefined?"":pick.odd}))})));
    changed();recordId.current=crypto.randomUUID();
  }
  function applyText(text:string){
    const parsed:Data=parseTicketText(text);
    if(tickets[selectedTicket]?.sport==="basketball" && parsed.sport!=="basketball"){
      setError("请保留篮球票面标题或玩法后重新解析");return;
    }
    setTickets(previous=>previous.map((ticket,index)=>index===selectedTicket?{...parsed,rect:ticket.rect,angle:ticket.angle}:ticket));applyParsed(parsed);
  }
  function chooseTicket(index:number){
    if(index===selectedTicket)return;
    ticketEdits.current.set(selectedTicket,{legs,date,purchasedAt,dateOnly,purchaseDate,note,multiplier,amount,rawText,warnings,unsupported,recognizedPass,imported,id:recordId.current});
    setSelectedTicket(index);
    const edit=ticketEdits.current.get(index);
    if(!edit){setNote("");setRawText(tickets[index].rawText || "");applyParsed(tickets[index]);return;}
    changed();setLegs(edit.legs);setDate(edit.date);setPurchasedAt(edit.purchasedAt);setDateOnly(!!edit.dateOnly);setPurchaseDate(edit.purchaseDate||"");setNote(edit.note);setMultiplier(edit.multiplier);setAmount(edit.amount);setRawText(edit.rawText);setWarnings(edit.warnings);setUnsupported(edit.unsupported);setRecognizedPass(edit.recognizedPass);setImported(edit.imported);recordId.current=edit.id;
  }
  function chooseImage(file?:File){
    if(!file||saving||lock.current||mode!=="screenshot")return;
    if(!ticketImageTypes.includes(file.type) || file.size>10*1024*1024){setError("请选择不超过10MB的 JPG、PNG 或 WebP 图片");return;}
    setImageFile(file);setPreview(URL.createObjectURL(file));setCrop(null);setRotation(0);setSavedTickets([]);setSelectedTicket(0);setNote("");changed();
    void readImage(file,null,0);
  }
  acceptPhoto.current=chooseImage;
  async function readImage(file=imageFile,region=crop,angle=rotation){
    if(!file||saving||lock.current)return;if(region && (region.width<.03 || region.height<.03)){setError("框选区域太小，请重新框选完整票面。");return;}
    ocr.current?.abort();const control=new AbortController();ocr.current=control;
    ticketEdits.current.clear();
    setOcrBusy(true);setError("");setMessage("");setProgress("正在读取彩票图片…");setConfirmed(false);setImported(null);setLegs([]);setRawText("");setWarnings([]);setUnsupported(false);setTickets([]);setAmount("");setMultiplier("");setRecognizedPass("");setPurchasedAt("");setDate("");
    try{
      const result=await recognizeTicket(file,{crop:region || undefined,rotation:angle as 0|90|180|270,signal:control.signal,onProgress:(value:string)=>{if(!control.signal.aborted)setProgress(value);}});
      if(control.signal.aborted)return;
      const parts=result.texts?.length?result.texts:[result.text];
      const candidates=parts.flatMap((part,i)=>{const parsed=readTicketPanel(part,result.roiEvidence?.[i],result.readings?.[i]);return (parsed.length?parsed:[parseTicketText("")]).map(ticket=>({...ticket,rect:result.ticketRects?.[i],angle}));});
      setTickets(candidates);setSavedTickets([]);setSelectedTicket(0);
      setRawText(candidates[0].rawText || "");applyParsed(candidates[0]);setProgress(candidates.length>1?`识别到 ${candidates.length} 张候选票，请逐张核对。若数量与照片不同，可框选单张完整票面重试。`:"识别完成，请逐项核对。模糊字段可框选重识或手动修正。");
    }catch(reason){if(!control.signal.aborted){setProgress("");setError(reason instanceof Error?reason.message:"图片识别失败，请换清晰图片或使用手动录入");}}
    finally{if(ocr.current===control){setOcrBusy(false);ocr.current=null;}}
  }
  const count=legs.length?legs.reduce((n,leg)=>n*leg.picks.length,1):0,expected=count*2*Number(multiplier);
  const actualPass=legs.length===1?"单关":`${legs.length}串1`;
  const selectedLegs=legs.filter(leg=>leg.match).length;
  const needsLegReview=(leg:Data)=>mode==="screenshot" && !!leg.review?.reasons?.length;
  const outstanding=legs.filter(leg=>needsLegReview(leg) && !leg.reviewed).length;
  const effectivePurchasedAt=dateOnly?purchaseDate:purchasedAt;
  const draftIssues=mode==="screenshot" && imported && !basketballPreview?ticketDraftIssues({date,purchasedAt:effectivePurchasedAt,passType:recognizedPass,blocked:unsupported,legs,amount,multiplier,printedCount:imported.printedBetCount}):[];
  const liveCheck=mode==="screenshot" && imported && !unsupported && !basketballPreview?checkEditedTicket(legs,recognizedPass,imported.printedBetCount,amount,multiplier,imported.printedReturn):null;
  const selectionLabel=legs.some(leg=>leg.picks.length>1)?"复式 · 每场可多选":"单式 · 每场单选";
  const stepOffset=mode==="screenshot"?1:0;
  const screenshotDraft=mode==="screenshot" && !!imported;
  const issues=manualPurchaseSaveIssues({prefix,mode,date,purchasedAt:effectivePurchasedAt,purchasedAtPrecision:dateOnly?"date":undefined,legs,multiplier,amount,confirmed,enabled,imported,unsupported,recognizedPass,saved:mode==="screenshot"&&savedTickets.includes(selectedTicket)});
  const purchaseFields=<><h3 className="actual-step-heading">{screenshotDraft?"票面金额与时间":`${stepOffset+2}. 填写购买时间与金额`}</h3>
    <label className="manual-date-precision"><input aria-label="仅记录购买日期" type="checkbox" checked={dateOnly} onChange={event=>{changed();setDateOnly(event.target.checked);}}/>仅记录购买日期（购买时分未知）</label>
    <div className="actual-form-grid ticket-purchase-fields"><label className={!effectivePurchasedAt&&screenshotDraft?"ticket-field-missing":""}>{dateOnly?"实际购买日期（请按实际情况核对）":"购买时间（北京时间）"}<input id={fieldId("purchasedAt")} aria-label={dateOnly?"实际购买日期":"自选购买时间"} type={dateOnly?"date":"datetime-local"} step={dateOnly?undefined:"1"} required value={effectivePurchasedAt} aria-invalid={screenshotDraft&&!effectivePurchasedAt?true:undefined} onChange={event=>{changed();if(dateOnly)setPurchaseDate(event.target.value);else setPurchasedAt(event.target.value);}}/>{!effectivePurchasedAt&&<small>{dateOnly?"请选择并核对实际购买日期；不会自动采用销售日或补造时分。":screenshotDraft?"照片未显示购买时分，可补填或勾选仅记录购买日期。":"请填写实际购买时间。"}</small>}</label><label className={!multiplier&&screenshotDraft?"ticket-field-missing":""}>实际投注倍数<input id={fieldId("multiplier")} aria-label="自选投注倍数" type="number" min="1" step="1" required value={multiplier} onChange={event=>{changed();setMultiplier(event.target.value);if(initialRecord && count>0){const value=Number(event.target.value);setAmount(Number.isSafeInteger(value) && value>0?String(count*2*value):"");}}}/>{screenshotDraft&&!multiplier&&<small>倍数未读出，请对照票面填写。</small>}</label><label className={!amount&&screenshotDraft?"ticket-field-missing":""}>实际票面金额（元）<input id={fieldId("amount")} aria-label="实际票面金额" type="number" min="2" step="0.01" required value={amount} aria-invalid={screenshotDraft&&(!amount||Number(amount)!==expected)?true:undefined} onChange={event=>{changed();setAmount(event.target.value);if(initialRecord && count>0){const value=Number(event.target.value)/(count*2);if(Number.isSafeInteger(value) && value>0)setMultiplier(String(value));}}}/>{screenshotDraft&&!amount&&<small>金额未读出，请填写票面合计金额。</small>}{screenshotDraft&&amount!==""&&Number(amount)!==expected&&<small>与当前注数和倍数不一致，请核对。</small>}</label></div>
    <p className="manual-cost">计算金额 <strong>¥{Number.isFinite(expected)?expected.toFixed(2):"—"}</strong> · {count} 注 × 2元 × {multiplier || "—"} 倍 {amount!=="" && Number(amount)!==expected && <b>与票面金额不一致，请核对</b>}</p></>;
  async function save(event:React.FormEvent){
    event.preventDefault();if(lock.current || !enabled)return;setError("");setMessage("");
    try{
      if(basketballPreview)throw new Error("篮球票仅供核对，不能保存到足球实购台账");
      if(outstanding)throw new Error(`还有 ${outstanding} 场的玩法、选项或 SP 需要逐场核对`);
      if(!confirmed)throw new Error("请先核对票面并勾选确认");
      if(mode==="screenshot" && savedTickets.includes(selectedTicket))throw new Error("这张票已保存，请选择其他票面，避免重复入账");
      if(!date || !effectivePurchasedAt)throw new Error("请补齐竞彩销售日和实际购买时间");
      if(mode==="screenshot" && (!imported || unsupported || !recognizedPass))throw new Error("当前票面过关方式无法可靠识别，请在识别原文核对后重新解析；复杂过关请拆成独立票录入");
      if(mode==="screenshot" && recognizedPass && recognizedPass!==actualPass)throw new Error(`识别过关方式为${recognizedPass}，与当前${actualPass}不一致，请核对原文后重新解析`);
      if(draftIssues.length)throw new Error("请先核对草稿中的"+draftIssues.join("、"));
      const record=attempt.current || validateActualPurchase(makeManualPurchase({id:recordId.current,entryMode:mode,date,purchasedAt:dateOnly?purchaseDate:new Date(`${purchasedAt.length===16?purchasedAt+":00":purchasedAt}+08:00`).toISOString(),...(dateOnly?{purchasedAtPrecision:"date"}:{}),multiplier:Number(multiplier),amount,note,legs,...(copiedFrom?{copiedFrom}:{})}));
      attempt.current=record;lock.current=true;setSaving(true);
      const body=await request("/api/actual-purchases",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({record})});
      if(!body.record)throw new Error("保存结果未确认，请重试同一记录");
      onSaved(body.record);setMessage("已保存到你的实购台账，后续会按赛果核验。");recordId.current=crypto.randomUUID();attempt.current=null;
      if(mode==="screenshot"){setSavedTickets(previous=>[...previous,selectedTicket]);setConfirmed(false);}else{setLegs([emptyLeg()]);setConfirmed(false);setAmount("");setNote("");}
    }catch(reason){setError(reason instanceof Error?reason.message:"保存失败，请重试");}finally{lock.current=false;setSaving(false);}
  }
  return <div className="manual-entry" id={fieldId("account")} tabIndex={-1}>
    {initialRecord && <div className="actual-copy-banner"><div><strong>正在编辑副本</strong><p>已带入原记录的场次、选项、成交 SP、金额、倍数和购买时间。请按本次实际购买调整并核对，保存后会新增一笔。</p><small>原始来源：{copiedFrom?.source.date || initialRecord.source.date} · {copiedFrom?.source.batch || initialRecord.source.batch} · {copiedFrom?.source.planTitle || initialRecord.source.planTitle}</small></div><button type="button" disabled={saving || ocrBusy} onClick={onCancelCopy}>取消复制</button></div>}
    {mode==="screenshot" && <section className="ticket-upload" aria-label="彩票图片识别">
      {photoRequest===undefined&&<div ref={photoZone} className={`football-ticket-drop${dragging?" is-dragging":""}`} role="group" tabIndex={saving?-1:0} aria-label="拖入或粘贴足球彩票图片" aria-disabled={saving}
        onDragOver={e=>{if(!Array.from(e.dataTransfer.types||[]).includes("Files"))return;e.preventDefault();e.dataTransfer.dropEffect=saving?"none":"copy";setDragging(!saving);}}
        onDragLeave={e=>{const next=e.relatedTarget;if(!(next instanceof Node)||!e.currentTarget.contains(next))setDragging(false);}}
        onDrop={e=>{setDragging(false);if(!e.dataTransfer.files?.length&&!Array.from(e.dataTransfer.items||[]).some(i=>i.kind==="file"))return;e.preventDefault();chooseImage(transferredFile(e.dataTransfer)||e.dataTransfer.files?.[0]);}}>
        <h3 className="actual-step-heading">1. 识别彩票照片</h3>
        <p>将足球票照片拖到这里，或在非输入区域按 Ctrl+V（Mac 用 ⌘V）粘贴截图，也可以选择图片。导入后自动识别。</p>
        <label>彩票图片<input aria-label="彩票图片" type="file" accept="image/png,image/jpeg,image/webp" disabled={saving} onChange={e=>{chooseImage(e.target.files?.[0]);e.target.value="";}}/></label>
        <small>支持 JPG、PNG、WebP，单张最大 10 MB。图片仅在当前设备识别。请核对印刷金额与成交 SP 后再保存。</small>
      </div>}
      {photoRequest!==undefined&&<div><h3 className="actual-step-heading">1. 核对足球票照片</h3><p>{imageFile?"已收到 "+imageFile.name+"，可在下方查看或框选票面。":"请在本页顶部选择、拖入或粘贴足球票照片。"}</p></div>}
      {preview && <details className="ticket-text"><summary>查看、旋转或框选原票重识</summary><TicketImageCropper src={preview} crop={crop} rotation={rotation} disabled={saving||ocrBusy} onCrop={setCrop} onRotate={setRotation}/>
        {imageFile && <button type="button" disabled={saving||ocrBusy} onClick={()=>void readImage()}>{crop?"识别框选票面":"重新识别整张照片"}</button>}</details>}
      {progress && <p role="status">{progress}</p>}{ocrBusy && <button type="button" onClick={()=>{ocr.current?.abort();setProgress("识别已取消");}}>取消识别</button>}
    </section>}
    {mode==="screenshot" && tickets.length>0 && <div className="ticket-candidates" id={fieldId("tickets")} tabIndex={-1} aria-label="识别票面选择">{tickets.map((ticket,index)=><button type="button" key={index} disabled={saving || ocrBusy} aria-pressed={selectedTicket===index} onClick={()=>chooseTicket(index)}>第 {index+1} 张 · {ticket.sport==="basketball"?"篮球 · ":""}{ticket.passType || "待核对"} · {ticket.amount===undefined?"金额待核对":`¥${ticket.amount}`}{savedTickets.includes(index)?" · 已保存":""}</button>)}</div>}
    {basketballPreview && <section className="manual-leg" aria-label="篮球票面预览">
      <h3>篮球票面核对</h3>
      <p>篮球票仅供核对，不计入足球实购和收益。</p>
      {(imported?.legs || []).map((leg:Data,index:number)=><div className="actual-ticket-leg" key={index}>
        <strong>{leg.matchCode || `第 ${index+1} 场`} · {({basketballTotal:"大小分",basketballMoneyline:"胜负"} as Record<string,string>)[leg.market] || "玩法待核对"}</strong>
        <div>客队 {leg.away || "待核对"} · 主队 {leg.home || "待核对"}</div>
        {leg.market==="basketballTotal" && <div>预设总分 {leg.totalLine ?? "待核对"}</div>}
        <div>{leg.picks?.length?leg.picks.map((pick:Data)=>`${pick.pick} · SP ${typeof pick.odd==="number"?pick.odd.toFixed(3):"待核对"}`).join(" / "):"选项及 SP 待核对"}</div>
      </div>)}
    </section>}

    {!basketballPreview && (mode!=="screenshot" || imported) && <form className={screenshotDraft?"ticket-review-form ticket-auto-draft":undefined} aria-label={screenshotDraft?"实购记录草稿":undefined} onSubmit={event=>void save(event)}><fieldset disabled={(!enabled&&mode!=="screenshot") || saving || ocrBusy}>
      {screenshotDraft && <><header className="ticket-review-heading"><div><h3>实购记录草稿</h3><p>识别结果已填入下方，可直接修改后保存。</p></div><b role="status">{savedTickets.includes(selectedTicket)?"已保存":draftIssues.length?"待核对":"可确认保存"}</b></header>
        <p className="ticket-review-total">{date||"销售日待补"}{date && date===imported?.date && imported.dateEvidence==="issue-inferred"?"（按期号）":""} · {recognizedPass||"过关待补"} · {multiplier?multiplier+" 倍":"倍数待补"} · {amount?"¥"+Number(amount).toFixed(2):"金额待补"}{imported?.printedReturn!==undefined?` · 票面最高奖金 ¥${Number(imported.printedReturn).toFixed(2)}`:""}</p>
        {draftIssues.length>0&&<p className="ticket-review-issues" aria-live="polite"><strong>待核对</strong>　{draftIssues.join(" · ")}</p>}
        {!unsupported && (!imported?.passType || imported?.passReviewKind==="incomplete") && <label className="ticket-field-missing">票面过关方式<select id={fieldId("pass")} aria-label="核对票面过关方式" value={recognizedPass} onChange={e=>{changed();setRecognizedPass(e.target.value);}}><option value="">按原票选择</option>{["单关",...Array.from({length:7},(_,i)=>(i+2)+"串1")].map(p=><option key={p}>{p}</option>)}</select></label>}
        {purchaseFields}
      </>}
      <h3 className="actual-step-heading">{screenshotDraft?"比赛与成交 SP":`${stepOffset+1}. 选择比赛与投注结果`}</h3>
      {!screenshotDraft&&<p className="actual-caption">添加或移除场次即可调整几串1，每注包含全部所选场次。</p>}
      <div className="manual-catalog"><label>竞彩销售日<input id={fieldId("date")} aria-label="自选销售日" type="date" value={date} required onChange={event=>{changed();setDate(event.target.value);setLegs(previous=>previous.map(leg=>({...leg,match:null})));}}/></label><button type="button" disabled={loading} onClick={()=>void latest()}>{loading?"正在读取赛事…":"读取最新赛程"}</button><span>当前销售日可选 {matches.length} 场</span></div>
      {catalogError && <p className="actual-notice">{catalogError}</p>}
      {legs.map((leg,index)=><section className={`manual-leg${screenshotDraft?" ticket-review-leg":""}`} key={leg.uid} aria-label={`自选第${index+1}场`}><header><b>第 {index+1} 场 {leg.matchCode && <small>· 票面 {leg.matchCode}</small>}</b><button type="button" onClick={()=>{changed();setLegs(previous=>previous.filter((_,i)=>i!==index));}}>移除此场</button></header>{screenshotDraft&&<div className="ticket-leg-summary"><strong>{leg.match?.home||leg.home||"主队待匹配"} vs {leg.match?.away||leg.away||"客队待匹配"}</strong><span>{meta[leg.market]?.name||"玩法待补"}{leg.market==="hhad"&&leg.handicap!==undefined?" · 主队 "+(Number(leg.handicap)>0?"受让":"让")+Math.abs(Number(leg.handicap))+" 球":""}</span></div>}<details className={screenshotDraft?"ticket-correction":"manual-correction"} open={!screenshotDraft||!leg.match||!leg.market||!leg.picks.length||(leg.market==="hhad"&&String(leg.handicap??"").trim()==="")}><summary hidden={!screenshotDraft}>调整场次、玩法或选项</summary><div className="manual-leg-fields"><label>购买场次<select id={fieldId(`leg-${index}-match`)} aria-label={`第${index+1}场赛事`} value={leg.match?.key || ""} required onChange={event=>changeLeg(index,{match:matches.find(match=>match.key===event.target.value) || null})}><option value="">请匹配真实赛事</option>{matches.filter(match=>!legs.some((other,i)=>i!==index && other.match?.officialMatchId===match.officialMatchId)).map(match=><option key={match.key} value={match.key}>{match.matchId} · {match.home} vs {match.away} · {match.league}</option>)}</select></label><label>投注玩法<select id={fieldId(`leg-${index}-market`)} aria-label={`第${index+1}场玩法`} value={leg.market} required onChange={event=>changeLeg(index,{market:event.target.value,picks:[]})}><option value="">请选择玩法</option>{Object.entries(meta).map(([id,market])=><option key={id} value={id}>{market.name}</option>)}</select></label></div>
        {needsLegReview(leg) && <aside className="ticket-leg-review" aria-label={`第${index+1}场待核对`}><strong>{leg.reviewed?"本场已人工核对":"本场需核对"}</strong><ul>{leg.review.reasons.map((reason:string,i:number)=><li key={i}>{reason}</li>)}</ul>{leg.review.raw && <details><summary>查看本场识别文字</summary><pre>{leg.review.raw}</pre></details>}</aside>}
        {(leg.home || leg.away) && <p className="actual-caption">票面球队　{leg.home || "待核对"} vs {leg.away || "待核对"}</p>}
        {mode==="screenshot" && !leg.match && leg.matchCode && matches.filter(m=>m.matchId===leg.matchCode&&!legs.some(l=>l.match?.key===m.key)).map(m=><button key={m.key} type="button" onClick={()=>changeLeg(index,{match:m})}>核对并选用同编号赛事 · {m.home} vs {m.away}</button>)}
        {leg.match && <p className="actual-caption">{leg.match.home} vs {leg.match.away} · {leg.match.kickoffAt ? new Date(leg.match.kickoffAt).toLocaleString("zh-CN",{timeZone:"Asia/Shanghai",hour12:false}) : "开球时间待补"}</p>}
        {leg.market==="hhad" && <label className="ticket-handicap">票面主队让球（让1球填 -1，受让1球填 +1）<input id={fieldId(`leg-${index}-handicap`)} aria-label={`第${index+1}场票面让球`} type="number" step="1" min="-20" max="20" required value={String(leg.handicap ?? (mode==="screenshot"?"":leg.match?.handicap) ?? "").replace(/^\+/,"")} onChange={event=>changeLeg(index,{handicap:event.target.value})}/>{leg.handicap!==undefined && leg.match?.handicap!==undefined && Number(leg.handicap)!==Number(leg.match.handicap) && <small>票面让球与赛事目录不同，请核对后保存；结算以确认的票面让球为准。</small>}</label>}
        <div className="manual-picks" id={fieldId(`leg-${index}-picks`)} tabIndex={-1} role="group" aria-label={`第${index+1}场投注结果`}>{meta[leg.market]?.labels.map(label=><button key={label} type="button" aria-pressed={leg.picks.some((pick:Data)=>pick.pick===label)} onClick={()=>changeLeg(index,{picks:leg.picks.some((pick:Data)=>pick.pick===label)?leg.picks.filter((pick:Data)=>pick.pick!==label):[...leg.picks,{pick:label,odd:""}]})}>{label}</button>)}</div>
        </details><div className="actual-odds">{leg.picks.map((pick:Data,pickIndex:number)=>{
          const setOdd=(odd:string)=>changeLeg(index,{picks:leg.picks.map((p:Data,j:number)=>j===pickIndex?{...p,odd}:p)});
          return <div className={screenshotDraft&&!(Number(pick.odd)>1)?"ticket-field-missing":undefined} key={pickIndex}><label>{pick.pick} · 实际成交 SP<input id={fieldId(`leg-${index}-odd-${pickIndex}`)} aria-label={`第${index+1}场 ${pick.pick} SP`} type="number" min="1" step="0.001" required value={pick.odd} aria-invalid={screenshotDraft&&!(Number(pick.odd)>1)?true:undefined} onChange={event=>setOdd(event.target.value)}/></label>{screenshotDraft&&!(Number(pick.odd)>1)&&<small>此项 SP 未确认，请填写或选择下方票面读数。</small>}
          {mode==="screenshot" && !!pick.oddCandidates?.length && <div className="ticket-odd-choices" role="group" aria-label={`第${index+1}场 ${pick.pick} 候选 SP`}><span>票面可能读数，请对照后点选</span>{pick.oddCandidates.map((n:number)=><button type="button" key={n} aria-pressed={Number(pick.odd)===n} onClick={()=>setOdd(n.toFixed(3))}>{n.toFixed(3)}</button>)}</div>}</div>;
        })}</div>
        {needsLegReview(leg) && <label className="ticket-reviewed"><input type="checkbox" id={fieldId(`leg-${index}-review`)} aria-label={`已核对第${index+1}场票面`} checked={!!leg.reviewed} disabled={!leg.market || (leg.market==="hhad" && String(leg.handicap??"").trim()==="") || !leg.picks.length || leg.picks.some((p:Data)=>!(Number(p.odd)>1))} onChange={event=>changeLeg(index,{reviewed:event.target.checked})}/>本场玩法、所选结果和 SP 与票面一致</label>}
      </section>)}
      <button className="manual-add" id={fieldId("add")} type="button" disabled={legs.length>=8} onClick={()=>{changed();setLegs(previous=>[...previous,emptyLeg()]);}}>＋ 添加购买场次</button>
      {liveCheck && <p aria-live="polite" className={liveCheck.state.includes("mismatch")?"ticket-leg-review":"actual-notice"}>{liveCheck.state==="candidate-mismatch"?
        `请勿直接采用全部候选 SP。按这些读数计算，最高奖金约 ¥${liveCheck.value.toFixed(2)}，票面识别为 ¥${Number(imported?.printedReturn).toFixed(2)}。请放大原票核对赔率及奖金。`:liveCheck.state==="estimate"?
        `按目前其余场次的 SP 和印刷最高奖金推算，第 ${Number(liveCheck.leg)+1} 场“${liveCheck.label}”约为 ${liveCheck.value.toFixed(3)}。请对照原票，此估算不会回填。`:
        liveCheck.state==="mismatch"?`请再核对 SP。按当前选项和赔率估算，最高奖金为 ¥${liveCheck.value.toFixed(2)}，与识别到的票面 ¥${Number(imported?.printedReturn).toFixed(2)} 不符。`:"当前录入的 SP 与票面最高奖金相符，请仍逐项核对较低赔率。"}</p>}
      <div className="actual-ticket-summary" aria-label="当前票面汇总" aria-live="polite">
        <div><span>过关方式</span><strong className="actual-pass">{legs.length?actualPass:"待选择场次"}</strong><small>已匹配 {selectedLegs} / {legs.length} 场 · {selectionLabel}</small></div>
        <div><span>投注注数与倍数</span><strong>{count} 注 · {multiplier || "—"} 倍</strong><small>各场所选结果组合成注，每注 2 元</small></div>
        <div><span>计算金额</span><strong>¥{Number.isFinite(expected)?expected.toFixed(2):"—"}</strong><small>实际票面 ¥{amount || "—"} · 保存前请核对一致</small></div>
      </div>
      <p className="actual-caption">支持单关与整组串1，每场可多选；胆拖、任选及多种过关组合请拆票录入。</p>
      {!screenshotDraft&&purchaseFields}
      <label className="actual-note">备注（选填）<input aria-label="自选备注" maxLength={1000} value={note} onChange={event=>{changed();setNote(event.target.value);}}/></label>
      <h3 className="actual-step-heading">{screenshotDraft?"确认入账":`${stepOffset+3}. 核对并保存`}</h3>
      {!enabled&&mode==="screenshot"&&<p className="actual-notice">保存需要登录并成功读取账号台账。当前草稿可继续核对。</p>}
      {unsupported&&<p className="actual-error" role="alert">票面有冲突或包含暂不支持的过关方式，暂不能入账。请展开原票框选单张完整票面，或修正识别文字后重新解析。</p>}
      <label className="manual-confirm"><input id={fieldId("confirm")} aria-label="确认票面信息" type="checkbox" checked={confirmed} onChange={event=>setConfirmed(event.target.checked)}/>我已核对比赛、所选结果、过关方式、成交 SP、金额和倍数，与实际票面一致。</label>
      <PurchaseSaveIssues issues={issues}/><div className="actual-submit"><span>{initialRecord?"保存为新记录，原记录保持不变。":"核对后保存到个人台账。"}</span><button type="submit" className="actual-primary" disabled={saving || ocrBusy || issues.length>0}>{saving?"正在保存…":initialRecord?"确认并另存新记录":"确认并保存实购"}</button></div>
    </fieldset></form>}
    {mode==="screenshot" && imported?.amount===undefined && imported?.calculatedAmount!==undefined && <p className="actual-notice">印刷金额未读出，草稿中的 ¥{imported.calculatedAmount} 来自票面注数 × 2 元 × 倍数，请与原票核对。</p>}
    {mode==="screenshot" && tickets.length>0 && <details className="ticket-text"><summary>核对识别原文与过关方式</summary><label>识别文字<textarea id={fieldId("rawText")} aria-label="识别文字" value={rawText} onChange={event=>{setRawText(event.target.value);changed();setImported(null);}}/></label><button type="button" disabled={saving || ocrBusy} onClick={()=>applyText(rawText)}>重新解析文字</button><p>只修改当前这张票的文字。若为胆拖、任选或多种过关组合，请拆成独立票核对。</p></details>}
    {mode==="screenshot" && imported && imported.checks?.length>0 && <details className="ticket-text" open={imported.checks.some((check:Data)=>check.status!=="verified")}>
      <summary>原始识别与印刷票面校验</summary><ul>{imported.checks.map((check:Data)=><li key={check.code}><b>{check.status==="verified"?"一致":check.status==="mismatch"?"不一致":"待核对"}</b> · {check.message}</li>)}</ul>
    </details>}
    {preview && tickets[selectedTicket]?.rect && <TicketPhotoDetail key={selectedTicket} src={preview} rect={tickets[selectedTicket].rect} angle={tickets[selectedTicket].angle}/>}
    {warnings.length>0 && <details className="ticket-text"><summary>查看识别提示</summary><ul>{warnings.filter(warning=>!imported?.checks?.some((c:Data)=>c.message===warning)).map((warning,index)=><li key={index}>{warning}</li>)}</ul></details>}

    {error && <p className="actual-error" role="alert">{error}</p>}{message && <p className="actual-success" role="status">{message}</p>}
  </div>;
}
