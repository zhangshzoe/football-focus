import test from 'node:test';
import assert from 'node:assert/strict';
import {readTicketPanel} from '../app/ticket-panel-reading.js';
const all='竞彩足球混合过关\n过关方式 2x1 5倍 合计20元\n第1场周六008 让球胜平负 主队受让1球\n平83.220元\n第2场周六012 比分\n(1:1)@7.500元+(1;2)86.750元\n单倍注数:2x1*2注;共2注\n最高可能固定奖金:241.50元';
const another=all.replace('平83.220元','2     平93,220元').replace('(1;2)86.750','(1:2)66.750');
test('independent complete ticket readings validate winning maxima but never invent a smaller score price',()=>{
 const [d]=readTicketPanel(all,[],[{text:another}]);assert.equal(d.legs[0].picks[0].odd,3.22);
 const p=d.legs[1].picks;assert.deepEqual(p.map(x=>x.pick),['1:1','1:2']);assert.equal(p[0].odd,7.5);assert.equal(p[1].odd,undefined);
});
test('an explicit independent reading may resolve its own lower price, and conflicts stay unresolved',()=>{
 const [d]=readTicketPanel(all,[],[{text:another.replace('66.750元','@6.750元')}]);
 assert.equal(d.legs[1].picks[1].odd,6.75);
 const both=another.replace('66.750元','@6.500元');
 const [conflict]=readTicketPanel(all.replace('86.750元','@6.750元'),[],[{text:both}]);
 assert.equal(conflict.legs[1].picks[1].odd,undefined);
});
test('another date, different fixture, or two different physical tickets cannot supply fields',()=>{
 const base='2026-12-05\n'+all.replace('5倍 合计20元','');
 assert.equal(readTicketPanel(base,[],[{text:'2026-12-06\n'+another}])[0].amount,undefined);
 assert.equal(readTicketPanel(base,[],[{text:another.replace('周六008','周六009')}])[0].amount,undefined);
 assert.equal(readTicketPanel(base,[],[{text:another+'\n'+another}])[0].amount,undefined);
});
test('a clipped delimiter in a lower price needs same-option optical digits AND a unique amount-consistent interpretation',()=>{
 const row={matchCode:'周六012',method:'isolated-numeric-row',isolatedPrice:true,markerExcluded:true,separatorAssumed:true,text:'6.750',sourceText:'(1;2)86,750元',confidence:90};
 const price=(r,text=all)=>readTicketPanel(text,[r],[{text:another}])[0].legs[1].picks[1].odd;
 assert.equal(price(row),6.75);
 for(const patch of [{matchCode:'周六008'},{sourceText:'(1:1)86,750元'},{confidence:76},{text:'6.500'},{isolatedPrice:false}])assert.equal(price({...row,...patch}),undefined);
});
