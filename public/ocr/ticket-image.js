// Geometry is shared by local OCR and its tests. Crop coordinates refer to the rotated image.
(function(scope){
 function geometry(width,height,rotation=0,crop){
  if(![0,90,180,270].includes(rotation))throw new Error('旋转角度无效');
  const w=rotation%180?height:width,h=rotation%180?width:height;
  const c=crop||{x:0,y:0,width:1,height:1};
  if(!['x','y','width','height'].every(k=>Number.isFinite(c[k]))||c.x<0||c.y<0||c.width<=0||c.height<=0||c.x+c.width>1.000001||c.y+c.height>1.000001)throw new Error('裁剪范围无效');
  return {width:w,height:h,x:Math.floor(c.x*w),y:Math.floor(c.y*h),cropWidth:Math.max(1,Math.round(c.width*w)),cropHeight:Math.max(1,Math.round(c.height*h))};
 }
 function score(data){
  const text=(data.text||'').replace(/\s/g,'');
  // Favor recoverable printed ticket structure, never handwritten arithmetic or a long serial number.
  const fields=[/周[一二三四五六日天]\d{3}(?!\d)/,/过关方式|串1|2[xX×]1/,/倍数|\d+倍/,/合计|金额/,/主队|客队/,/胜平负|比分|总进球|半全场/,/\d[.:]\d{2}.*(?:胜|平|负)|(?:胜|平|负).*\d[.:]\d{2}/];
  const codes=new Set([...text.matchAll(/周[一二三四五六日天](\d{3})(?!\d)/g)].map(match=>match[0]));
  const amount=/合计[:：]?\d+(?:\.\d{1,2})?元/.test(text)?18:0,multiplier=/\d+倍/.test(text)?12:0,pass=text.match(/(?:过关方式)?([2-8])[xX×串]1/),odds=[...text.matchAll(/(?:[胜平负大小]|[)）])[@＠8]?\d[.]\d{2,3}元/g)].length;
  return fields.reduce((n,re)=>n+(re.test(text)?12:0),0)+Math.min(8,codes.size)*8+amount+multiplier+Math.min(8,odds)*3-(pass&&codes.size<Number(pass[1])?(Number(pass[1])-codes.size)*8:0)+Math.max(0,Math.min(100,data.confidence||0))*.15;
 }
 // Printed tickets have a narrow red security band along their right edge.
 // Use it only when it spans much of the photograph. Small red lettering,
 // stamps and isolated objects must not create a ticket boundary.
 function regions(image){
  const {width:w,height:h,data}=image;
  if(w<80||h<80||!data||data.length!==w*h*4)return [{x:0,y:0,width:1,height:1}];
  // A warm ticket can sit below a blue checkout monitor, with its security
  // band partly outside the photograph or faded by glare. The first detected
  // red pixel is then inside the printed body. Check the paper boundary before
  // using a band to discard the upper part of a portrait photograph.
  let paperTop=null;
  if(w/h<.95){
   const supported=[],left=Math.floor(w*.22),right=Math.ceil(w*.78);
   for(let y=0;y<h;y++){
    let warm=0;
    for(let x=left;x<right;x++){const i=(y*w+x)*4,r=data[i],g=data[i+1],b=data[i+2];if(r>105&&g>90&&r>=g-25&&r-g<65&&r-b>18&&g-b>9)warm++;}
    if(warm>(right-left)*.58)supported.push(y);
   }
   const groups=[];let first=supported[0],last=first,count=0;
   for(const y of supported){if(y-last>h*.025){groups.push({first,last,count});first=y;count=0;}last=y;count++;}
   if(first!==undefined)groups.push({first,last,count});
   const paper=groups.filter(g=>g.last-g.first>h*.25&&g.count>(g.last-g.first)*.65).sort((a,b)=>(b.last-b.first)-(a.last-a.first))[0];
   if(paper&&paper.first>h*.12&&paper.first<h*.72)paperTop=Math.max(0,paper.first-h*.035);
  }
  const columns=new Uint32Array(w),tops=new Int32Array(w).fill(h),bottoms=new Int32Array(w).fill(-1),rightRows=new Uint32Array(h);
  const radius=Math.max(2,Math.round(w*.012)),rowMask=new Int32Array(w+1);
  for(let y=0;y<h;y++){
   rowMask.fill(0);
   for(let x=0;x<w;x++){
    const i=(y*w+x)*4,r=data[i],g=data[i+1],b=data[i+2];
    if(r>65&&r-g>18&&r-b>13&&r>g*1.12&&r-g>(r-b)*.43){rowMask[Math.max(0,x-radius)]++;rowMask[Math.min(w,x+radius+1)]--;if(x>w*.6)rightRows[y]++;}
   }
   let red=0;for(let x=0;x<w;x++){red+=rowMask[x];if(red){columns[x]++;tops[x]=Math.min(tops[x],y);bottoms[x]=y;}}
  }
  const runs=[];let start=-1;
  for(let x=0;x<=w;x++){
   const active=x<w&&columns[x]>=h*.18&&bottoms[x]-tops[x]>=h*.35;
   if(active&&start<0)start=x;
   if(!active&&start>=0){runs.push({left:start,right:x});start=-1;}
  }
  const bands=[];
  for(const run of runs){const previous=bands.at(-1);if(previous&&run.left-previous.right<w*.025)previous.right=run.right;else bands.push({...run});}
  const valid=bands.filter(b=>b.right-b.left>=Math.max(2,w*.002)&&b.right-b.left<w*.14).map(b=>{
   let top=h,bottom=-1;for(let x=b.left;x<b.right;x++){top=Math.min(top,tops[x]);bottom=Math.max(bottom,bottoms[x]);}
   return {...b,top,bottom};
  });
  const full=[{x:0,y:0,width:1,height:1}];
  if(!valid.length&&paperTop!==null)return [{x:0,y:paperTop/h,width:1,height:1-paperTop/h}];
  if(!valid.length&&w/h<.95){
   // A strongly tilted portrait band can cross too many columns to pass the
   // vertical test. Require consistent narrow red support in row blocks.
   const block=Math.max(4,Math.round(h*.02)),blocks=[];
   for(let y=0;y<h;y+=block){let supported=0;for(let row=y;row<Math.min(h,y+block);row++)if(rightRows[row]>=2&&rightRows[row]<w*.18)supported++;blocks.push(supported>=block*.55);}
   let first=-1,last=-1;
   for(let i=0;i<blocks.length;i++)if(blocks[i]){if(first<0)first=i;last=i;}
   if(first>=0&&first*block>h*.12&&(last-first+1)*block>h*.4&&blocks.slice(first,last+1).filter(Boolean).length>=(last-first+1)*.65){const y=Math.max(0,first*block-h*.025);return [{x:0,y:y/h,width:1,height:1-y/h}];}
  }
  if(!valid.length||valid.length>6)return full;
  // A single tall portrait ticket may sit below a monitor. Only crop the
  // top when the security band starts well below the photograph's top edge.
  if(valid.length===1){const b=valid[0];if(w/h>.95||b.right<w*.6||b.top<h*.12)return full;const y=Math.min(Math.max(0,b.top-h*.025),paperTop===null?h:paperTop);return [{x:0,y:y/h,width:1,height:1-y/h}];}
  const gaps=valid.slice(1).map((b,i)=>b.right-valid[i].right),sorted=[...gaps].sort((a,b)=>a-b),spacing=sorted[Math.floor(sorted.length/2)];
  if(spacing<w*.12||gaps.some(g=>g<spacing*.65||g>spacing*1.45))return full;
  const top=Math.max(0,Math.min(...valid.map(b=>b.top))-h*.025),bottom=Math.min(h,Math.max(...valid.map(b=>b.bottom))+h*.025);
  if(bottom-top<h*.4)return full;
  return valid.map((band,i)=>{
   const left=i?valid[i-1].right:Math.max(0,band.right-spacing*1.12),right=Math.min(w,band.right+w*.005);
   return {x:left/w,y:top/h,width:(right-left)/w,height:(bottom-top)/h};
  });
 }
 function content(image,region){
  const {width:w,height:h,data}=image,left=Math.floor(region.x*w),right=Math.ceil((region.x+region.width)*w),top=Math.floor(region.y*h),bottom=Math.ceil((region.y+region.height)*h),rw=right-left,rh=bottom-top;
  const active=[],redPoints=[];
  for(let y=top;y<bottom;y++){
   const values=[];for(let x=left+Math.floor(rw*.06);x<right-Math.ceil(rw*.08);x++){const i=(y*w+x)*4;values.push(.299*data[i]+.587*data[i+1]+.114*data[i+2]);}
   values.sort((a,b)=>a-b);const threshold=values[Math.floor(values.length*.8)]-55;
   let ink=0,min=right,max=left;
   for(let x=left+Math.floor(rw*.06);x<right-Math.ceil(rw*.08);x++){const i=(y*w+x)*4,v=.299*data[i]+.587*data[i+1]+.114*data[i+2];if(v<threshold){ink++;min=Math.min(min,x);max=Math.max(max,x);}}
   if(ink>rw*.065&&max-min>rw*.45)active.push(y);
   let sum=0,count=0;
   for(let x=left+Math.floor(rw*.72);x<Math.min(w,right+Math.ceil(rw*.08));x++){const i=(y*w+x)*4,r=data[i],g=data[i+1],b=data[i+2];if(r>65&&r-g>18&&r-b>13&&r>g*1.12&&r-g>(r-b)*.43){sum+=x;count++;}}
   if(count>=2&&count<rw*.25)redPoints.push({x:sum/count,y});
  }
  let slope=0;
  if(redPoints.length>rh*.3){const n=redPoints.length,sx=redPoints.reduce((s,p)=>s+p.x,0),sy=redPoints.reduce((s,p)=>s+p.y,0),sxy=redPoints.reduce((s,p)=>s+p.x*p.y,0),syy=redPoints.reduce((s,p)=>s+p.y*p.y,0);slope=(n*sxy-sx*sy)/Math.max(1,n*syy-sy*sy);if(Math.abs(slope)>.22)slope=0;}
  if(!active.length)return {...region,slope};
  const groups=[];let start=active[0],end=start;
  for(const y of active.slice(1)){if(y-end>rh*.075){groups.push({start,end});start=y;}end=y;}groups.push({start,end});
  const body=groups.find(g=>g.end-g.start>rh*.2);
  if(!body)return {...region,slope};
  const y=Math.max(top,body.start-rh*.025),endY=Math.min(bottom,body.end+rh*.025);
  return {...region,y:y/h,height:(endY-y)/h,slope};
 }
 function printedDate(text){
  const dates=new Set();
  for(const line of String(text||'').split(/\r?\n/)){
   const compact=line.replace(/\s+/g,'');
   for(const match of compact.matchAll(/(?<!\d)(20\d{2}|\d{2})[/.\-](\d{2})[/.\-](\d{2})(\d{2}):(\d{2}):(\d{2})(?!\d)/g)){
    const [,year,month,day,hour,minute,second]=match,y=year.length===2?2000+Number(year):Number(year),d=new Date(Date.UTC(y,Number(month)-1,Number(day),Number(hour),Number(minute),Number(second)));
    if(d.getUTCFullYear()===y&&d.getUTCMonth()===Number(month)-1&&d.getUTCDate()===Number(day)&&d.getUTCHours()===Number(hour)&&d.getUTCMinutes()===Number(minute)&&d.getUTCSeconds()===Number(second))dates.add(`${y}-${month}-${day} ${hour}:${minute}:${second}`);
   }
  }
  return dates.size===1?[...dates][0]:'';
 }
 function deskew(image,region){
  const {width:w,height:h,data}=image,points=[],left=Math.floor((region.x+region.width*.13)*w),right=Math.ceil((region.x+region.width*.8)*w),top=Math.floor((region.y+region.height*.2)*h),bottom=Math.ceil((region.y+region.height*.8)*h);
  for(let y=top;y<bottom;y++){
   const values=[];for(let x=left;x<right;x+=2){const i=(y*w+x)*4;values.push(.299*data[i]+.587*data[i+1]+.114*data[i+2]);}
   const sorted=[...values].sort((a,b)=>a-b),threshold=sorted[Math.floor(sorted.length*.85)]-55;
   for(let i=0;i<values.length;i++)if(values[i]<threshold)points.push({x:left+i*2,y});
  }
  if(points.length<120)return 0;
  let best=0,angle=0,level=0;
  for(let degrees=-6;degrees<=6;degrees+=.25){
   const bins=new Uint32Array(h+200),slope=Math.tan(degrees*Math.PI/180);
   for(const p of points){const y=Math.round(p.y-slope*(p.x-w/2))+100;if(y>=0&&y<bins.length)bins[y]++;}
   const strength=bins.reduce((sum,n)=>sum+n*n,0);if(degrees===0)level=strength;
   if(strength>best){best=strength;angle=degrees;}
  }
  return Math.abs(angle)>=.5&&best>level*1.01?-angle:0;
 }
 scope.TicketOcrImage={geometry,score,regions,content,printedDate,deskew};
})(globalThis);

