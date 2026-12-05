import test from 'node:test';
import assert from 'node:assert/strict';
import {basketballSaveIssues} from '../app/basketball/save-issues.js';

const draft=()=>({prefix:'form-1',mode:'manual',scan:null,date:'2026-12-05',time:'2026-12-05T20:00',multiple:'1',amount:'2',legs:[{matchNum:'周六301',home:'主队',away:'客队',marketKey:'mnl',line:'',options:[{code:'h',odd:'1.78'}]}]});
test('valid manual, screenshot and saved-ticket drafts have no field blockers',()=>{
 for(const mode of ['manual','screenshot','recommendation']){
  const d=draft();d.mode=mode;if(mode==='screenshot')d.scan={passType:'单关'};
  assert.deepEqual(basketballSaveIssues(d),[]);
 }
});
test('basketball blockers identify the match and each individual option field',()=>{
 const d=draft();d.legs.push({...structuredClone(d.legs[0]),matchNum:'周六302',home:'',away:'',marketKey:'hdc',line:'2',options:[{code:'h',odd:''},{code:'h',odd:'1'}]});
 const issues=basketballSaveIssues(d);
 for(const field of ['home','away','line','odd-0','odd-1','option-1'])assert.ok(issues.some(i=>i.target==='form-1-leg-1-'+field),field);
 assert.ok(issues.filter(i=>i.target.includes('leg-')).every(i=>i.label.includes('第2场（周六302）')));
 d.legs[1].home='主队二';d.legs[1].away='客队二';d.legs[1].line='-2.5';d.legs[1].options=[{code:'a',odd:'1.8'}];
 assert.deepEqual(basketballSaveIssues(d),[]);
});
test('basketball ticket-level blockers target date, time, multiplier, amount and original scan text',()=>{
 const d=draft();Object.assign(d,{mode:'screenshot',scan:{passType:'2串1'},date:'2026-02-30',time:'',multiple:'0',amount:''});
 const issues=basketballSaveIssues(d);
 for(const key of ['date','time','multiple','amount','scan-text'])assert.ok(issues.some(i=>i.target==='form-1-'+key),key);
 d.date='2026-12-05';d.time='2026-12-05T20:00';d.multiple='2';d.amount='2';d.scan.passType='单关';
 assert.deepEqual(basketballSaveIssues(d).map(i=>i.target),['form-1-amount']);
 d.amount='4';assert.deepEqual(basketballSaveIssues(d),[]);
});
