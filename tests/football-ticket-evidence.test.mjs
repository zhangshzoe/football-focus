import test from 'node:test';
import assert from 'node:assert/strict';
import {parseTicketText,parseTicketTextCandidates} from '../app/ticket-text-parser.js';
const ticket=(body)=>`竞彩足球混合过关\n过关方式3x1 15倍 合计60元\n周六011 ${body}\n周六012 总进球数\n(2)@4.500元+(3)@3.700元\n周六013 比分\n(2:1)@8.400元\n单倍注数:3x1*2注;共2注`;
test('damaged local headings preserve handicap direction and independently printed options',()=>{
 const p=parseTicketText(ticket('让球驻平负 主队受让1球\n主队:蓝队 VS 客队:白队\n平81.460元'));
 assert.equal(p.legs[0].market,'hhad');assert.equal(p.legs[0].handicap,'+1');assert.equal(p.legs[0].picks[0].pick,'让平');assert.equal(p.legs[0].picks[0].odd,undefined);assert.deepEqual(p.legs[0].picks[0].oddCandidates,[1.46,81.46]);assert.ok(p.legs[0].review.raw.includes('平81.460'));
});
test('both total goals survive a missing plus while malformed decimals stay reviewable',()=>{
 const p=parseTicketText(ticket('总进球数\n[2)时.250元{3)83;350元'));
 assert.deepEqual(p.legs[0].picks.map(x=>x.pick),['2球','3球']);assert.equal(p.legs[0].picks[0].odd,undefined);assert.deepEqual(p.legs[0].picks[1].oddCandidates,[3.35,83.35]);
});
test('a clear same-leg cropped at-sign disambiguates a merged digit and exposes review provenance',()=>{
 const source=ticket('胜平负\n负81.460元');const p=parseTicketText(source,[{matchCode:'周六011',sourceText:'负81.460元',text:'@1.460',confidence:86}]);
 assert.equal(p.legs[0].picks[0].odd,1.46);assert.equal(p.legs[0].picks[0].oddEvidence,'same-leg-cropped-row');assert.ok(p.legs[0].review.reasons.length);assert.equal(p.reviewRequired,true);
});
test('other legs, low confidence, bare numerals and conflicts cannot silently replace prices',()=>{
 const source=ticket('比分\n(2:1)88.400元');
 for(const row of [{matchCode:'周六014',text:'(2:1)@8.400元',confidence:90},{matchCode:'周六011',text:'(2:1)@8.400元',confidence:40},{matchCode:'周六011',sourceText:'(2:1)88.400元',text:'8.400',confidence:90}])assert.equal(parseTicketText(source,[row]).legs[0].picks[0].odd,undefined);
 const clear=ticket('比分\n(2:1)@8.400元');const conflict=parseTicketText(clear,[{matchCode:'周六011',text:'(2:1)@6.400元',confidence:90}]);assert.equal(conflict.legs[0].picks[0].odd,undefined);assert.deepEqual(conflict.legs[0].picks[0].oddCandidates,[6.4,8.4]);
});
test('single-game fixed notation and title identify only a one-leg single ticket',()=>{
 const p=parseTicketText('竞彩足球总进球数\n过关方式1场-单场固定 10倍 合计20元\n周六021\n(2)@3.300元\n单倍注数:单场*1注;共1注');assert.equal(p.passType,'单关');assert.equal(p.unsupportedPass,false);assert.equal(p.legs[0].market,'total');assert.equal(p.legs[0].picks[0].odd,3.3);
 const multiple=parseTicketTextCandidates('竞彩足球胜平负\n周六011 胜平负\n负81.460元\n竞彩足彩\n第2701011期\n周六012 胜平负\n负81.470元',[{matchCode:'周六011',text:'负@1.460元',confidence:90}]);assert.equal(multiple[0].legs[0].picks[0].odd,undefined,'joined ticket OCR does not distribute unrelated ROI evidence');
});
test('printed maximum can eliminate impossible candidate magnitudes without approving a price',()=>{
 const source=ticket('胜平负\n负81.460元')+'\n本票最高可能固定奖金:720.00元';
 const p=parseTicketText(source);assert.deepEqual(p.legs[0].picks[0].oddCandidates,[1.46]);assert.equal(p.legs[0].picks[0].odd,undefined);assert.equal(p.legs[0].picks[0].oddCandidateEvidence,'printed-maximum-bound');
 const inconsistent=parseTicketText(source.replace('合计60元','合计120元'));assert.deepEqual(inconsistent.legs[0].picks[0].oddCandidates,[1.46,81.46]);
 const clear=parseTicketText(source.replace('负81.460元','负@81.460元'));assert.equal(clear.legs[0].picks[0].odd,81.46);assert.equal(clear.checks.find(x=>x.code==='printed-return').status,'mismatch');
});
test('unreadable weekday keeps a separate leg and cannot borrow the next leg identity',()=>{
 const p=parseTicketText('竞彩足球混合过关\n2x1 10倍 合计20元\n第1场周十018 让球胜平负 主队受让1球\n平83.240元\n第2场周六019 总进球数\n(2)93.150元\n单倍注数:2x1*1注;共1注');
 assert.equal(p.legs.length,2);assert.equal(p.legs[0].matchCode,'周?018');assert.equal(p.legs[0].originalMatchCode,'周十018');assert.equal(p.legs[0].picks[0].pick,'让平');assert.ok(p.legs[0].review.reasons.some(x=>x.includes('星期')));assert.equal(p.legs[1].matchCode,'周六019');assert.deepEqual(p.legs[1].picks[0].oddCandidates,[3.15,93.15]);
});
test('single selection missing integer can offer a labelled money estimate only with an agreeing visible suffix',()=>{
 const source='竞彩足球总进球数\n1场-单场国定 15倍 合计30元\n周六023\n(3)的,100元\n本票最高可能固定奖金:93.00元\n单倍注数:单场*1注;共1注';
 const p=parseTicketText(source),pick=p.legs[0].picks[0];assert.equal(pick.odd,undefined);assert.deepEqual(pick.oddCandidates,[3.1]);assert.equal(pick.oddCandidateEvidence,'single-print-maximum-estimate');assert.equal(p.reviewRequired,true);
 assert.equal(parseTicketText(source.replace(',100',',200')).legs[0].picks[0].oddCandidates,undefined);
 assert.equal(parseTicketText(source.replace('(3)的,100元','(2)的,100元+(3)的,100元')).legs[0].picks[0].oddCandidates,undefined);
});
test('damaged single total title and independent handicap line retain their market meaning',()=>{
 const single=parseTicketText('克彩足球总进球孝\n1场-单场固定 15倍 合计30元\n周六023\n(3)的,100元\n本票最高可能固定奖金:93.00元\n单倍注数:单场+1注;共1注');assert.equal(single.legs[0].market,'total');assert.deepEqual(single.legs[0].picks[0].oddCandidates,[3.1]);
 const h=parseTicketText(ticket('证球胜平负 主队受让1球\n平63.240元'));assert.equal(h.legs[0].market,'hhad');assert.equal(h.legs[0].picks[0].pick,'让平');assert.equal(h.legs[0].handicap,'+1');
});
test('one-bet accumulator validates only the unique combination of visible bounded prices',()=>{
 const source='竞彩足球混合过关\n过关方式2x1 10倍 合计20元\n周六031 让球胜平负 主队受让1球\n平63.240元\n周六032 总进球数\n(2)93.150元\n本票最高可能固定奖金:204.10元\n单倍注数:2x1*1注;共1注';
 const p=parseTicketText(source);assert.deepEqual(p.legs.map(l=>l.picks[0].odd),[3.24,3.15]);assert.ok(p.legs.every(l=>l.picks[0].oddEvidence==='printed-return-validated'));assert.equal(p.reviewRequired,true);
 const mismatch=parseTicketText(source.replace('204.10','204.00'));assert.ok(mismatch.legs.every(l=>l.picks[0].odd===undefined));
 const missing=parseTicketText(source.replace('93.150','的.150'));assert.ok(missing.legs.every(l=>l.picks[0].odd===undefined),'missing integer is never enumerated from money');
 const multiple=parseTicketText(source.replace('合计20元','合计40元').replace('(2)93.150元','(2)93.150元+(3)@2.200元').replace('共1注','共2注'));assert.ok(multiple.legs[0].picks[0].odd===undefined,'lower selected total cannot be validated by maximum payout');
});
test('cropped ASCII multi-selection price rows bind each bracketed option independently',()=>{
 const p=parseTicketText(ticket('总进球数\n(2)84.500元(3)83.700元'),[{matchCode:'周六011',sourceText:'(2)84.500元(3)83.700元',text:'(2)@4.500+(3)@3.700',confidence:88}]);assert.deepEqual(p.legs[0].picks.map(x=>x.odd),[4.5,3.7]);assert.ok(p.legs[0].picks.every(x=>x.oddEvidence==='same-leg-cropped-row'));
});
test('high-confidence explicit local decimals may complete a damaged integer only with an agreeing original suffix',()=>{
 const row={matchCode:'周六011',sourceText:'(2)时.500元',text:'(2)@4.500',confidence:92,tokenConfidence:90};
 const p=parseTicketText(ticket('总进球数\n(2)时.500元'),[row]);assert.equal(p.legs[0].picks[0].odd,4.5);assert.ok(p.legs[0].review.reasons.length);
 for(const change of [{tokenConfidence:60},{text:'(2)@4.600'},{text:'(3)@4.500'}])assert.equal(parseTicketText(ticket('总进球数\n(2)时.500元'),[{...row,...change}]).legs[0].picks[0].odd,undefined);
 const conflict=parseTicketText(ticket('总进球数\n(2)6.500元'),[row]);assert.equal(conflict.legs[0].picks[0].odd,undefined,'complete original numeric disagreement remains unresolved');
});
test('a digits-only crop can confirm only its own labelled price with independent matching digits',()=>{
 const body=ticket('总进球数\n(2)时.500元+(3)又.750元'),row={matchCode:'周六011',sourceText:'(2)时.500元',text:'4.500',confidence:89,isolatedPrice:true,method:'isolated-numeric-row'};
 const picks=parseTicketText(body,[row]).legs[0].picks;assert.equal(picks[0].odd,4.5);assert.equal(picks[1].odd,undefined);
 for(const change of [{confidence:82},{tokenConfidence:75},{text:'4.750'},{isolatedPrice:false},{matchCode:'周六012'}])assert.equal(parseTicketText(body,[{...row,...change}]).legs[0].picks[0].odd,undefined);
});
test('damaged team marker can retain the handicap selection without inventing its direction',()=>{
 const p=parseTicketText('竞彩足球混合过关\n过关方式 2x1 10倍 合计20元\n第1场周十013 模糊平负 有让2球\n平83.300元\n第2场周六020 总进球数\n(4)63.100元\n本票最高可能固定奖金:204.60元\n单倍注数:2x1*1注;共1注');
 const leg=p.legs[0];assert.equal(leg.market,'hhad');assert.equal(leg.handicap,undefined);assert.equal(leg.matchCode,'周?013');assert.deepEqual(leg.picks.map(x=>[x.pick,x.odd]),[['让平',3.3]]);assert.equal(p.legs[1].picks[0].odd,3.1);assert.ok(leg.review.reasons.length);
});
test('a damaged decimal in a price cannot introduce a second score or a truncated price',()=>{
 const p=parseTicketText('周六012 比分\n(1:1)@8:500元\n单关');
 assert.deepEqual(p.legs[0].picks.map(x=>[x.pick,x.odd]),[['1:1',undefined]]);
});
