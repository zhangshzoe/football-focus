import type {Recommendation, RecommendationLeg} from './model.js';

export type HistoryStatus = 'won' | 'lost' | 'pending' | 'void' | 'conflict';
export interface HistoryLeg extends RecommendationLeg {
  status: HistoryStatus;
  homeScore: number | null;
  awayScore: number | null;
  resultReason?: string;
}
export interface HistoryPlan extends Omit<Recommendation, 'legs'> {
  status: HistoryStatus;
  stake: number;
  returnAmount: number | null;
  profit: number | null;
  legs: HistoryLeg[];
}
export interface HistoryRecord {
  recordId: string;
  date: string;
  slot: '1700' | '2100';
  scheduledAt: string;
  capturedAt: string;
  sourceFetchedAt: string;
  sourceUrl: string;
  contentHash: string;
  status: 'recorded' | 'no_recommendation';
  plans: HistoryPlan[];
}
export interface HistoryAttempt {
  attemptId: string;
  date: string;
  slot: '1700' | '2100';
  status: 'failed' | 'missed';
  attemptedAt: string;
  reason: string;
}
export interface HistoryResponse {
  schemaVersion: 1;
  sport: 'basketball';
  loadedAt: string;
  updatedAt: string | null;
  records: HistoryRecord[];
  attempts: HistoryAttempt[];
}
