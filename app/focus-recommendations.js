import { PURCHASE_PLAN_DEFINITIONS } from './purchase-plan-engine.js';
import { PREDICTION_PIPELINE_VERSION } from './prediction-model.js';

const ids = ['daily-best-2','high-probability-4','had-safe-2','tenfold-safe-2','twofold-a','twofold-b','twofold-c'];
export const FOCUS_MODULES = Object.freeze(ids.map(id => Object.freeze({...PURCHASE_PLAN_DEFINITIONS.find(def => def.id === id)})));
const array = value => Array.isArray(value) ? value : [];
const officialId = match => String(match?.officialMatchId || match?.matchId || '');

// Preserve every captured batch. Only copies of the same source capture collapse.
export function collectFocusRecommendations({archive = {}, trials = [], locals = [], date = '', moduleIds = ids} = {}) {
  const sources = [
    ...array(archive.purchasePlanSnapshots).map(wrapper => ({set:wrapper.planSet, wrapper, kind:'archive'})),
    ...array(archive.snapshots).map(wrapper => ({set:wrapper.purchasePlans, wrapper, kind:'legacy'})),
    ...array(Array.isArray(trials) ? trials : trials?.trials).map(set => ({set,kind:'manual'})),
    ...array(locals).map(set => ({set,kind:'local'})),
  ];
  const seen = new Set(), rows = [];
  for (const {set, wrapper = {}, kind} of sources) {
    if (!set || !Array.isArray(set.plans) || (date && set.date !== date) || set.recordType === 'daily-best-prospective') continue;
    const planSet = {...set};
    for (const field of ['snapshotId','capturedAt','contentHash','oddsFetchedAt','qualityStatus']) {
      if (wrapper[field] !== undefined) planSet[field] = wrapper[field];
    }
    const sourceId = planSet.snapshotId || `${set.date}|${planSet.capturedAt || set.generatedAt}|${set.scheduledTime || ''}|${planSet.contentHash || ''}`;
    for (const plan of set.plans) {
      if (!moduleIds.includes(plan.id)) continue;
      const key = `${sourceId}|${plan.id}`;
      if (seen.has(key)) continue;
      seen.add(key);
      rows.push({key,moduleId:plan.id,plan,planSet,sourceId,sourceKind:String(sourceId).startsWith('manual-trial-')?'manual':kind,
        batch:set.scheduledTime || 'current',capturedAt:planSet.capturedAt || set.generatedAt || '',qualityStatus:planSet.qualityStatus || 'unknown'});
    }
  }
  return rows.sort((a,b) => b.capturedAt.localeCompare(a.capturedAt));
}

