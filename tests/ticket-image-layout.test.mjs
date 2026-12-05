import test from 'node:test';
import assert from 'node:assert/strict';
await import('../public/ocr/ticket-image.js');
const {regions}=globalThis.TicketOcrImage;
function photo(width,height,bands=[]){
 const data=new Uint8ClampedArray(width*height*4).fill(240);
 for(const {x,y=20,w=7,h=height-40,slant=0} of bands)for(let row=y;row<Math.min(height,y+h);row++){
  const left=Math.round(x+slant*(row-y)/h);
  for(let col=left;col<Math.min(width,left+w);col++)data.set([150,88,80,255],(row*width+col)*4);
 }
 return {width,height,data};
}
test('four neighboring security bands produce four ordered independent ticket crops',()=>{
 const result=regions(photo(1000,600,[{x:240},{x:470},{x:700},{x:930}]));
 assert.equal(result.length,4);
 assert.ok(result.every(r=>r.width>.2&&r.width<.3&&r.height>.9));
 assert.ok(result[0].x<.03);
 for(let i=1;i<4;i++)assert.ok(result[i].x>result[i-1].x);
});
test('slanted long security bands remain separable',()=>{
 const result=regions(photo(1000,600,[{x:220,slant:20,w:15},{x:450,slant:20,w:15},{x:680,slant:20,w:15},{x:910,slant:20,w:15}]));
 assert.equal(result.length,4);
});
test('portrait ticket security band excludes monitor above the ticket',()=>{
 const result=regions(photo(600,1000,[{x:540,y:380,w:24,h:620}]));
 assert.equal(result.length,1);
 assert.ok(result[0].y>.3&&result[0].y<.38);
 assert.equal(result[0].width,1);
 assert.equal(result[0].y+result[0].height,1);
});
test('short red lettering and irregular red objects do not divide tickets',()=>{
 const full=[{x:0,y:0,width:1,height:1}];
 assert.deepEqual(regions(photo(1000,600,[{x:240,h:50},{x:470,h:50},{x:700,h:50}])),full);
 assert.deepEqual(regions(photo(1000,600,[{x:100},{x:300},{x:900}])),full);
 assert.deepEqual(regions(photo(1000,600)),full);
});
test('正文裁剪保留连续宽文字行，排除下方窄星号区域',()=>{
 const image=photo(400,900,[{x:370,w:12}]);
 const black=(x,y,width,height)=>{for(let row=y;row<y+height;row++)for(let col=x;col<x+width;col++)image.data.set([35,35,35,255],(row*400+col)*4);};
 for(let y=100;y<400;y+=25){black(40,y,50,5);black(150,y,50,5);black(250,y,50,5);}
 for(let y=440;y<840;y+=25)black(40,y,40,5);
 const result=globalThis.TicketOcrImage.content(image,{x:0,y:0,width:1,height:1});
 assert.ok(result.y<100/900);
 assert.ok(result.y+result.height<450/900);
 assert.ok(result.height>250/900);
});
test('warm yellow paper alone cannot be mistaken for a red security band',()=>{
 const image=photo(500,900);
 for(let i=0;i<image.data.length;i+=4)image.data.set([224,200,148,255],i);
 assert.deepEqual(regions(image),[{x:0,y:0,width:1,height:1}]);
});
test('a faded sloping band cannot crop the header and first match off a portrait ticket',()=>{
 const image=photo(600,1000,[{x:545,y:610,w:20,h:390}]);
 for(let y=0;y<420;y++)for(let x=0;x<600;x++)image.data.set([50,110,190,255],(y*600+x)*4);
 for(let y=420;y<1000;y++)for(let x=100;x<540;x++)image.data.set([224,200,148,255],(y*600+x)*4);
 const [ticket]=regions(image);
 assert.ok(ticket.y>.35&&ticket.y<.42);
 assert.equal(ticket.y+ticket.height,1);
 assert.equal(ticket.width,1);
});
test('warm portrait paper remains locatable when its band is outside the photo',()=>{
 const image=photo(600,1000);
 for(let y=0;y<500;y++)for(let x=0;x<600;x++)image.data.set([50,110,190,255],(y*600+x)*4);
 for(let y=500;y<1000;y++)for(let x=80;x<600;x++)image.data.set([224,200,148,255],(y*600+x)*4);
 const [ticket]=regions(image);
 assert.ok(ticket.y>.44&&ticket.y<.5);
});
test('text alignment estimates the photographed line angle without rotating a blank image',()=>{
 const im=photo(400,600);
 assert.equal(globalThis.TicketOcrImage.deskew(im,{x:0,y:0,width:1,height:1}),0);
 for(let row=120;row<480;row+=35)for(let x=40;x<350;x++)for(let k=0;k<3;k++){
  const y=Math.round(row+x*.045)+k;im.data.set([30,30,30,255],(y*400+x)*4);
 }
 const correction=globalThis.TicketOcrImage.deskew(im,{x:0,y:0,width:1,height:1});
 assert.ok(correction<-1.5&&correction>-3.5);
});
test('footer contributes only a single valid printed timestamp',()=>{
 const {printedDate}=globalThis.TicketOcrImage;
 assert.equal(printedDate('感谢您贡献21.00元\n26/12/04 19:30:50\n1234567890'),'2026-12-04 19:30:50');
 assert.equal(printedDate('2026-12-04 19:31:13'),'2026-12-04 19:31:13');
 assert.equal(printedDate('26/02/31 19:30:50'),'');
 assert.equal(printedDate('26/12/04 29:30:50'),'');
 assert.equal(printedDate('26/12/04 19:30:50\n26/12/04 19:31:50'),'');
 assert.equal(printedDate('26/12/04'),'');
});
