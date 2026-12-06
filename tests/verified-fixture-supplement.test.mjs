import test from 'node:test';
import assert from 'node:assert/strict';
import supplement from '../data/result-supplements/2026-12-06-official-identity.json' with {type:'json'};
import {applyVerifiedFixtureSupplement} from '../app/verified-fixture-supplement.js';
import {flagPendingArchiveResults,resolvedArchiveResultCorrections} from '../app/archive-result-sync.js';
import {resultIdentityMatches,mergeResultRecoveryQueues} from '../app/result-recovery.js';
import {halfFullActual} from '../app/half-full-actual.js';

test('official evidence recovers four exact fixtures after old durable quarantine replay',()=>{
 const original={resultSync:{identityConflicts:supplement.resolvedConflicts,recoveryQueue:[]},resultCache:{}};
 const before=structuredClone(original),projection=applyVerifiedFixtureSupplement(original,supplement);
 assert.deepEqual(projection.identityConflicts,[]);
 const corrections=resolvedArchiveResultCorrections(projection.resultCache,projection.identityResolutions,projection.identityConflicts);
 assert.equal(Object.keys(corrections).length,4);
 for(const result of supplement.results){
  const match={...result,resultIdentityPending:true};
  const [snapshot]=flagPendingArchiveResults([{matches:[match]}],projection.identityConflicts,Object.keys(corrections).map(key=>key.slice(9)));
  assert.equal(snapshot.matches[0].resultIdentityPending,false);
  assert(resultIdentityMatches(result,snapshot.matches[0],result.salesDate));
  assert.equal(mergeResultRecoveryQueues([{...match,dates:[result.date],reason:'identity_conflict'}],[],Object.values(corrections),[]).length,0);
  assert.equal(halfFullActual(result)?.label,result.halfFullResult);
 }
 assert.deepEqual(original,before);
 assert.equal(projection.resultCache['official|2043006'].officialHadAvailable,false);
 assert.equal(projection.resultCache['official|2043006'].hadResult,'');
});

test('new team conflicts and different scores remain isolated',()=>{
 const conflict={...supplement.resolvedConflicts[0],resultHome:'另一队'};
 assert.deepEqual(applyVerifiedFixtureSupplement({resultSync:{identityConflicts:[conflict]}},supplement).identityConflicts,[conflict]);
 const result=supplement.results[0],key='official|'+result.officialMatchId;
 const projection=applyVerifiedFixtureSupplement({resultCache:{[key]:{...result,fullScore:'9:9'}}},supplement);
 assert.equal(projection.identityConflicts[0].reason,'conflicting_scores');
 assert.equal(resolvedArchiveResultCorrections(projection.resultCache,projection.identityResolutions,projection.identityConflicts)[key],undefined);
 const prior={...result,halfScore:'1:0'};
 assert.equal(applyVerifiedFixtureSupplement({resultCache:{[key]:prior}},supplement).resultCache[key].halfScore,'1:0');
});
