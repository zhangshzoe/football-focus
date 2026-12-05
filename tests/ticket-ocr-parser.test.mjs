import test from 'node:test';
import assert from 'node:assert/strict';
import {parseTicketText} from '../app/ticket-text-parser.js';
test('explicit ticket fields only',()=>{const p=parseTicketText('2026-11-08\n周日001 胜平负 胜@1.85\n周日002 比分 2:1@8.50\n2串1 倍数:3 合计:6元');assert.equal(p.amount,6);assert.equal(p.multiplier,3);assert.equal(p.passType,'2串1');assert.equal(p.legs[0].market,'had');assert.deepEqual(p.legs[1].picks,[{pick:'2:1',odd:8.5}]);});
test('no invented fields',()=>{const p=parseTicketText('周日001 内容模糊');assert.equal(p.amount,undefined);assert.equal(p.legs[0].market,undefined);assert.deepEqual(p.legs[0].picks,[]);});
test('complex passes cannot be truncated',()=>{for(const text of ['3串4','胆拖 2串1','2串1 3串1','自由过关'])assert.equal(parseTicketText(text).unsupportedPass,true);});
test('market names cannot become picks',()=>{assert.deepEqual(parseTicketText('周日001 让球胜平负 胜@2.10').legs[0].picks,[{pick:'让胜',odd:2.1}]);});

test('canonical markets, common pass notation, explicit local timestamp',()=>{const p=parseTicketText('2026-11-08 19:30:00\n周日001 让球胜平负 让胜@2.1\n周日002 总进球 7+@8.8\n2x1');assert.equal(p.legs[0].picks[0].pick,'让胜');assert.equal(p.legs[1].picks[0].pick,'7+球');assert.equal(p.passType,'2串1');assert.equal(p.purchasedAt,'2026-11-08T11:30:00.000Z');assert.equal(parseTicketText('周日001 比分 2:1@8').passType,undefined);});


test('printed mixed ticket, duplicate footer and issue evidence',()=>{
 const text=`竞彩足球混合过关
第2611081期
过关方式2x1 50倍 合计100元
第1场周日023 让球胜平负 主队让1球
主队:国际米兰 Vs 客队:科莫
负@1.790元
第2场周日026 胜平负
主队:吉马良斯 Vs 客队:波尔图
负@1.320元
本票最高可能固定奖金236.00元
单倍注数:2x1*1注;共1注
手写总200`;
 const p=parseTicketText(text);assert.equal(p.unsupportedPass,false);assert.equal(p.period,'2611081');assert.equal(p.date,'2026-11-08');assert.equal(p.dateEvidence,'issue-inferred');assert.equal(p.purchasedAt,undefined);assert.equal(p.amount,100);assert.equal(p.printedReturn,236);assert.equal(p.legs[0].home,'国际米兰');assert.equal(p.legs[0].away,'科莫');assert.equal(p.legs[0].handicap,'-1');assert.deepEqual(p.legs.map(l=>l.picks),[[{pick:'让负',odd:1.79}],[{pick:'负',odd:1.32}]]);
});

test('unambiguous printed title supplies market for each leg',()=>{
 const p=parseTicketText(`竞彩足球让球胜平负
第2611081期
2x1 50倍 合计100元
周日014 主队受让1球
主队:蒙扎 Vs 客队:亚特兰大
负@3.180元
周日017 主队让1球
主队:皇家社会 Vs 客队:巴列卡诺
平@3.200元
本票最高可能固定奖金1017.50元`);
 assert.equal(p.unsupportedPass,false);assert.equal(p.printedReturn,1017.5);assert.equal(p.legs[0].handicap,'+1');assert.deepEqual(p.legs.map(l=>l.picks),[[{pick:'让负',odd:3.18}],[{pick:'让平',odd:3.2}]]);
});

test('two printed ticket identities remain separate even with identical issues',async()=>{
 const {parseTicketTextCandidates}=await import('../app/ticket-text-parser.js');
 const make=(last,max)=>`竞彩足球混合过关\n第2611081期\n5x1 50倍 合计100元\n周日022 让球胜平负 主队让1球 胜@1.920元\n周日023 让球胜平负 主队让1球 负@1.790元\n周日024 胜平负 胜@1.310元\n周日027 胜平负 胜@1.400元\n周日026 ${last}\n本票最高可能固定奖金${max}元\n单倍注数:5x1*1注;共1注`;
 const source=make('让球胜平负 主队受让1球 平@3.250元','2048.50')+'\n'+make('胜平负 负@1.320元','832.00')+'\n总400';
 const candidates=parseTicketTextCandidates(source);assert.equal(candidates.length,2);assert.deepEqual(candidates.map(p=>p.amount),[100,100]);assert.deepEqual(candidates.map(p=>p.printedReturn),[2048.5,832]);assert.ok(candidates.every(p=>!p.unsupportedPass&&p.legs.length===5&&p.rawText));assert.equal(candidates[0].legs[4].market,'hhad');assert.equal(candidates[1].legs[4].market,'had');assert.equal(parseTicketText(source).unsupportedPass,true);assert.deepEqual(parseTicketText(source).legs,[]);
});

test('incomplete passes and mixed titles require review',()=>{
 assert.equal(parseTicketText('2x1\n周日001 胜平负 胜@2.0').unsupportedPass,true);
 const p=parseTicketText('竞彩足球混合过关\n周日001 负@2.0');assert.equal(p.legs[0].market,undefined);assert.equal(p.legs[0].matchId,undefined);
 assert.equal(parseTicketText('第2613321期').date,undefined);
});

test('bounded OCR odds spacing can normalize but ambiguous digits stay blank',()=>{
 const p=parseTicketText('竞彩足球混合过关\n2x1\n周 日 023 让 球 胜 平 负 负 @1 .790 元\n周 日 026 胜 平 负 负 81.320 元');assert.deepEqual(p.legs[0].picks,[{pick:'让负',odd:1.79}]);assert.deepEqual(p.legs[1].picks,[{pick:'负'}]);assert.ok(p.warnings.some(w=>w.includes('赔率')));
});

test('printed thousands separators, footer award wording and single-leg count',()=>{
 assert.equal(parseTicketText('本票最高可能固定奖金2,048.50元').printedReturn,2048.5);
 assert.equal(parseTicketText('选项固定奖金额为每1元\n周日001 胜平负 胜@2.0').amount,undefined);
 assert.equal(parseTicketText('单关\n周日001 胜平负 胜@2.0\n周日002 胜平负 平@3.0').unsupportedPass,true);
});

test('bounded OCR issue suffix requires a valid date and preserves ticket boundaries',async()=>{
 const {parseTicketTextCandidates}=await import('../app/ticket-text-parser.js');
 const first='竞彩足球胜平负\n第2611081期\n单关 合计2元\n周日001 胜平负 胜@2.0';
 const second='第2611081其\n竞彩足球胜平负\n单关 合计2元\n周日002 胜平负 负@3.0';
 const candidates=parseTicketTextCandidates(first+'\n'+second);assert.equal(candidates.length,2);assert.equal(candidates[1].period,'2611081');assert.equal(candidates[1].dateEvidence,'issue-inferred');assert.equal(candidates[1].purchasedAt,undefined);
 assert.equal(parseTicketText('第2613321其').period,undefined);
 assert.equal(parseTicketText('文字第2611081其后文').period,undefined);
});

test('ambiguous OCR prices recover only from a unique printed money reconciliation',()=>{
 const raw=`第2611081其 竞彩足球让球胜平负
过关方式 2x1 501% 合计100元
第1场 周日014 主队受让|吾
RAEI Vs 客队:亚特兰夫
负63 .180元
第2场 周日017 主队让1球
主队:皇家社会 Vs KPA:EIR
平63.200元
本票最高可能固定奖金;1017.50元
单倍注数:2x1#1注;共1注`;
 const p=parseTicketText(raw);assert.equal(p.multiplier,50);assert.equal(p.multiplierEvidence,'printed-amount-one-bet');assert.deepEqual(p.legs.map(l=>l.picks[0].odd),[3.18,3.2]);assert.ok(p.legs.every(l=>l.picks[0].oddEvidence==='printed-return-validated'));assert.equal(p.legs[0].handicap,undefined);
 for(const bad of [raw.replace('1017.50','1017.51'),raw.replace('合计100元','合计101元'),raw.replace('共1注','共2注'),raw.replace('本票最高可能固定奖金;1017.50元','')])assert.ok(parseTicketText(bad).legs.every(l=>l.picks[0].odd===undefined));
 const explicit=parseTicketText(raw.replace('负63 .180元','负@63.180元'));assert.equal(explicit.legs[0].picks[0].odd,63.18);assert.equal(explicit.legs[1].picks[0].odd,undefined);
 const prefix8=parseTicketText(raw.replace('63 .180','83 .180').replace('63.200','83.200'));assert.deepEqual(prefix8.legs.map(l=>l.picks[0].odd),[3.18,3.2]);
});

test('multiple price combinations matching printed return remain unresolved',()=>{
 const p=parseTicketText('竞彩足球让球胜平负\n2x1 合计100元\n周日001\n负63.200元\n周日002\n平63.200元\n本票最高可能固定奖金20224.00元\n单倍注数:2x1#1注;共1注');assert.ok(p.legs.every(l=>l.picks[0].odd===undefined));
});

test('comma OCR decimals remain bounded to price reconciliation and printed award heading',()=>{
 const raw='竞彩足球让球胜平负\n2x1 合计100元\n周日001\n负63 ,180元\n周日002\n平63,200元\n本票最高可能固定奖金1,017,50元\n单倍注数:2x1#1注;共1注';
 const p=parseTicketText(raw);assert.equal(p.printedReturn,1017.5);assert.equal(p.printedReturnEvidence,'bounded-comma-decimal');assert.deepEqual(p.legs.map(l=>l.picks[0].odd),[3.18,3.2]);
 assert.equal(parseTicketText('本票最高可能固定奖金2,048,50元').printedReturn,2048.5);
 assert.equal(parseTicketText('本票最高可能固定奖金2,04,50元').printedReturn,undefined);
 assert.equal(parseTicketText('总200 2,048,50元').printedReturn,undefined);
 assert.ok(parseTicketText(raw.replace('本票最高可能固定奖金1,017,50元','')).legs.every(l=>l.picks[0].odd===undefined));
});

test('recovered SP replaces stale missing-odds warning and accepts bounded footer semicolon',()=>{
 const p=parseTicketText('竞彩足球让球胜平负\n2x1 合计100元\n周日001\n负63,180元\n周日002\n平63,200元\n本票最高可能固定奖金1,017,50元\n单倍注数;2x1#1注;共1注');assert.deepEqual(p.legs.map(l=>l.picks[0].odd),[3.18,3.2]);assert.ok(!p.warnings.some(w=>w.includes('未明确识别')));assert.ok(p.warnings.some(w=>w.includes('赔率经票面奖金校核恢复')));
});


test('four adjacent mixed football tickets retain selections, odds and printed purchase times',async()=>{
 const {parseTicketTextCandidates}=await import('../app/ticket-text-parser.js');
 const total=`周二014 总进球数
主队:海港甲队 Vs 客队:山城乙队
(2)@4.250元+(3)@3.350元`;
 const ordinary=`周二017 胜平负
主队:湖城丙队 Vs 客队:远山丁队
负@1.460元`;
 const handicap=`周二017 让球胜平负 主队受让1球
主队:湖城丙队 Vs 客队:远山丁队
平@3.240元`;
 const first=`周二020 让球胜平负 主队让1球
主队:云谷戊队 Vs 客队:林海己队
负@1.770元`;
 const score=`周二020 比分
主队:云谷戊队 Vs 客队:林海己队
(1:1)@5.500元`;
 const ticket=(legs,award,time)=>`竞彩足球混合过关
第2607141期
过关方式3x1 25倍 合计100元
${legs.map((leg,i)=>`第${i+1}场${leg}`).join('\n')}
本票最高可能固定奖金:${award}元
单倍注数:3x1*2注;共2注
26/07/14 ${time}`;
 const rows=parseTicketTextCandidates([ticket([first,ordinary,total],'549.00','14:07:21'),ticket([first,total,handicap],'1,218.50','14:08:42'),ticket([total,handicap,score],'3,786.75','14:09:36'),ticket([total,score,ordinary],'1,706.50','14:10:17')].join('\n'));
 assert.equal(rows.length,4);assert.ok(rows.every(r=>!r.unsupportedPass&&r.passType==='3串1'&&r.amount===100&&r.multiplier===25));
 assert.deepEqual(rows.map(r=>r.printedReturn),[549,1218.5,3786.75,1706.5]);
 for(const row of rows){const leg=row.legs.find(l=>l.matchCode==='周二014');assert.equal(leg.home,'海港甲队');assert.deepEqual(leg.picks,[{pick:'2球',odd:4.25},{pick:'3球',odd:3.35}]);assert.equal(row.dateEvidence,'printed-date');assert.equal(row.date,'2026-07-14');}
 assert.deepEqual(rows[2].legs[2].picks,[{pick:'1:1',odd:5.5}]);assert.equal(rows[1].legs[2].handicap,'+1');assert.equal(rows[1].legs[2].picks[0].pick,'让平');assert.equal(rows[0].legs[0].handicap,'-1');
 assert.equal(rows[0].purchasedAt,'2026-07-14T06:07:21.000Z');assert.equal(rows[3].purchasedAt,'2026-07-14T06:10:17.000Z');
});

test('basketball ticket previews away-first teams and total line without importing screen or handwriting amounts',()=>{
 const p=parseTicketText(`小计: 0注 1倍 0元
售:500/5
体彩 竞彩篮球混合过关
第2607142期
过关方式2x1 50倍 合计100元
第1场周二313 大小分 预设总分:174.5
客队:蓝海甲队 Vs 主队:高原乙队
大@1.740元
第2场周二315 胜负
客队:银湾丙队 Vs 主队:北城丁队
负@1.080元
本票最高可能固定奖金:188.00元
单倍注数:2x1*1注;共1注
手写总500`);
 assert.equal(p.sport,'basketball');assert.equal(p.previewOnly,true);assert.equal(p.unsupportedPass,true);assert.equal(p.passType,'2串1');assert.equal(p.amount,100);assert.equal(p.multiplier,50);assert.equal(p.printedReturn,188);
 assert.equal(p.legs[0].home,'高原乙队');assert.equal(p.legs[0].away,'蓝海甲队');assert.equal(p.legs[0].market,'basketballTotal');assert.equal(p.legs[0].totalLine,174.5);assert.deepEqual(p.legs[0].picks,[{pick:'大',odd:1.74}]);
 assert.equal(p.legs[1].home,'北城丁队');assert.equal(p.legs[1].away,'银湾丙队');assert.equal(p.legs[1].market,'basketballMoneyline');assert.deepEqual(p.legs[1].picks,[{pick:'负',odd:1.08}]);
 assert.ok(p.warnings.some(w=>w.includes('篮球')));assert.equal(p.legs[1].matchId,undefined);
});

test('invalid short printed timestamps cannot replace valid issue evidence',()=>{
 const p=parseTicketText('竞彩足球胜平负\n第2607141期\n单关 50倍 合计100元\n周五001 胜平负 胜@2.0\n26/13/14 19:31:00');assert.equal(p.date,'2026-07-14');assert.equal(p.dateEvidence,'issue-inferred');assert.equal(p.purchasedAt,undefined);
});

test('total-goal labels keep explicit 球 suffix and bracketed options',()=>{const p=parseTicketText('单关 合计4元\n周二014 总进球 (2球)@4.25元+(3球)@3.35元');assert.deepEqual(p.legs[0].picks,[{pick:'2球',odd:4.25},{pick:'3球',odd:3.35}]);});


test('damaged basketball title is identified by independent total-market evidence',()=>{
 const p=parseTicketText('第2607142期 竞彩和\n过关方式2x1 50倍 合计100元\n周二313 大小分 预设总分;1714,.2\n大8@1.740元\n周二315 胜负\n负81.080元\n本票最高可能固定奖金:188.00元\n单倍注数:2x1*1注;共1注');
 assert.equal(p.sport,'basketball');assert.equal(p.previewOnly,true);assert.equal(p.unsupportedPass,true);assert.equal(p.legs[0].totalLine,undefined);assert.equal(p.legs[0].market,'basketballTotal');assert.equal(p.legs[1].market,'basketballMoneyline');assert.equal(p.reviewRequired,true);assert.equal(p.legs[1].picks[0].odd,undefined);
});

test('printed stake, count and maximum prize expose plausible but incorrect OCR odds without rewriting them',()=>{
 const ticket=(price='3.350',amount='100',count='2')=>`竞彩足球混合过关\n3x1 25倍 合计${amount}元\n周二014 总进球\n(2)@4.250元+(3)@${price}元\n周二020 比分\n(1:1)@5.500元\n周二017 胜平负\n负@1.460元\n本票最高可能固定奖金:1,706.50元\n单倍注数:3x1*2注;共${count}注`;
 const good=parseTicketText(ticket());assert.ok(good.checks.every(c=>c.status==='verified'));assert.notEqual(good.reviewRequired,true);
 const bad=parseTicketText(ticket('9.350'));assert.equal(bad.legs[0].picks[1].odd,9.35);assert.equal(bad.reviewRequired,true);assert.equal(bad.checks.find(c=>c.code==='printed-return').status,'mismatch');assert.ok(bad.warnings.some(w=>w.includes('无法与票面最高奖金对应')));
 assert.equal(parseTicketText(ticket('3.350','200')).checks.find(c=>c.code==='stake').status,'mismatch');
 assert.equal(parseTicketText(ticket('3.350','100','1')).checks.find(c=>c.code==='bet-count').status,'mismatch');
 const missing=parseTicketText(ticket().replace('(2)@4.250元','[2)坚.250元'));assert.equal(missing.legs[0].picks.length,2);assert.equal(missing.legs[0].picks[0].pick,'2球');assert.equal(missing.legs[0].picks[0].odd,undefined);assert.equal(missing.reviewRequired,true);assert.equal(missing.checks.find(c=>c.code==='printed-return').status,'incomplete');
});


test('synthetic damaged basketball OCR uses multiple independent sport clues and distinguishes calculated from printed amount',()=>{
 const raw=`二2 时-合计 7\n第2607142期 彩复球\n过关方式 2x1 50倍 合计人 思\n第]场周二313 大小分“预设总了 的\n客队:蓝海甲队 VS 主队;高原乙其\n大@1.740元\n第2场周二315 胜负\n客队;银湾丙队 ysS 主队;北城丁詹\n负@1 .080元\n本票最高可能固定奖金:188 ,00元\n蠕俏注数;2X1#1注;共1注`;
 const p=parseTicketText(raw);assert.equal(p.sport,'basketball');assert.equal(p.previewOnly,true);assert.equal(p.amount,undefined);assert.equal(p.calculatedAmount,100);assert.equal(p.calculatedAmountEvidence,'printed-count-and-multiplier');assert.equal(p.multiplier,50);assert.equal(p.printedReturn,188);assert.deepEqual(p.legs.map(l=>l.picks),[[{pick:'大',odd:1.74}],[{pick:'负',odd:1.08}]]);assert.equal(p.legs[1].away,'银湾丙队');assert.equal(p.legs[1].home,'北城丁詹');
 assert.equal(parseTicketText(raw.replace('大小分','内容模糊')).sport,undefined);assert.equal(parseTicketText(raw.replace('周二315 胜负','周二315 内容模糊')).sport,undefined);
 assert.equal(parseTicketText(raw.replace('共1注','未读到注数')).calculatedAmount,undefined);
});

test('synthetic damaged football OCR ambiguous multiplier letter needs independently printed amount and count',()=>{
 const raw=`过关方式 3x1 25售 合计100元\n周二014 总进球\n(2)@4.250元+(3)@3.350元\n周二017 让球胜平负 主队受让1球\n平@3.240元\n周二020 比分\n(1:1)@5.500元\n本票最高可能固定奖金;3,786.75元\n单倍注数:3x142注;共2注`;
 const p=parseTicketText(raw);assert.equal(p.multiplier,25);assert.equal(p.multiplierEvidence,'printed-amount-count-header-validated');assert.equal(p.amount,100);assert.equal(p.passType,'3串1');assert.equal(p.unsupportedPass,false);assert.ok(p.checks.every(c=>c.status==='verified'));
 for(const damaged of [raw.replace('合计100元','合计100'),raw.replace('共2注','共1注'),raw.replace('25售','26售'),raw.replace('共2注','未识别')])assert.equal(parseTicketText(damaged).multiplier,undefined);
 for(const complex of [raw.replace('3x1 25售','3x4 25售'),raw.replace('3x142注','3x4注'),raw+'\n2串1'])assert.equal(parseTicketText(complex).unsupportedPass,true);
});

test('partial legal tickets remain separately correctable from complex or conflicting passes',()=>{
 const partial=parseTicketText('竞彩足球混合过关\n过关方式 2x1 50倍 合计100元\n周六023 胜平负 负@1.320元');
 assert.equal(partial.unsupportedPass,true);assert.equal(partial.passReviewKind,'incomplete');assert.equal(partial.passType,'2串1');assert.equal(partial.legs.length,1);
 assert.ok(!partial.warnings.some(x=>x.startsWith('不支持此过关')));
 assert.equal(parseTicketText('周六023 胜平负 负@1.320元').passReviewKind,'incomplete');
 for(const raw of ['3串4','胆拖 2串1','2串1\n3串1','2串1\n周六023 胜平负 负@1.320元\n周六023 比分 1:1@5.5元']){
  const p=parseTicketText(raw);assert.equal(p.unsupportedPass,true);assert.equal(p.passReviewKind,'unsupported');
 }
 const good=parseTicketText('单关 11倍 合计22元\n周六023 总进球 (2)@3.900元');assert.equal(good.passReviewKind,undefined);
});

test('spaced field labels and fixed-width match code stay bound to the printed ticket',()=>{
 const p=parseTicketText('竞彩足球总进球数\n第2612041期\n过 关 方 式\n1场-单场固定 11倍 合计\n22元\n第1场周 五 0 0 2\n主队:海城甲队 Vs 客队:山城乙队\n(2)@3.900元\n本票最高可能固定奖金85.80元\n单 倍 注 数:单场*1注\n26/12/04 19 : 30 : 50');
 assert.equal(p.passType,'单关');assert.equal(p.unsupportedPass,false);assert.equal(p.amount,22);assert.equal(p.multiplier,11);assert.equal(p.printedBetCount,1);assert.equal(p.printedBetCountEvidence,'printed-footer-count');
 assert.equal(p.legs[0].matchCode,'周五002');assert.deepEqual(p.legs[0].picks,[{pick:'2球',odd:3.9}]);assert.equal(p.purchasedAt,'2026-12-04T11:30:50.000Z');
 assert.ok(p.checks.every(c=>c.status==='verified'));
});

test('independent footer counts expose inconsistent OCR before accepting a complete draft',()=>{
 const p=parseTicketText('竞彩足球胜平负\n单关 10倍 合计20元\n周六023 胜平负 负@1.320元\n单倍注数:单场*2注;共1注');
 assert.equal(p.reviewRequired,true);assert.equal(p.checks.find(c=>c.code==='footer-count').status,'mismatch');
 assert.equal(p.printedBetCount,1);assert.equal(p.printedFooterBetCount,2);
});

test('mixed handicap draw and two score selections form a two-bet accumulator with verified prices',()=>{
 const source=`竞彩足球混合过关
第2702061期
过关方式 2x1 20倍 合计80元
第1场周六016 让球胜平负 主队受让1球
主队:海城甲队 Vs 客队:山城乙队
平@3.220元
第2场周六027 比分
主队:湖城丙队 Vs 客队:林海丁队
(1:1)@7.500元+(1:2)@6.750元
本票最高可能固定奖金:966.00元
单倍注数:2x1*2注;共2注`;
 for(const raw of [source,source.replace('周六016','周 六 0 1 6').replace('周六027','周 六 0 2 7').replace('过关方式 ','过 关 方 式\n')]){
  const p=parseTicketText(raw);assert.equal(p.passType,'2串1');assert.equal(p.unsupportedPass,false);assert.equal(p.amount,80);assert.equal(p.multiplier,20);assert.equal(p.printedBetCount,2);assert.equal(p.printedReturn,966);
  assert.equal(p.date,'2027-02-06');assert.equal(p.dateEvidence,'issue-inferred');assert.equal(p.purchasedAt,undefined);
  assert.equal(p.legs[0].handicap,'+1');assert.deepEqual(p.legs.map(l=>l.picks),[[{pick:'让平',odd:3.22}],[{pick:'1:1',odd:7.5},{pick:'1:2',odd:6.75}]]);assert.ok(p.checks.every(c=>c.status==='verified'));assert.notEqual(p.reviewRequired,true);
 }
});
