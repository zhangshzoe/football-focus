// All decoding, preprocessing and recognition remains inside local, terminable workers.
importScripts('/ocr/tesseract.min.js','/ocr/ticket-image.js?v=20261206-complete-paper','/ocr/ticket-price-rows.js?v=20261206-symbol-prices');
async function prepare(data,rotation,crop,readFooterDates){
 const bitmap=await createImageBitmap(new Blob([data]));
 try{
  const g=TicketOcrImage.geometry(bitmap.width,bitmap.height,rotation,crop);
  const rotated=new OffscreenCanvas(g.width,g.height),ctx=rotated.getContext('2d');
  ctx.translate(g.width/2,g.height/2);ctx.rotate(rotation*Math.PI/180);ctx.drawImage(bitmap,-bitmap.width/2,-bitmap.height/2);
  // Detect bands on a small color preview before grayscale removes them.
  const probeScale=Math.min(1,1000/Math.max(g.cropWidth,g.cropHeight));
  const probe=new OffscreenCanvas(Math.max(1,Math.round(g.cropWidth*probeScale)),Math.max(1,Math.round(g.cropHeight*probeScale))),probeCtx=probe.getContext('2d',{willReadFrequently:true});
  probeCtx.drawImage(rotated,g.x,g.y,g.cropWidth,g.cropHeight,0,0,probe.width,probe.height);
  const preview=probeCtx.getImageData(0,0,probe.width,probe.height);
  const fullRegions=crop?[{x:0,y:0,width:1,height:1}]:TicketOcrImage.regions(preview);
  const regions=crop?fullRegions:fullRegions.map(r=>TicketOcrImage.content(preview,r));
  const images=[],footers=[],fallbacks=[],shadowImages=[];
  for(let index=0;index<regions.length;index++){
  const region=regions[index];
  const sw=g.cropWidth*region.width,sh=g.cropHeight*region.height;
  // Each ticket gets its own resolution budget, so a wide four-ticket photo
  // does not shrink the printed glyphs to fit one page.
  const scale=Math.min(3,2600/Math.max(sw,sh));
  const padding=Math.abs(region.slope||0)*sh*scale/2;
  const canvas=new OffscreenCanvas(Math.max(1,Math.round(sw*scale+padding*2)),Math.max(1,Math.round(sh*scale)));
  const out=canvas.getContext('2d',{willReadFrequently:true});out.fillStyle='#fff';out.fillRect(0,0,canvas.width,canvas.height);
  out.save();out.transform(1,0,-(region.slope||0),1,padding+(region.slope||0)*sh*scale/2,0);
  out.drawImage(rotated,g.x+region.x*g.cropWidth,g.y+region.y*g.cropHeight,sw,sh,0,0,sw*scale,sh*scale);out.restore();
  const pixels=out.getImageData(0,0,canvas.width,canvas.height),hist=new Uint32Array(256);
  for(let i=0;i<pixels.data.length;i+=4){const v=Math.round(.299*pixels.data[i]+.587*pixels.data[i+1]+.114*pixels.data[i+2]);hist[v]++;pixels.data[i]=v;}
  const count=canvas.width*canvas.height;let total=0,low=0,high=255;
  for(let i=0;i<256;i++){total+=hist[i];if(total>=count*.02){low=i;break;}}
  total=0;for(let i=255;i>=0;i--){total+=hist[i];if(total>=count*.02){high=i;break;}}
  for(let i=0;i<pixels.data.length;i+=4){const v=Math.round(Math.max(0,Math.min(255,(pixels.data[i]-low)*255/Math.max(40,high-low))));pixels.data[i]=pixels.data[i+1]=pixels.data[i+2]=v;pixels.data[i+3]=255;}
  out.putImageData(pixels,0,0);
  images.push(new Uint8Array(await (await canvas.convertToBlob({type:'image/png'})).arrayBuffer()));
  // Footer is read once, separately, and can contribute only a validated
  // printed timestamp. Its barcode and contribution amounts never enter
  // the body text used for ticket parsing.
  const full=fullRegions[index];
  const fullWidth=g.cropWidth*full.width,fullHeight=g.cropHeight*full.height,fullScale=Math.min(3,2600/Math.max(fullWidth,fullHeight)),fullCanvas=new OffscreenCanvas(Math.max(1,Math.round(fullWidth*fullScale)),Math.max(1,Math.round(fullHeight*fullScale))),fullContext=fullCanvas.getContext('2d',{willReadFrequently:true});
  fullContext.drawImage(rotated,g.x+full.x*g.cropWidth,g.y+full.y*g.cropHeight,fullWidth,fullHeight,0,0,fullCanvas.width,fullCanvas.height);
  // Keep the complete unsheared ticket as a candidate. A content boundary
  // or estimated tilt must never erase a more complete ordinary reading.
  const fullPixels=fullContext.getImageData(0,0,fullCanvas.width,fullCanvas.height),gray=new Uint8Array(fullCanvas.width*fullCanvas.height),distribution=new Uint32Array(256);
  for(let i=0;i<gray.length;i++){const p=i*4,v=Math.round(.299*fullPixels.data[p]+.587*fullPixels.data[p+1]+.114*fullPixels.data[p+2]);gray[i]=v;distribution[v]++;}
  let cumulative=0,lo=0,hi=255;for(let i=0;i<256;i++){cumulative+=distribution[i];if(cumulative>=gray.length*.02){lo=i;break;}}cumulative=0;for(let i=255;i>=0;i--){cumulative+=distribution[i];if(cumulative>=gray.length*.02){hi=i;break;}}
  for(let i=0;i<gray.length;i++){const p=i*4,v=Math.max(0,Math.min(255,(gray[i]-lo)*255/Math.max(40,hi-lo)));fullPixels.data[p]=fullPixels.data[p+1]=fullPixels.data[p+2]=v;fullPixels.data[p+3]=255;}fullContext.putImageData(fullPixels,0,0);
  fallbacks.push(new Uint8Array(await (await fullCanvas.convertToBlob({type:'image/png'})).arrayBuffer()));
  // Local background normalization offers a separate reading for shadows.
  // Keep it separate because faint thermal print may prefer the plain one.
  const iw=fullCanvas.width,ih=fullCanvas.height,stride=iw+1,integral=new Float64Array(stride*(ih+1));
  for(let y=0;y<ih;y++){let sum=0;for(let x=0;x<iw;x++){sum+=gray[y*iw+x];integral[(y+1)*stride+x+1]=integral[y*stride+x+1]+sum;}}
  const radius=Math.max(12,Math.round(iw*.035));
  for(let y=0;y<ih;y++)for(let x=0;x<iw;x++){const x1=Math.max(0,x-radius),x2=Math.min(iw,x+radius+1),y1=Math.max(0,y-radius),y2=Math.min(ih,y+radius+1),mean=(integral[y2*stride+x2]-integral[y1*stride+x2]-integral[y2*stride+x1]+integral[y1*stride+x1])/((x2-x1)*(y2-y1)),v=Math.max(0,Math.min(255,(gray[y*iw+x]-mean+40)*255/65)),p=(y*iw+x)*4;fullPixels.data[p]=fullPixels.data[p+1]=fullPixels.data[p+2]=v;}
  fullContext.putImageData(fullPixels,0,0);shadowImages.push(new Uint8Array(await (await fullCanvas.convertToBlob({type:'image/png'})).arrayBuffer()));
  if(readFooterDates&&!crop&&full.y+full.height-region.y-region.height>.12){
   const footerY=full.y+full.height*.82,fh=g.cropHeight*full.height*.18,fw=g.cropWidth*full.width,fs=Math.min(3,1600/fw);
   const footer=new OffscreenCanvas(Math.max(1,Math.round(fw*fs)),Math.max(1,Math.round(fh*fs))),fc=footer.getContext('2d');
   fc.fillStyle='#fff';fc.fillRect(0,0,footer.width,footer.height);fc.drawImage(rotated,g.x+full.x*g.cropWidth,g.y+footerY*g.cropHeight,fw,fh,0,0,footer.width,footer.height);
   footers.push(new Uint8Array(await (await footer.convertToBlob({type:'image/png'})).arrayBuffer()));
  }else footers.push(null);
  }
  return {images,footers,fallbacks,shadowImages,skews:fullRegions.map(r=>TicketOcrImage.deskew(preview,r)),ticketRects:fullRegions.map(r=>({x:(g.x+r.x*g.cropWidth)/g.width,y:(g.y+r.y*g.cropHeight)/g.height,width:r.width*g.cropWidth/g.width,height:r.height*g.cropHeight/g.height})),autoCropped:regions.length>1||regions[0].y>0};
 }finally{bitmap.close();}
}
async function correctTextAngle(bytes,degrees){
 const bitmap=await createImageBitmap(new Blob([bytes]));
 try{const angle=degrees*Math.PI/180,c=Math.abs(Math.cos(angle)),s=Math.abs(Math.sin(angle)),canvas=new OffscreenCanvas(Math.ceil(bitmap.width*c+bitmap.height*s),Math.ceil(bitmap.width*s+bitmap.height*c)),ctx=canvas.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.translate(canvas.width/2,canvas.height/2);ctx.rotate(angle);ctx.drawImage(bitmap,-bitmap.width/2,-bitmap.height/2);return new Uint8Array(await(await canvas.convertToBlob({type:'image/png'})).arrayBuffer());}finally{bitmap.close();}
}
self.onmessage=async({data:message})=>{
 let worker,numericWorker,numericUnavailable=false,reviewing=false,position='';
 try{
  const {data,rotation=0,crop}=message;
  self.postMessage({progress:'正在处理票面…'});
  const images=await prepare(data,rotation,crop,message.readFooterDates!==false);
  worker=await Tesseract.createWorker('chi_sim',1,{workerPath:new URL('/ocr/worker.min.js',self.location.origin).href,corePath:new URL('/ocr/core',self.location.origin).href,langPath:new URL('/ocr/lang',self.location.origin).href,workerBlobURL:false,errorHandler:()=>{},logger:event=>{const labels={'loading tesseract core':'加载识别引擎','initializing tesseract':'初始化识别','loading language traineddata':'加载本地模型','initializing api':'初始化识别','recognizing text':reviewing?'复核票面文字':'识别票面文字'};self.postMessage({progress:`${position}${labels[event.status]||'正在识别'} ${Math.round((event.progress||0)*100)}%`});}});
  const recognized=[],roiEvidence=[],readings=[],roiReadings=[];
  for(let index=0;index<images.images.length;index++){
   reviewing=false;position=images.images.length>1?'第 '+(index+1)+' / '+images.images.length+' 张 · ':'';
   self.postMessage({progress:images.images.length>1?`正在识别第 ${index+1} / ${images.images.length} 张票…`:'正在识别票面文字…'});
   await worker.setParameters({tessedit_pageseg_mode:'3',preserve_interword_spaces:'1'});
   let bestImage=images.fallbacks[index];
   let best=(await worker.recognize(bestImage,{rotateAuto:true},{blocks:true})).data;
   const candidates=[{result:best,image:bestImage,method:'whole-ticket-auto'}];
   self.postMessage({progress:'正在复核票面文字…'});
   reviewing=true;
   await worker.setParameters({tessedit_pageseg_mode:'6'});
   const alternate=(await worker.recognize(images.fallbacks[index],{rotateAuto:true},{blocks:true})).data;
   candidates.push({result:alternate,image:images.fallbacks[index],method:'whole-ticket-block'});
   if(TicketOcrImage.score(alternate)>TicketOcrImage.score(best))best=alternate;
   if(TicketOcrImage.score(best)<130){
    const shadow=(await worker.recognize(images.shadowImages[index],{rotateAuto:true},{blocks:true})).data;
    candidates.push({result:shadow,image:images.shadowImages[index],method:'shadow-normalized-block'});
    if(TicketOcrImage.score(shadow)>TicketOcrImage.score(best)){best=shadow;bestImage=images.shadowImages[index];}
   }
   if(TicketOcrImage.score(best)<130){
    const cropped=(await worker.recognize(images.images[index],{rotateAuto:true},{blocks:true})).data;
    candidates.push({result:cropped,image:images.images[index],method:'ticket-body-block'});
    if(TicketOcrImage.score(cropped)>TicketOcrImage.score(best)){best=cropped;bestImage=images.images[index];}
   }
   if(TicketOcrImage.score(best)<130&&images.skews[index]){
    self.postMessage({progress:position+'正在校正倾斜文字…'});
    const alignedImage=await correctTextAngle(images.fallbacks[index],images.skews[index]);
    const aligned=(await worker.recognize(alignedImage,{rotateAuto:false},{blocks:true})).data;
    candidates.push({result:aligned,image:alignedImage,method:'text-line-deskew-block'});
    if(TicketOcrImage.score(aligned)>TicketOcrImage.score(best)){best=aligned;bestImage=alignedImage;}
   }
   readings.push(candidates.map(c=>({text:c.result.text||'',confidence:c.result.confidence||0,method:c.method})));
   const rows=candidates.flatMap(candidate=>TicketOcrPriceRows.rows(candidate.result).map(row=>({...row,candidate}))).slice(0,18);
   const evidence=[],attempts=[];
   if(rows.length&&!numericUnavailable){
    try{
    self.postMessage({progress:position+'正在放大复读选项和赔率…'});
    if(!numericWorker)numericWorker=await Tesseract.createWorker('eng',1,{workerPath:new URL('/ocr/worker.min.js',self.location.origin).href,corePath:new URL('/ocr/core',self.location.origin).href,langPath:new URL('/ocr/lang',self.location.origin).href,workerBlobURL:false,errorHandler:()=>{}});
    await numericWorker.setParameters({tessedit_pageseg_mode:'7',tessedit_char_whitelist:''});
    for(const row of rows){
     try{
     const box=row.numberBbox||row.bbox,pad=Math.max(2,Math.round((box.y1-box.y0)*.08));
     // Tesseract's boxes belong to its deskewed image. Apply the same exact
     // deskew before its rectangle crop, rather than cropping the original.
     const rectangle={left:Math.max(0,box.x0-pad),top:Math.max(0,box.y0-pad),width:Math.round(box.x1-box.x0+pad*2),height:Math.round(box.y1-box.y0+pad*2)};
     await numericWorker.setParameters({tessedit_char_whitelist:row.isolatedPrice?'0123456789.':''});
     const read=(await numericWorker.recognize(row.candidate.image,{rotateRadians:row.candidate.result.rotateRadians||0,rectangle})).data;
     const text=read.text.trim();
     const {candidate,...context}=row;
     attempts.push({matchCode:row.matchCode,pick:row.pick,sourceText:row.sourceText,text,confidence:read.confidence||0,readingMethod:candidate.method,markerExcluded:Boolean(row.numberBbox),separatorAssumed:Boolean(row.separatorAssumed)});
     if(read.confidence>=80&&/^@?\d{1,3}\.\d{2,3}$/.test(text))evidence.push({...context,text,confidence:read.confidence,method:'isolated-numeric-row',readingMethod:candidate.method,markerExcluded:Boolean(row.numberBbox),separatorAssumed:Boolean(row.separatorAssumed)});
     }catch{ /* A failed optional rectangle leaves the original ticket intact. */ }
    }
    }catch{numericUnavailable=true;if(numericWorker){try{await numericWorker.terminate();}catch{}numericWorker=null;}}
   }
   roiEvidence.push(evidence);
   roiReadings.push(attempts);
   if(images.footers[index]){
    self.postMessage({progress:'正在核对票尾打印时间…'});
    try{const footer=(await worker.recognize(images.footers[index],{rotateAuto:true})).data;
    const date=TicketOcrImage.printedDate(footer.text);if(date)best={...best,text:`${best.text||''}\n${date}`};}catch{ /* Optional timestamp cannot discard a recognized ticket body. */ }
   }
   recognized.push(best);
  }
  const texts=recognized.map(item=>item.text||'');
  self.postMessage({result:{text:texts.join('\n\n'),texts,confidence:recognized.reduce((sum,item)=>sum+(item.confidence||0),0)/recognized.length,regionCount:texts.length,ticketRects:images.ticketRects,readings,roiEvidence,roiReadings,autoCropped:images.autoCropped}});
 }catch(error){self.postMessage({error:String(error?.message||error)});}finally{if(worker)await worker.terminate();if(numericWorker)await numericWorker.terminate();}
};

