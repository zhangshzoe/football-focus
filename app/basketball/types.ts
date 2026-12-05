export type BasketballMarketKey = "mnl" | "hdc" | "hilo" | "wnm";

export interface BasketballOption {
  code: string;
  label: string;
  odd: number;
}

export interface BasketballMarket {
  key: BasketballMarketKey;
  label: string;
  status: "available" | "unavailable";
  line: number | null;
  allowSingle: boolean;
  allowParlay: boolean;
  maxPass: number;
  options: BasketballOption[];
  reason: string | null;
  sourceUpdatedAt: string | null;
  cutoffAt?: string | null;
}

export interface BasketballTeamIdentitySide {
  teamId: string;
  abbName: string;
  allName: string;
  aliases: string[];
}

export interface BasketballTeamIdentity {
  policyVersion: 'basketball-official-names-v1';
  status: 'verified' | 'unavailable' | 'conflict';
  sourceUrl: string;
  fetchedAt: string;
  matchId: string;
  matchNum: string;
  league: string;
  salesDate: string;
  kickoffAt: string;
  reason: string | null;
  home: BasketballTeamIdentitySide;
  away: BasketballTeamIdentitySide;
}

export interface BasketballMatch {
  id: string;
  matchNum: string;
  league: string;
  home: string;
  away: string;
  homeTeamId?: string;
  awayTeamId?: string;
  homeTeamAbbName?: string;
  homeTeamAllName?: string;
  awayTeamAbbName?: string;
  awayTeamAllName?: string;
  teamIdentity?: BasketballTeamIdentity;
  salesDate: string;
  kickoffAt: string;
  cutoffAt: string | null;
  status: string;
  markets: Record<BasketballMarketKey, BasketballMarket>;
}

export interface BasketballSnapshot {
  sport: "basketball";
  source: string;
  sourceUrl: string;
  fetchedAt: string;
  status: "ready" | "partial" | "failed";
  matches: BasketballMatch[];
  warnings: string[];
  error?: string;
  deliveryMode?: "server" | "browser-direct";
  serverError?: string;
}
