import history from '../../../../data/basketball-history-index.json';
import {settleBasketballRecord} from '../../../basketball/settlement.js';
import type {BasketballResult} from '../../../basketball/results.js';
import type {BasketballSnapshot} from '../../../basketball/types';
import type {Recommendation} from '../../../basketball/model.js';
import type {HistoryRecord} from '../../../basketball/history-types';

type RawRecord=Omit<HistoryRecord,'plans'> & {snapshot:BasketballSnapshot;plans:Recommendation[];modelVersion:string};
const stored=history as unknown as {records:RawRecord[];results:BasketballResult[]};

export async function GET(){
  const records=stored.records.map(record=>{
    const settled=settleBasketballRecord(record,stored.results);
    // Source snapshots stay in immutable storage; the public response contains
    // the original recommended legs and their settlement, not every raw market.
    const {snapshot,...visible}=settled;
    void snapshot;return visible;
  });
  return Response.json({schemaVersion:1,sport:'basketball',loadedAt:new Date().toISOString(),updatedAt:history.updatedAt,records,attempts:history.attempts},{headers:{'Cache-Control':'no-store, max-age=0'}});
}
