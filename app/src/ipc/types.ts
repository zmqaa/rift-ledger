export interface FindPlayerRequest { riotId: string }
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
  gameVersion?: string | null;
  queueId?: number | null;
  gameDuration?: number | null;
  gameStartTimestamp?: number | null;
  gameEndTimestamp?: number | null;
  firstTurretKilledTime?: number | null;
}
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
  puuid?: string | null;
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

export type SnapshotIdentity = Pick<LocalRecord, "region" | "number" | "name" | "tag" | "limit">;

export interface SnapshotSummary extends SnapshotIdentity {
  own: boolean;
  matchCount: number;
  oldest: string | null;
  latest: string | null;
  savedAt: number | null;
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
  puuid?: string | null;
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
  totalTimeSpentDead?: number | null;
  damageSelfMitigated?: number | null;
  totalDamageShieldedOnTeammates?: number | null;
  timeCCingOthers?: number | null;
  damageDealtToTurrets?: number | null;
  enemyChampionImmobilizations?: number | null;
  snowballsHit?: number | null;
  skillshotsHit?: number | null;
  skillshotsDodged?: number | null;
  pentaKills?: number | null;
  quadraKills?: number | null;
  tripleKills?: number | null;
  largestKillingSpree?: number | null;
  largestCriticalStrike?: number | null;
  longestTimeSpentLiving?: number | null;
  enemyMissingPings?: number | null;
  survivedSingleDigitHpCount?: number | null;
  saveAllyFromDeath?: number | null;
  dodgeSkillShotsSmallWindow?: number | null;
  survivedThreeImmobilizesInFight?: number | null;
  outnumberedKills?: number | null;
  soloKills?: number | null;
  firstBloodKill?: boolean | null;
  doubleKills?: number | null;
  goldSpent?: number | null;
  allInPings?: number | null;
  assistMePings?: number | null;
  getBackPings?: number | null;
  onMyWayPings?: number | null;
  spell1Casts?: number | null;
  spell2Casts?: number | null;
  spell3Casts?: number | null;
  spell4Casts?: number | null;
  abilityUses?: number | null;
  effectiveHealAndShielding?: number | null;
  flawlessAces?: number | null;
  hadOpenNexus?: number | null;
  killsNearEnemyTurret?: number | null;
  killsUnderOwnTurret?: number | null;
  knockEnemyIntoTeamAndKill?: number | null;
  multikillsAfterAggressiveFlash?: number | null;
  tookLargeDamageSurvived?: number | null;
}

export interface Teammate {
  name: string;
  games: number;
  wins: number;
}

