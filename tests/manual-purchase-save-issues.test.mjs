import test from 'node:test';
import assert from 'node:assert/strict';
import {manualPurchaseSaveIssues as issues} from '../app/manual-purchase-save-issues.js';
const draft=()=>({prefix:'test',mode:'manual',date:'2026-11-08',purchasedAt:'2026-11-08T18:30',legs:[{match:{officialMatchId:'101',matchId:'周日001',salesDate:'2026-11-08',home:'主队',away:'客队',kickoffAt:'2026-11-08T12:00:00Z'},market:'had',picks:[{pick:'胜',odd:1.85}]}],multiplier:'1',amount:'2',confirmed:true,enabled:true});
const fields=value=>issues(value).map(i=>i.target.replace('test-',''));

test('manual and copied drafts enumerate each field and clear only resolved prompts',()=>{
 const value=draft();assert.deepEqual(issues(value),[]);
 value.legs[0].match=null;value.legs[0].market='';value.legs[0].picks=[];
 assert.deepEqual(fields(value),['leg-0-match','leg-0-market','leg-0-picks']);
 value.legs[0].market='had';assert.deepEqual(fields(value),['leg-0-match','leg-0-picks']);
 value.legs[0].picks=[{pick:'胜',odd:''}];assert.deepEqual(fields(value),['leg-0-match','leg-0-odd-0']);
 value.legs[0].match=draft().legs[0].match;value.legs[0].picks[0].odd=1.85;
 value.multiplier='1.5';value.amount='';value.purchasedAt='';value.confirmed=false;
 assert.deepEqual(fields(value),['purchasedAt','multiplier','amount','confirm']);
});

test('per-leg targets retain match identity and expose duplicate, handicap and pass limits',()=>{
 const value=draft();value.legs.push(structuredClone(value.legs[0]));value.amount='2';
 value.legs[1].market='hhad';value.legs[1].handicap='21';value.legs[1].picks=[{pick:'让胜',odd:1.8}];
 assert.ok(fields(value).includes('leg-1-match'));assert.ok(fields(value).includes('leg-1-handicap'));
 assert.match(issues(value).find(i=>i.target==='test-leg-1-match').label,/第 2 场（周日001）/);
 value.legs[1].market='crs';value.legs=Array.from({length:5},()=>structuredClone(value.legs[1]));
 assert.ok(fields(value).includes('leg-0-market'));
});

test('screenshot reviews point to editable prerequisites then the checkbox and retain duplicate guard',()=>{
 const value={...draft(),mode:'screenshot',imported:{printedBetCount:1},recognizedPass:'单关'};
 value.legs[0].review={reasons:['低置信度']};value.legs[0].picks[0].odd='';
 assert.deepEqual(fields(value),['leg-0-odd-0','leg-0-odd-0']);
 value.legs[0].picks[0].odd=1.85;assert.deepEqual(fields(value),['leg-0-review']);
 value.legs[0].reviewed=true;assert.deepEqual(issues(value),[]);
 value.saved=true;assert.deepEqual(fields(value),['tickets']);
 value.saved=false;value.unsupported=true;assert.deepEqual(fields(value),['rawText']);
 value.unsupported=false;value.recognizedPass='';assert.deepEqual(fields(value),['pass']);
 value.recognizedPass='2串1';assert.deepEqual(fields(value),['rawText']);
});

test('amount, invalid identity, printed count and session status have concrete destinations',()=>{
 const value=draft();value.amount='4';assert.deepEqual(fields(value),['amount']);
 value.amount='2';value.legs[0].match.kickoffAt='';assert.deepEqual(fields(value),['leg-0-match']);
 value.legs[0].match=draft().legs[0].match;value.mode='screenshot';value.imported={printedBetCount:2};value.recognizedPass='单关';
 assert.deepEqual(fields(value),['leg-0-picks']);
 value.enabled=false;assert.equal(fields(value)[0],'account');
 value.date='2026-02-30';assert.ok(fields(value).includes('date'));
});
