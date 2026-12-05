import test from 'node:test';import assert from 'node:assert/strict';import {checkEditedTicket as check} from '../app/ticket-live-check.js';
const l=(...odds)=>({market:'total',picks:odds.map((odd,i)=>({odd,pick:String(i)}))});
test('checks current prices, including a change against the same printed maximum',()=>{
 assert.equal(check([l(3,4),l(2)],'2串1',2,40,10,160).state,'consistent');
 assert.equal(check([l(3,4),l(2.5)],'2串1',2,40,10,160).state,'mismatch');
});
test('an estimate is only for a remaining single-selection leg, never a lower covered price',()=>{
 assert.deepEqual(check([l(3,4),l('')],'2串1',2,40,10,160),{state:'estimate',leg:1,label:'0',value:2});
 assert.equal(check([l('',4),l(2)],'2串1',2,40,10,160),null);
 assert.equal(check([l(3,4),l('')],'2串1',1,40,10,160),null);
});
test('flags incompatible candidates before acceptance and never commits the candidate',()=>{
 const legs=[l(4,3),l(''),l('')];legs[1].picks[0].oddCandidates=[2];legs[2].picks[0].oddCandidates=[7];
 assert.equal(check(legs,'3串1',2,40,10,960).state,'candidate-mismatch');assert.equal(legs[2].picks[0].odd,'');
});
