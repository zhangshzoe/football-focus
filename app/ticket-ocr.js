// Tesseract v7 local assets; no image is uploaded or sent to an external service.
/**
 * @param {File} file
 * @param {{crop?:{x:number,y:number,width:number,height:number},rotation?:0|90|180|270,onProgress?:(text:string)=>void,signal?:AbortSignal}} options Crop is normalized in the rotated preview.
 * @returns {Promise<{text:string,confidence:number,texts?:string[],readings?:Array<Array<{text:string,confidence:number,method:string}>>,regionCount?:number,autoCropped?:boolean,roiEvidence?:Array<Array<{matchCode:string,sourceText?:string,text:string,confidence?:number}>>,ticketRects?:Array<{x:number,y:number,width:number,height:number}>}>}
 */
export async function recognizeTicket(file,{crop,rotation=0,onProgress=()=>{},signal}={}) {
 if(!file||!['image/jpeg','image/png','image/webp'].includes(file.type))throw new Error('请选择 JPEG、PNG 或 WebP 图片');
 if(file.size>10*1024*1024)throw new Error('图片不能超过10MB');
 if(signal?.aborted)throw new Error('识别已取消');
 if(![0,90,180,270].includes(rotation))throw new Error('旋转角度无效');
 if(crop&&(!['x','y','width','height'].every(k=>Number.isFinite(crop[k]))||crop.x<0||crop.y<0||crop.width<=0||crop.height<=0||crop.x+crop.width>1.000001||crop.y+crop.height>1.000001))throw new Error('裁剪范围无效');
 let worker,url,timer,deadline,refreshTimeout,abortHandler,closed=false;
 const stop=()=>{closed=true;worker?.terminate();worker=null;};
 const cancellation=new Promise((_,reject)=>{const timeout=()=>{stop();reject(new Error('识别超时，请裁剪票面后重试'));};abortHandler=()=>{stop();reject(new Error('识别已取消'));};signal?.addEventListener('abort',abortHandler,{once:true});refreshTimeout=()=>{clearTimeout(timer);timer=setTimeout(timeout,120000);};refreshTimeout();deadline=setTimeout(timeout,360000);});
 const work=(async()=>{
  url=URL.createObjectURL(file);
  const dimensions=await new Promise((resolve,reject)=>{const image=new Image();image.onload=()=>resolve({width:image.naturalWidth,height:image.naturalHeight});image.onerror=()=>reject(new Error('图片无法读取'));image.src=url;});
  if(dimensions.width*dimensions.height>20_000_000)throw new Error('图片不能超过2000万像素，请先裁剪');
  if(closed)throw new Error('识别已取消');
  const data=await file.arrayBuffer();
  if(closed)throw new Error('识别已取消');
  worker=new Worker('/ocr/ticket-worker.js?v=20261206-football-draft');
  return await new Promise((resolve,reject)=>{
   worker.onerror=()=>reject(new Error('本地OCR资源加载失败，请刷新后重试'));
   worker.onmessage=({data})=>{if(closed)return;if(data.progress){refreshTimeout();onProgress(data.progress);}else if(data.error)reject(new Error(data.error));else if(data.result)resolve(data.result);};
   worker.postMessage({data,crop,rotation},[data]);
  });
 })();
 try{return await Promise.race([work,cancellation]);}finally{clearTimeout(timer);clearTimeout(deadline);signal?.removeEventListener('abort',abortHandler);stop();if(url)URL.revokeObjectURL(url);}
}
