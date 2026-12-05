"use client";
import {useEffect,useRef,useState} from "react";

const formats=["image/png","image/jpeg","image/webp"];
function photo(data:DataTransfer|null){
 if(!data)return null;
 const files=[...Array.from(data.files||[]),...Array.from(data.items||[]).filter(i=>i.kind==="file"||i.type.startsWith("image/")).map(i=>i.getAsFile()).filter((f):f is File=>!!f)];
 return files.find(f=>formats.includes(f.type))||files[0]||null;
}
function fileDrag(d:DataTransfer|null){return !!d&&(Array.from(d.types||[]).includes("Files")||!!d.files?.length||Array.from(d.items||[]).some(i=>i.kind==="file"));}
const guidance="请复制图片本身或使用系统截图，再按 Ctrl+V（Mac 用 ⌘V）。也可选择本机图片。";
export default function TicketPhotoInput({onFile,disabled=false,sport="football"}:{onFile:(f:File)=>void;disabled?:boolean;sport?:"football"|"basketball"}){
 const title=sport==="basketball"?"篮球":"足球";
 const [notice,setNotice]=useState(""),[over,setOver]=useState(false),[reading,setReading]=useState(false);
 const [thumb,setThumb]=useState<{url:string;name:string}|null>(null);
 useEffect(()=>()=>{if(thumb)URL.revokeObjectURL(thumb.url);},[thumb]);
 const panel=useRef<HTMLDivElement>(null),seq=useRef(0),current=useRef({disabled,onFile});current.current={disabled,onFile};
 function accept(f:File){
   if(current.current.disabled)return;seq.current++;setReading(false);
   const ext=f.name?.match(/\.(jpg|jpeg|png|webp)$/i)?.[1].toLowerCase(),mime=f.type||(!ext?"":ext==="jpg"||ext==="jpeg"?"image/jpeg":"image/"+ext);
   if(!formats.includes(mime)||!f.size||f.size>10*1024*1024){setNotice("图片未导入。请选择非空的 JPG、PNG 或 WebP 图片，最大 10 MB。");return;}
   const image=f.type?f:new File([f],f.name,{type:mime,lastModified:f.lastModified});
   setThumb({url:URL.createObjectURL(image),name:image.name||"剪贴板图片"});setNotice("图片已接收。识别进度与核对结果显示在下方。");current.current.onFile(image);
 }
 useEffect(()=>{
   function paste(e:ClipboardEvent){if(current.current.disabled||e.defaultPrevented)return;const target=e.target as HTMLElement|null;
     if(target?.closest?.('input:not([type=file]),textarea,select,[contenteditable]:not([contenteditable="false"])'))return;
     const f=photo(e.clipboardData);if(f){e.preventDefault();accept(f);}
     else setNotice("剪贴板没有可用的图片文件。"+guidance);
   }
   function drag(e:DragEvent){if(fileDrag(e.dataTransfer)||(e.dataTransfer?.types?.includes("text/uri-list")&&!(e.target as HTMLElement|null)?.closest?.('input,textarea,select,[contenteditable]'))){e.preventDefault();if(e.dataTransfer)e.dataTransfer.dropEffect=current.current.disabled?"none":"copy";}}
   function drop(e:DragEvent){
     const d=e.dataTransfer;if(!fileDrag(d)){
       const target=e.target as HTMLElement|null;
       if(!e.defaultPrevented&&!target?.closest?.('input,textarea,select,[contenteditable]:not([contenteditable="false"])')&&
         (d?.types?.includes("text/uri-list")||/<img\b/i.test(d?.getData?.("text/html")||""))){
         e.preventDefault();setNotice("只收到链接，没有收到图片文件。"+guidance);
       }
       return;
     }e.preventDefault();setOver(false);
     if(current.current.disabled){setNotice("当前记录正在保存，请稍后导入图片。");return;}
     const f=photo(d);if(f)accept(f);else setNotice("未收到图片文件。请先将图片保存到本机，再拖入。");
   }
   document.addEventListener("paste",paste);document.addEventListener("dragover",drag);document.addEventListener("drop",drop);
   return()=>{seq.current++;document.removeEventListener("paste",paste);document.removeEventListener("dragover",drag);document.removeEventListener("drop",drop);};
 },[]);
 async function clipboard(){
   if(disabled||reading)return;
   const job=++seq.current;setNotice("");setReading(true);
   try{
     if(!navigator.clipboard?.read){setNotice("浏览器不支持按钮读取剪贴板。"+guidance);return;}
     const items=await navigator.clipboard.read();if(job!==seq.current)return;
     for(const item of items){const kind=formats.find(t=>item.types.includes(t));if(!kind)continue;const blob=await item.getType(kind);if(job===seq.current)accept(new File([blob],"剪贴板图片."+kind.split("/")[1],{type:kind}));return;}
     setNotice("剪贴板没有可用的图片。"+guidance);
   }catch{if(job===seq.current)setNotice("浏览器未允许按钮读取剪贴板。"+guidance);}
   finally{if(job===seq.current)setReading(false);}
 }
 return <div ref={panel} className={"football-photo-intake"+(over?" is-dragging":"")} role="group" aria-label={"导入"+title+"票图片"} tabIndex={0}
   onDragOver={e=>{if(fileDrag(e.dataTransfer)&&!disabled)setOver(true);}} onDragLeave={e=>{if(!e.relatedTarget||!(e.relatedTarget instanceof Node)||!e.currentTarget.contains(e.relatedTarget))setOver(false);}}
   onDrop={e=>{setOver(false);if(!fileDrag(e.dataTransfer)){e.preventDefault();setNotice("拖入的是文字或链接。"+guidance);}}}>
   <strong>{"从"+title+"票照片生成实购草稿"}</strong><p>拖入照片，或粘贴截图。页面会填写场次、选项、成交 SP 和金额，你可以直接修改。</p>
   <div className="football-photo-actions"><label className="football-file-button"><span>{thumb?"换一张照片":"选择票面照片"}</span><input aria-label={"选择"+title+"票图片"} type="file" accept="image/png,image/jpeg,image/webp" disabled={disabled} onChange={e=>{const f=e.target.files?.[0];if(f)accept(f);e.target.value="";}}/></label><button type="button" disabled={disabled||reading} onClick={()=>void clipboard()}>{reading?"正在读取剪贴板…":"粘贴图片"}</button></div>
   <small>JPG、PNG、WebP · 最大 10 MB · 支持 Ctrl+V 或 ⌘V · 照片在本机识别</small>{notice&&<p role="status">{notice}</p>}
   {thumb&&<div className="football-photo-received"><img src={thumb.url} alt={"刚导入的"+title+"票预览"}/><span>{thumb.name}</span></div>}
 </div>;
}

