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
test('an unreadable next match boundary cannot attach its SP to the preceding match',()=>{
 const result=globalThis.TicketOcrPriceRows.rows(lines(['第1场周六019 让球胜平负','平@3.220元','第2场 编号未识别 比分','(1:1)@7.500元']));
 assert.deepEqual(result.map(x=>x.matchCode),['周六019']);
 const unknown=globalThis.TicketOcrPriceRows.rows(lines(['第1场周六019 让球胜平负','平@3.220元','第2场周交023 比分','(1;2)66.750元']));
 assert.deepEqual(unknown.map(x=>x.matchCode),['周六019','周?023']);
});
test('symbol geometry separates two total-goal prices without copying either option into its SP crop',()=>{
 const text='(2)@4.150元+(3)83.450元',symbols=[...text].map((text,i)=>({text,bbox:{x0:i*10,x1:i*10+9,y0:30,y1:45}}));
 const page=lines(['周六014 总进球数',text]);page.blocks[0].paragraphs[0].lines[1].words=[{text,symbols}];
 const result=globalThis.TicketOcrPriceRows.rows(page);
 assert.deepEqual(result.map(r=>r.sourceText),['(2)@4.150元','(3)83.450元']);
 assert.equal(result[0].bbox.x0,30);assert.equal(result[0].bbox.x1,89);assert.equal(result[0].isolatedPrice,true);
 assert.equal(result[0].numberBbox.x0,40);assert.equal(result[0].separatorAssumed,false);
 assert.equal(result[1].separatorAssumed,true);
});
