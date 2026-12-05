"use client";
import {useEffect,useRef,useState} from "react";

export type TicketCrop={x:number;y:number;width:number;height:number};
export default function TicketImageCropper({src,crop,rotation,disabled,onCrop,onRotate}:{src:string;crop:TicketCrop|null;rotation:number;disabled:boolean;onCrop:(crop:TicketCrop|null)=>void;onRotate:(rotation:number)=>void}){
  const canvas=useRef<HTMLCanvasElement>(null),start=useRef<{x:number;y:number}|null>(null);
  const [ratio,setRatio]=useState(1),[error,setError]=useState("");
  useEffect(()=>{
    let cancelled=false;const image=new Image();setError("");
    image.onload=()=>{
      if(cancelled || !canvas.current)return;
      const sideways=rotation%180!==0,w=sideways?image.naturalHeight:image.naturalWidth,h=sideways?image.naturalWidth:image.naturalHeight;
      const scale=Math.min(1,1600/Math.max(w,h)),c=canvas.current;c.width=Math.round(w*scale);c.height=Math.round(h*scale);setRatio(w/h);
      const context=c.getContext("2d");if(!context)return;
      context.translate(c.width/2,c.height/2);context.rotate(rotation*Math.PI/180);context.drawImage(image,-image.naturalWidth*scale/2,-image.naturalHeight*scale/2,image.naturalWidth*scale,image.naturalHeight*scale);
    };
    image.onerror=()=>{if(!cancelled)setError("图片预览无法读取，请重新选择图片。");};image.src=src;return()=>{cancelled=true;};
  },[src,rotation]);
  const point=(event:React.PointerEvent<HTMLDivElement>)=>{const box=event.currentTarget.getBoundingClientRect();return {x:Math.max(0,Math.min(1,(event.clientX-box.left)/box.width)),y:Math.max(0,Math.min(1,(event.clientY-box.top)/box.height))};};
  const move=(event:React.PointerEvent<HTMLDivElement>)=>{if(!start.current || disabled)return;const end=point(event);onCrop({x:Math.min(start.current.x,end.x),y:Math.min(start.current.y,end.y),width:Math.abs(end.x-start.current.x),height:Math.abs(end.y-start.current.y)});};
  function numberCrop(key:keyof TicketCrop,value:number){const next={...(crop || {x:0,y:0,width:1,height:1}),[key]:Math.max(0,Math.min(1,value/100))};next.width=Math.min(next.width,1-next.x);next.height=Math.min(next.height,1-next.y);onCrop(next);}
  return <div className="ticket-cropper">
    <div className="ticket-crop-toolbar"><strong>框选需要识别的票面</strong><button type="button" disabled={disabled} onClick={()=>{onRotate((rotation+90)%360);onCrop(null);}}>旋转 90°</button><button type="button" disabled={disabled} onClick={()=>onCrop(null)}>使用整张照片</button></div>
    <p>拖动框选一张票，保留标题、过关方式、全部场次及金额。多张票也可整图识别后逐张核对。</p>
    <div className="ticket-crop-stage" style={{aspectRatio:String(ratio)}} aria-label="票面框选区域" onPointerDown={event=>{if(disabled)return;start.current=point(event);event.currentTarget.setPointerCapture(event.pointerId);onCrop(null);}} onPointerMove={move} onPointerUp={event=>{move(event);start.current=null;event.currentTarget.releasePointerCapture(event.pointerId);}} onPointerCancel={()=>{start.current=null;}}>
      <canvas ref={canvas} role="img" aria-label="原始彩票照片，可在上方框选识别区域"/>
      {crop && crop.width>0 && crop.height>0 && <div className="ticket-crop-box" style={{left:`${crop.x*100}%`,top:`${crop.y*100}%`,width:`${crop.width*100}%`,height:`${crop.height*100}%`}}><span>识别区域</span></div>}
    </div>
    <details><summary>精确调整框选范围</summary><div className="ticket-crop-numbers">{([['x','左侧'],['y','顶部'],['width','宽度'],['height','高度']] as const).map(([key,label])=><label key={key}>{label} %<input type="number" min="0" max="100" step="1" disabled={disabled} aria-label={`框选${label}百分比`} value={Math.round((crop || {x:0,y:0,width:1,height:1})[key]*100)} onChange={event=>numberCrop(key,Number(event.target.value))}/></label>)}</div></details>
    {error && <p role="alert">{error}</p>}
  </div>;
}
