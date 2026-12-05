import test from 'node:test';
import assert from 'node:assert/strict';
import {parseBasketballTicketCandidates as parse,readBasketballTicketPanel as panel} from '../app/basketball/ticket-parser.js';

const damaged='体彩 8G玫天\n第2612 4复球混合这ae\n过关方式 xl 50倍 , 合计100元\n第1场周五303 天水分“预设总分:114.2\n客队:阿斯维尔-WS 主队:奥林匹亚科斯\n的0\n-一 也周五305 胜作\n短失;圣安东尼奥马出 Vs 主队:达拉斯独行侠 区\n本票最高可能固定奖金:188.00元\n单倍注数:2X1#1注;共1注';
const complete='竞彩篮球混合过关\n过关方式2x1 50倍 合计100元\n周五303 大小分 预设总分:174.5\n客队:阿斯维尔 Vs 主队:奥林匹亚科斯\n大@1.740元\n周五305 胜负\n客队:圣安东尼奥马刺 Vs 主队:达拉斯独行侠\n负@1.080元\n本票最高可能固定奖金:188.00元\n单倍注数:2X1#1注;共1注';

test('actual titleless clipboard reading automatically yields an editable basketball draft without inventing missing fields',()=>{
 const result=panel(damaged)[0];assert.equal(result.sport,'basketball');assert.equal(result.sportEvidence,'same-match-basketball-markers');assert.equal(result.previewOnly,false);assert.equal(result.unsupportedPass,false);assert.equal(result.passType,'2串1');assert.equal(result.amount,100);assert.equal(result.multiplier,50);assert.deepEqual(result.legs.map(l=>l.matchCode),['周五303','周五305']);assert.equal(result.legs[0].market,'basketballTotal');assert.equal(result.legs[0].totalLine,undefined);assert.equal(result.date,undefined);assert.equal(result.purchasedAt,undefined);assert.equal(result.legs[1].home,undefined);assert.equal(result.legs[1].away,undefined);assert.deepEqual(result.legs.map(l=>l.picks),[[],[]]);assert.equal(result.reviewRequired,true);
});

test('same-panel anchored independent OCR fills clear teams, market, options and SP but illegal primary line stays blank',()=>{
 const result=panel(damaged,[{text:complete}])[0];assert.equal(result.sport,'basketball');assert.equal(result.legs[0].home,'奥林匹亚科斯');assert.equal(result.legs[0].away,'阿斯维尔');assert.equal(result.legs[1].home,'达拉斯独行侠');assert.equal(result.legs[1].market,'basketballMoneyline');assert.deepEqual(result.legs.map(l=>l.picks),[[{pick:'大',odd:1.74}],[{pick:'负',odd:1.08}]]);assert.equal(result.legs[0].totalLine,undefined);assert.equal(result.date,undefined);assert.equal(result.purchasedAt,undefined);
});

test('only 3xx numbers do not identify a sport, while a titled same-match reading can supply title evidence',()=>{
 const unknown='过关方式2x1 50倍 合计100元\n周五303 模糊\n周五305 模糊\n单倍注数:2x1*1注;共1注';
 assert.notEqual(panel(unknown)[0].sport,'basketball');assert.equal(panel(unknown,[complete])[0].sport,'basketball');assert.equal(panel(unknown,[complete])[0].sportEvidence,'same-panel-anchored-reading');
 assert.notEqual(panel(unknown,[complete.replace(/周五305/g,'周五306')])[0].sport,'basketball');assert.notEqual(panel(unknown,[complete.replace('2x1 50倍','3x1 50倍')])[0].sport,'basketball');
});

test('explicit football, mixed physical tickets and unrelated readings cannot promote an unknown ticket',()=>{
 assert.notEqual(parse('竞彩足球\n'+damaged)[0].sport,'basketball');assert.notEqual(panel('竞彩足球\n'+damaged,[complete])[0].sport,'basketball');
 const mixed=damaged+'\n'+damaged.replace(/周五303/g,'周五306').replace(/周五305/g,'周五307');assert.ok(panel(mixed,[complete]).every(t=>t.sport!=='basketball'));
 assert.notEqual(parse('过关方式单关\n周五303 胜负\n胜@1.8元')[0].sport,'basketball');assert.notEqual(parse('过关方式单关\n周五003 大小分 预设总分:174.5')[0].sport,'basketball');
 const unrelated=complete.replace(/周五303/g,'周五306').replace(/周五305/g,'周五307');const result=panel(damaged,[unrelated])[0];assert.deepEqual(result.legs.map(l=>l.picks),[[],[]]);
});

test('invalid line observations and invalid SP never become inferred ticket values',()=>{
 for(const invalid of ['174','174.25','-174.5','999.5']){const result=panel(complete,[complete.replace('174.5',invalid)])[0];assert.equal(result.legs[0].totalLine,undefined,invalid);}
 const invalid=panel(complete.replace('1.740','100001'))[0];assert.equal(invalid.legs[0].picks[0].odd,undefined);
 const spread=complete.replace('大小分 预设总分:174.5','让分胜负 预设让分:-3.5').replace('大@1.740','胜@1.740');assert.equal(panel(spread,[spread.replace('-3.5','-3.2')])[0].legs[0].handicap,undefined);
});
