import test from 'node:test';
import assert from 'node:assert/strict';
import {parseBasketballTicketCandidates as parse} from '../app/basketball/ticket-parser.js';
import {fromScan,baseCost,passName,payloadLegs} from '../app/basketball/ledger-draft.js';
import {validateBasketballActualPurchase,checkBasketballRecommendation} from '../app/basketball/actual-purchases.js';

const metadata={id:'c783315b-dce4-4600-864b-90d8d625899a',sport:'basketball',purchasedAt:'2026-12-04T10:00:00Z',note:''};
test('printed ticket draft uses sales date, home-based winner code and ticket stake, even with no purchase timestamp',()=>{
 const [t]=parse('竞彩篮球混合过关\n第2612042期\n过关方式2x1 50倍 合计100元\n周五303 大小分 预设总分:174.5\n客队:客甲 Vs 主队:主乙\n大@1.740元\n周五305 胜负\n客队:客丙 Vs 主队:主丁\n负@1.080元\n本票最高可能固定奖金:188.00元\n单倍注数:2x1*1注;共1注');
 const d=fromScan(t);assert.equal(d.date,'2026-12-04');assert.equal(d.time,'');assert.equal(t.passType,passName(d.legs.length));
 const r=validateBasketballActualPurchase({...metadata,entryMode:'screenshot',passName:t.passType,multiplier:Number(d.multiple),stake:Number(d.amount),source:{sourceId:'screenshot',planTitle:'自选篮球票',batch:'截图录入',date:d.date,capturedAt:metadata.purchasedAt},legs:payloadLegs(d.legs,d.date)});
 assert.deepEqual(r.legs.map(l=>[l.away,l.home,l.marketKey,l.line,l.options[0].code,l.options[0].odd]),[['客甲','主乙','hilo',174.5,'h',1.74],['客丙','主丁','mnl',null,'a',1.08]]);assert.equal(baseCost(d.legs)*Number(d.multiple),100);
});
test('selecting a saved basketball recommendation can create a validated private record without keeping simulated outcomes',()=>{
 const date='2027-02-06',capturedAt=date+'T09:00:00.000Z';
 const legs=[1,2].map(n=>({matchId:String(n),matchNum:'周六30'+n,salesDate:date,kickoffAt:date+'T12:00:00Z',league:'合成联赛',home:'主队'+n,away:'客队'+n,marketKey:'mnl',line:null,options:[{code:'h',label:'主胜',odd:1.8}]}));
 const h={records:[{recordId:'synthetic-basketball-batch',date,capturedAt,slot:'1700',snapshot:{matches:legs.map(l=>({...l,id:l.matchId}))},plans:[{id:'synthetic-plan',title:'合成篮球推荐票',legs}]}]};let checked=0;
 for(const b of h.records)for(const p of b.plans){const legs=payloadLegs(p.legs.map(l=>({...l,profit:99,status:'won'})),b.date);assert.ok(legs.every(l=>!('profit' in l)&&!('status' in l)));
 const record=validateBasketballActualPurchase({...metadata,entryMode:'recommendation',source:{sourceId:b.recordId,planId:p.id,date:b.date,capturedAt:b.capturedAt,batch:b.slot,planTitle:p.title},legs,passName:passName(legs.length),stake:baseCost(legs),multiplier:1});
 checkBasketballRecommendation(record,h);checked++;}assert.ok(checked);
});

