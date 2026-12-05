"use client";
import {useEffect,useRef,useState} from "react";
import TicketImageCropper,{type TicketCrop} from "../components/TicketImageCropper";
import {recognizeTicket} from "../ticket-ocr.js";
import {parseBasketballTicketCandidates,readBasketballTicketPanel} from "./ticket-parser.js";

type Ticket=Record<string,any>;
type Props={rawTextId?:string;disabled?:boolean;photoRequest?:{id:number;file:File}|null;onTicket:(ticket:Ticket|null)=>void;onBusy?:(busy:boolean)=>void};
export default function BasketballTicketScan({disabled=false,photoRequest,onTicket,onBusy,rawTextId}:Props){
 const [file,setFile]=useState<File|null>(null),[preview,setPreview]=useState(""),[crop,setCrop]=useState<TicketCrop|null>(null),[rotation,setRotation]=useState(0);
 const [busy,setBusy]=useState(false),[dragging,setDragging]=useState(false),[progress,setProgress]=useState(""),[error,setError]=useState(""),[tickets,setTickets]=useState<Ticket[]>([]),[selected,setSelected]=useState(0),[raw,setRaw]=useState("");
 const operation=useRef(0),control=useRef<AbortController|null>(null),url=useRef(""),callbacks=useRef({onTicket,onBusy}),section=useRef<HTMLElement|null>(null),paste=useRef<(event:ClipboardEvent)=>void>(()=>{});callbacks.current={onTicket,onBusy};
 useEffect(()=>()=>{operation.current++;control.current?.abort();if(url.current)URL.revokeObjectURL(url.current);callbacks.current.onBusy?.(false);},[]);
 useEffect(()=>{if(disabled){operation.current++;control.current?.abort();control.current=null;setBusy(false);callbacks.current.onBusy?.(false);}},[disabled]);
 const externalInput=photoRequest!==undefined,lastRequest=useRef<number|null>(null),acceptRef=useRef(accept);acceptRef.current=accept;
 useEffect(()=>{if(externalInput)return;const handler=(event:ClipboardEvent)=>paste.current(event);document.addEventListener('paste',handler);return()=>document.removeEventListener('paste',handler);},[externalInput]);
 useEffect(()=>{if(!photoRequest||disabled||lastRequest.current===photoRequest.id)return;let live=true;queueMicrotask(()=>{if(live&&lastRequest.current!==photoRequest.id){lastRequest.current=photoRequest.id;acceptRef.current(photoRequest.file);}});return()=>{live=false;};},[photoRequest,disabled]);
 function chooseTicket(ticket:Ticket,index:number){setSelected(index);setRaw(ticket.rawText||"");callbacks.current.onTicket(ticket.sport==='basketball'?ticket:null);}
 async function scan(image:File,region:TicketCrop|null=null,angle=0){
  if(disabled)return;
  if(region&&(region.width<.03||region.height<.03)){setError("请框选完整票面后重试。");return;}
  control.current?.abort();const task=++operation.current,abort=new AbortController();control.current=abort;
  setBusy(true);callbacks.current.onBusy?.(true);callbacks.current.onTicket(null);setTickets([]);setRaw("");setError("");setProgress("正在当前设备识别篮球票…");
  try{
   const result=await recognizeTicket(image,{crop:region||undefined,rotation:angle as 0|90|180|270,signal:abort.signal,onProgress:(value:string)=>{if(operation.current===task)setProgress(value);}});
   if(abort.signal.aborted||operation.current!==task)return;
   const candidates=(result.texts?.length?result.texts:[result.text]).flatMap((text:string,i:number)=>readBasketballTicketPanel(text,result.readings?.[i])).map((ticket:Ticket)=>({...ticket,ocrConfidence:result.confidence}));
   setTickets(candidates);if(candidates.length)chooseTicket(candidates[0],0);
   setProgress(`已读取 ${candidates.length} 张候选票，请逐张核对后保存。`);
  }catch(reason){if(!abort.signal.aborted&&operation.current===task){setError(reason instanceof Error?reason.message:"图片识别失败，请框选清晰票面重试。");setProgress("");}}
  finally{if(operation.current===task){control.current=null;setBusy(false);callbacks.current.onBusy?.(false);}}
 }
 function accept(image?:File){
  if(!image||disabled)return;
  if(!['image/jpeg','image/png','image/webp'].includes(image.type)||image.size>10*1024*1024){setError("请选择不超过 10MB 的 JPG、PNG 或 WebP 图片。");return;}
  if(url.current)URL.revokeObjectURL(url.current);url.current=URL.createObjectURL(image);setFile(image);setPreview(url.current);setCrop(null);setRotation(0);void scan(image);
 }
 const extract=(files:FileList|null)=>files&&Array.from(files).find(image=>image.type.startsWith('image/'));
 paste.current=event=>{
  if(disabled||event.defaultPrevented||!section.current||section.current.closest('[hidden],[aria-hidden="true"]'))return;
  const target=event.target instanceof Element?event.target:null;
  if(target?.closest('input,textarea,select,[contenteditable]:not([contenteditable="false"])'))return;
  const data=event.clipboardData,image=data&&(extract(data.files)||Array.from(data.items).find(item=>item.type.startsWith('image/'))?.getAsFile());
  if(image){event.preventDefault();accept(image);}
 };
 function cancel(){operation.current++;control.current?.abort();control.current=null;setBusy(false);callbacks.current.onBusy?.(false);setProgress("识别已取消，可重新识别。");}
 return <section ref={section} className="ticket-upload basketball-ticket-scan" aria-label="篮球彩票图片识别">
  {!externalInput&&<div className={`basketball-ticket-drop${dragging?' is-dragging':''}`} tabIndex={disabled?-1:0} role="group" aria-label="拖入或粘贴篮球彩票图片" aria-disabled={disabled}
   onDragOver={event=>{if(disabled)return;event.preventDefault();event.dataTransfer.dropEffect="copy";setDragging(true);}}
   onDragLeave={event=>{if(!event.currentTarget.contains(event.relatedTarget as Node))setDragging(false);}}
   onDrop={event=>{event.preventDefault();setDragging(false);accept(extract(event.dataTransfer.files)||undefined);}}
   onPaste={event=>paste.current(event.nativeEvent)}>
   <h3>上传篮球彩票</h3><p>拖入图片，或在页面非输入区域按 Ctrl+V（Mac 用 ⌘V）粘贴。选图后自动识别。</p>
   <label>选择图片<input aria-label="选择篮球彩票图片" type="file" accept="image/jpeg,image/png,image/webp" disabled={disabled} onChange={event=>{accept(event.target.files?.[0]);event.target.value="";}}/></label>
   <p>支持 JPG、PNG、WebP，单张最大 10MB。图片仅在当前设备识别，核对后保存投注内容。</p>
  </div>}
  {preview&&file&&<details className="bl-photo-tools"><summary>查看原图、旋转或框选重识</summary><TicketImageCropper src={preview} crop={crop} rotation={rotation} disabled={disabled||busy} onCrop={setCrop} onRotate={setRotation}/><button type="button" disabled={disabled||busy} onClick={()=>void scan(file,crop,rotation)}>{crop?"识别框选票面":"重新识别整张照片"}</button></details>}
  {busy&&<button type="button" onClick={cancel}>取消识别</button>}
  {progress&&<p role="status" aria-live="polite">{progress}</p>}{error&&<p role="alert" className="actual-error">{error}</p>}
  {tickets.length>0&&<div className="ticket-candidates" aria-label="选择篮球票面">{tickets.map((ticket,index)=><button key={index} type="button" disabled={disabled||busy} aria-pressed={selected===index} onClick={()=>chooseTicket(ticket,index)}>第 {index+1} 张 · {ticket.sport==='basketball'?'篮球':'标题待核对'} · {ticket.passType||"过关待核对"} · {ticket.amount===undefined?'金额待核对':`¥${ticket.amount}`}</button>)}</div>}
  {tickets[selected]&&<>
   {tickets[selected].warnings?.length>0&&<details><summary>查看识别提醒（{tickets[selected].warnings.length}）</summary><ul className="actual-notice">{tickets[selected].warnings.map((warning:string,index:number)=><li key={index}>{warning}</li>)}</ul></details>}
   <details><summary>核对识别原文</summary><label>识别文字<textarea id={rawTextId} aria-label="篮球票面识别原文" rows={8} value={raw} disabled={disabled||busy} onChange={event=>{setRaw(event.target.value);callbacks.current.onTicket(null);}}/></label><button type="button" disabled={disabled||busy} onClick={()=>{const parsed=parseBasketballTicketCandidates(raw);if(parsed.length!==1){setError("请保留一张完整票面的文字后重新解析。");return;}setTickets(previous=>previous.map((ticket,index)=>index===selected?parsed[0]:ticket));chooseTicket(parsed[0],selected);setError("");}}>重新解析本张票面</button></details>
  </>}
 </section>;
}
