import type {BasketballMatch} from './types';
export interface BasketballResult {
  sport:'basketball';matchId:string;matchNum:string;salesDate:string;matchDate:string;league:string;home:string;away:string;homeTeamId:string;awayTeamId:string;
  status:'verified'|'pending'|'conflict';outcome:'final'|'void'|null;homeScore:number|null;awayScore:number|null;reason:string;sourceUrl:string;fetchedAt:string;
  verification:'official-id-date-teams-v1';officialStatus:string;officialFinalScore:string;
}
export const BASKETBALL_RESULTS_URL:string;
export const BASKETBALL_RESULT_VERIFICATION:'official-id-date-teams-v1';
export function verifyBasketballResult(match:BasketballMatch,rows:Record<string,unknown>[],provenance:{sourceUrl:string;fetchedAt:string}):BasketballResult;
export function parseBasketballResultsPage(payload:unknown):{rows:Record<string,unknown>[];pages:number;upstreamUpdatedAt:string};
export function fetchBasketballResults(options:{matches:BasketballMatch[];fetcher?:typeof fetch;now?:(()=>number)|number;timeoutMs?:number}):Promise<BasketballResult[]>;
