import type {BasketballSnapshot, BasketballMarketKey, BasketballOption, BasketballMatch, BasketballTeamIdentity} from './types';
export interface PredictionOption extends BasketballOption {probability: number}
export interface PredictionMarket {key: BasketballMarketKey; label: string; line: number | null; options: PredictionOption[]; eligible: boolean; reason: string | null}
export interface Prediction {matchId: string; teamIdentity?: BasketballTeamIdentity; eligible: boolean; reason: string | null; markets: PredictionMarket[]}
export interface RecommendationLeg extends Pick<BasketballMatch, 'homeTeamId' | 'homeTeamAbbName' | 'homeTeamAllName' | 'awayTeamId' | 'awayTeamAbbName' | 'awayTeamAllName' | 'teamIdentity'> {matchId: string; matchNum: string; home: string; away: string; kickoffAt: string; marketKey: BasketballMarketKey; marketLabel: string; line: number | null; options: PredictionOption[]}
export interface Recommendation {id: string; title: string; legs: RecommendationLeg[]; probability: number; baseStake: number; minReturn: number; maxReturn: number; expectedReturn: number; notes: string[]}
export type BasketballPrediction = Prediction;
export type BasketballRecommendation = Recommendation;
export declare const BASKETBALL_MAX_AGE_MS: number;
export function buildBasketballPredictions(snapshot: BasketballSnapshot, now?: number): BasketballPrediction[];
export function buildBasketballRecommendations(snapshot: BasketballSnapshot, now?: number): BasketballRecommendation[];
