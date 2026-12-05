import test from 'node:test';
import assert from 'node:assert/strict';
await import('../public/ocr/ticket-price-rows.js');
const lines=texts=>({blocks:[{paragraphs:[{lines:texts.map((text,i)=>({text,bbox:{x0:1,x1:120,y0:i*20,y1:i*20+15}}))}]}]});
test('price rows stay with their physical match and exclude summaries',()=>{
 const result=globalThis.TicketOcrPriceRows.rows(lines(['周六012 让球胜平负','主队:甲队 VS 客队:乙队','负81.620元','周六014 总进球数','(2)@4.150元+(3)83;450元','本票最高固定奖金:300.00元','单倍注数:3x1*2注','条码123456789']));
 assert.deepEqual(result.map(x=>[x.matchCode,x.sourceText]),[['周六012','负81.620元'],['周六014','(2)@4.150元+(3)83;450元']]);
});
test('missing geometry or match boundary never creates detached price evidence',()=>{
 assert.deepEqual(globalThis.TicketOcrPriceRows.rows(lines(['负81.620元'])),[]);
 assert.deepEqual(globalThis.TicketOcrPriceRows.rows({blocks:[]}),[]);
});
test('symbol geometry separates two total-goal prices without copying either option into its SP crop',()=>{
 const text='(2)@4.150元+(3)83.450元',symbols=[...text].map((text,i)=>({text,bbox:{x0:i*10,x1:i*10+9,y0:30,y1:45}}));
 const page=lines(['周六014 总进球数',text]);page.blocks[0].paragraphs[0].lines[1].words=[{text,symbols}];
 const result=globalThis.TicketOcrPriceRows.rows(page);
 assert.deepEqual(result.map(r=>r.sourceText),['(2)@4.150元','(3)83.450元']);
 assert.equal(result[0].bbox.x0,30);assert.equal(result[0].bbox.x1,89);assert.equal(result[0].isolatedPrice,true);
});
