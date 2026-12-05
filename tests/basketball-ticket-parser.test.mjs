import test from 'node:test';
import assert from 'node:assert/strict';
import {parseBasketballTicketCandidates as parse} from '../app/basketball/ticket-parser.js';
import {parseTicketText} from '../app/ticket-text-parser.js';
const ticket=(legs,header='2x1 50倍 合计100元',count=1)=>`竞彩篮球混合过关\n第2612042期\n过关方式${header}\n${legs}\n单倍注数:2x1*${count}注;共${count}注`;

test('basketball upload retains away-first identity, exact total line and explicit SP',()=>{
 const text=ticket('周五303 大小分 预设总分:174.5\n客队:客队甲 Vs 主队:主队乙\n大@1.740元\n周五305 胜负\n客队:客队丙 Vs 主队:主队丁\n负@1.080元')+'\n本票最高可能固定奖金:188.00元';
 const parsed=parse(text)[0];assert.equal(parsed.unsupportedPass,false);assert.equal(parsed.previewOnly,false);assert.equal(parsed.legs[0].home,'主队乙');assert.equal(parsed.legs[0].totalLine,174.5);assert.deepEqual(parsed.legs.map(l=>l.picks),[[{pick:'大',odd:1.74}],[{pick:'负',odd:1.08}]]);assert.equal(parsed.checks.find(c=>c.code==='printed-return').status,'verified');assert.equal(parsed.reviewRequired,true);
 assert.equal(parseTicketText(text).previewOnly,true);
});
test('spread direction and margin double selections stay tied to printed prices',()=>{
 const parsed=parse(ticket('周五301 让分胜负 主队受让4.5分\n客队:客甲 Vs 主队:主乙\n胜@1.80元\n周五302 胜分差\n客队:客丙 Vs 主队:主丁\n主胜1-5@4.20元+客胜6-10@5.50元','2x1 25倍 合计100元',2))[0];
 assert.equal(parsed.legs[0].market,'basketballSpread');assert.equal(parsed.legs[0].handicap,4.5);assert.deepEqual(parsed.legs[0].picks,[{pick:'胜',odd:1.8}]);assert.equal(parsed.legs[1].market,'basketballMargin');assert.deepEqual(parsed.legs[1].picks,[{pick:'主胜1-5',odd:4.2},{pick:'客胜6-10',odd:5.5}]);assert.equal(parsed.unsupportedPass,false);assert.ok(parsed.checks.every(c=>c.status==='verified'));
 const signed=parse(ticket('周五301 让分胜负 预设让分:-4.5\n胜@1.8元\n周五302 胜负\n负@1.7元'))[0];assert.equal(signed.legs[0].handicap,-4.5);
});
test('unreadable SP and lines are flagged, football tickets cannot import as basketball',()=>{
 const text=ticket('周五301 让分胜负 主队受让模糊分\n胜\n周五302 大小分\n小@1.70元');const parsed=parse(text)[0];assert.equal(parsed.legs[0].handicap,undefined);assert.equal(parsed.legs[0].picks[0].odd,undefined);assert.ok(parsed.warnings.some(w=>w.includes('主队让分')));assert.ok(parsed.warnings.some(w=>w.includes('SP')));
 assert.notEqual(parse('竞彩足球胜平负\n周五001 胜平负\n胜@1.8元')[0].sport,'basketball');
 assert.equal(parse(text+'\n3x4')[0].unsupportedPass,true);
});
test('multiple tickets remain separate and mismatching printed stakes remain visible',()=>{
 const text=ticket('周五301 胜负\n胜@1.8元\n周五302 胜负\n负@1.7元');const parsed=parse(text+'\n'+text.replace('合计100元','合计200元'));assert.equal(parsed.length,2);assert.equal(parsed[1].amount,200);assert.equal(parsed[1].checks.find(c=>c.code==='stake').status,'mismatch');
});
