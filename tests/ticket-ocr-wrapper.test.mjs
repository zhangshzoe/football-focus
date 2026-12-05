import test from 'node:test';
import assert from 'node:assert/strict';
import {recognizeTicket} from '../app/ticket-ocr.js';
import {parseTicketText} from '../app/ticket-text-parser.js';
test('rejects wrong image types and oversized input before creating worker',async()=>{await assert.rejects(recognizeTicket({type:'application/pdf',size:1}),/JPEG/);await assert.rejects(recognizeTicket({type:'image/png',size:11*1024*1024}),/10MB/);});
test('aborted request creates no worker',async()=>{const c=new AbortController();c.abort();await assert.rejects(recognizeTicket({type:'image/png',size:1},{signal:c.signal}),/取消/);});
test('OCR spaces normalize only known headings; ambiguous score remains empty',()=>{const p=parseTicketText('周 日 001 胜 平 负 胜 @1.85\n周 日 002 比分 2.1@8.50\n2 串 1\n倍数 :3\n合计 :6 元');assert.deepEqual(p.legs[0].picks,[{pick:'胜',odd:1.85}]);assert.deepEqual(p.legs[1].picks,[]);assert.equal(p.amount,6);assert.equal(p.multiplier,3);});
test('malformed dates never crash or get silently repaired',()=>{assert.equal(parseTicketText('2026-99-99').date,undefined);assert.equal(parseTicketText('2026-02-31').date,undefined);});

test('active cancellation and timeout terminate worker and release preview URL',async(t)=>{
 const original={Worker:globalThis.Worker,Image:globalThis.Image,create:URL.createObjectURL,revoke:URL.revokeObjectURL};let terminated=0,revoked=0;
 globalThis.Image=class {naturalWidth=100;naturalHeight=100;set src(value){queueMicrotask(()=>this.onload());}};
 globalThis.Worker=class {constructor(){queueMicrotask(()=>ready?.());}postMessage(){}terminate(){terminated++;}};
 URL.createObjectURL=()=> 'blob:ticket-test';URL.revokeObjectURL=()=>{revoked++;};let ready;
 try{
  const controller=new AbortController(),active=new Promise(resolve=>{ready=resolve;});const promise=recognizeTicket({type:'image/png',size:1,arrayBuffer:async()=>new ArrayBuffer(1)},{signal:controller.signal});await active;controller.abort();await assert.rejects(promise,/取消/);assert.equal(terminated,1);assert.equal(revoked,1);
  t.mock.timers.enable({apis:['setTimeout']});const started=new Promise(resolve=>{ready=resolve;});const timeout=recognizeTicket({type:'image/png',size:1,arrayBuffer:async()=>new ArrayBuffer(1)});await started;t.mock.timers.tick(120000);await assert.rejects(timeout,/超时/);assert.equal(revoked,2);t.mock.timers.reset();
 }finally{globalThis.Worker=original.Worker;globalThis.Image=original.Image;URL.createObjectURL=original.create;URL.revokeObjectURL=original.revoke;}
});

// The same pure geometry and scoring code is loaded by the browser coordinator.
await import('../public/ocr/ticket-image.js');
test('crop is normalized after rotation, with bounds checked',()=>{
 const {geometry}=globalThis.TicketOcrImage;
 assert.deepEqual(geometry(400,200,90,{x:.25,y:.1,width:.5,height:.8}),{width:200,height:400,x:50,y:40,cropWidth:100,cropHeight:320});
 assert.throws(()=>geometry(400,200,90,{x:.8,y:0,width:.5,height:1}),/裁剪/);
 assert.throws(()=>geometry(400,200,30),/旋转/);
});
test('candidate choice favors printed structure over digit noise',()=>{
 const {score}=globalThis.TicketOcrImage;
 assert.ok(score({text:'周日001 胜平负 胜@1.85\n过关方式2x1 50倍 合计100元',confidence:45})>score({text:'12345678901234567890 1000',confidence:95}));
});
test('invalid crop rejected before allocating OCR resources',async()=>{
 await assert.rejects(recognizeTicket({type:'image/png',size:1},{crop:{x:0,y:0,width:0,height:1}}),/裁剪/);
});
test('successful OCR transfers bytes with rotated-preview crop and releases resources',async()=>{
 const original={Worker:globalThis.Worker,Image:globalThis.Image,create:URL.createObjectURL,revoke:URL.revokeObjectURL};let terminated=0,revoked=0,payload;
 globalThis.Image=class{naturalWidth=400;naturalHeight=200;set src(value){queueMicrotask(()=>this.onload());}};
 globalThis.Worker=class{postMessage(message,transfer){payload=message;assert.equal(transfer[0],message.data);queueMicrotask(()=>this.onmessage({data:{result:{text:'printed ticket',confidence:61}}}));}terminate(){terminated++;}};
 URL.createObjectURL=()=> 'blob:test';URL.revokeObjectURL=()=>{revoked++;};
 try{
  const crop={x:.25,y:.1,width:.5,height:.8};
  const result=await recognizeTicket({type:'image/jpeg',size:10,arrayBuffer:async()=>new ArrayBuffer(10)},{crop,rotation:90});
  assert.deepEqual(result,{text:'printed ticket',confidence:61});assert.deepEqual(payload.crop,crop);assert.equal(payload.rotation,90);assert.equal(terminated,1);assert.equal(revoked,1);
 }finally{globalThis.Worker=original.Worker;globalThis.Image=original.Image;URL.createObjectURL=original.create;URL.revokeObjectURL=original.revoke;}
});
test('candidate coverage rewards distinct bounded match codes without counting serial digit noise',()=>{
 const {score}=globalThis.TicketOcrImage;
 const base={confidence:70};
 assert.ok(score({...base,text:'周日001 周日002 周日003'})>score({...base,text:'周日001 周日001 周日001'}));
 assert.equal(score({...base,text:'周日0011234567890'}),score({...base,text:'1234567890'}));
});
