export interface ConnectionStatus {
  mode: "simulation";
  region: string;
  generation: number;
}
export interface Target { playerId: string; region: string }
export interface FindPlayerRequest { riotId: string }
export interface PlayerProfile {
  target: Target;
  name: string;
  tag: string;
  number: string;
  rank: string;
  regionName: string;
}
export interface MatchHistoryRequest {
  target: Target;
  cursor: string | null;
  pageSize: number;
  generation: number;
}
export interface Match {
  id: string;
  champion: string;
  mode: string;
  outcome: "win" | "loss" | "remake";
  kills: number;
  deaths: number;
  assists: number;
  minutes: number;
  playedOn: string;
}
export interface MatchPage {
  items: Match[];
  nextCursor: string | null;
  hasMore: boolean;
  source: "simulation";
  generation: number;
}
export interface MatchDetailRequest { target: Target; gameId: string; generation: number }
export type MatchDetail = Match;
export interface StatisticsRequest { target: Target; gameIds: string[]; generation: number }
export interface ChampionUsage { name: string; games: number; wins: number }
export interface PlayerStatistics {
  games: number;
  wins: number;
  winRate: number | null;
  kda: number | null;
  zeroDeaths: boolean;
  averageKills: number;
  averageDeaths: number;
  averageAssists: number;
  champions: ChampionUsage[];
}
export type QueryError =
  | { kind: "invalidInput"; message: string }
  | { kind: "playerNotFound"; message: string }
  | { kind: "accessDenied"; message: string }
  | { kind: "unavailable"; message: string }
  | { kind: "sessionChanged"; message: string };

export function queryError(error: unknown): QueryError {
  if (typeof error === "object" && error !== null && "kind" in error && "message" in error) {
    const { kind, message } = error;
    if (typeof message === "string") {
      switch (kind) {
        case "invalidInput": case "playerNotFound": case "accessDenied":
        case "unavailable": case "sessionChanged":
          return { kind, message };
      }
    }
  }
  return { kind: "unavailable", message: "无法使用桌面查询服务，请在 Tauri 窗口中重试。" };
}
export type ClientPresence = "running" | "notDetected" | "multipleClients" | "unavailable";

export interface LocalRecord {
  limit: number;
  source: "lcu" | "sgp";
  partial: boolean;
  own: boolean;
  name: string;
  tag: string;
  number: string;
  region: string | null;
  matches: Match[];
  statistics: PlayerStatistics;
  omitted: number;
  scoreboards: Record<string, ScoreboardRow[]>;
  teammates: Teammate[];
  teammateSample: number;
  opponents: Teammate[];
  opponentSample: number;
  detailFailures: number;
}

export interface LocalAnalysisRequest {
  riotId: string | null;
  number: string;
  limit: number;
  selection: { kind: "match"; gameId: string } | { kind: "recent" };
}

export interface ScoreboardRow {
  slot: number;
  team: number;
  name: string | null;
  champion: string;
  focus: boolean;
  won: boolean;
  kills: number;
  deaths: number;
  assists: number;
  damage: number | null;
  damageTaken: number | null;
  healing?: number | null;
  teammateHealing?: number | null;
  items?: (number | null)[];
  augments?: (number | null)[];
  gold: number | null;
  minions: number | null;
}

export interface Teammate {
  name: string;
  games: number;
  wins: number;
}

