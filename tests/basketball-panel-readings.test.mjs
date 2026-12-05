import test from 'node:test';
import assert from 'node:assert/strict';
import {readBasketballTicketPanel as read,parseBasketballTicketCandidates as parse} from '../app/basketball/ticket-parser.js';
const primary='竞彩篮球混合过关\n第2702061期\n2x1 5倍\n周六301 大小分 预设总分:174 ,3\n客队:测试甲 Vs 主队:测试乙\n大@1.740元\n周六302 胜负\n客队:测试丙 Vs 主队:测试丁\n负81 .080元\n本票最高可能固定奖金:18 .80元';
const independent='过关方式2x1 5倍 合计10元\n周六301 大小分 预设总分:174.5\n大@1.740元\n周六302 胜负\n负81.080元\n本票最高可能固定奖金:18.80元';
test('same panel labelled amount and visible selection price can complete a basketball draft without guessing lines or purchase time',()=>{
 const [p]=read(primary,[{text:independent}]);assert.equal(p.amount,10);assert.equal(p.multiplier,5);
 assert.deepEqual(p.legs.map(l=>l.picks.map(x=>x.odd)),[[1.74],[1.08]]);assert.equal(p.legs[1].picks[0].oddEvidence,'same-option-read-and-printed-maximum');
 assert.equal(p.legs[0].totalLine,undefined);assert.deepEqual(p.legs[0].totalLineCandidates,[174.3,174.5]);assert.equal(p.purchasedAt,undefined);
 assert.equal(p.checks.find(c=>c.code==='printed-return').status,'verified');
});
test('missing digits, labelled conflicts or a mismatched printed maximum do not silently complete an SP',()=>{
 for(const changed of [independent.replace('负81.080','负模糊'),independent.replace('18.80','18.50')]){
  const [p]=read(primary.replace('负81 .080','负模糊').replace('18 .80','18.50'),[changed]);assert.equal(p.legs[1].picks[0].odd,undefined);
 }
 const [conflict]=read(primary.replace('负81 .080','负@1.080'),[independent.replace('负81.080','负@1.050')]);
 assert.equal(conflict.legs[1].picks[0].odd,undefined);assert.equal(conflict.legs[1].picks[0].oddConflict,true);
});
test('readings with another fixture, date, period, pass or multiple physical tickets cannot supply metadata',()=>{
 for(const source of [independent.replace('周六302','周六303'),'2027-02-07\n'+independent,'第2702071期\n'+independent,independent.replace('2x1','3x1'),independent+'\n竞彩篮球胜负\n周六301 胜负\n胜@1.8元']){
  assert.equal(read(primary,[source])[0].amount,undefined);
 }
 assert.deepEqual(read(primary,[]),parse(primary));
});
