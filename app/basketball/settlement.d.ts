import type {BasketballResult} from './results.js';
export type BasketballSettlementStatus='won'|'lost'|'pending'|'void'|'conflict';
export function basketballWinningCode(market:string,line:number|null,homeScore:number,awayScore:number):string|null;
export function settleBasketballRecord<T extends {snapshot?:{matches?:unknown[]};plans?:unknown[]}>(record:T,resultsArray?:BasketballResult[]):T & {plans:Array<Record<string,unknown>&{status:BasketballSettlementStatus;stake:number;returnAmount:number|null;profit:number|null}>};
