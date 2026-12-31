import type { LocalRecord, ScoreboardRow } from "../ipc/types";

export const hextechPlayerFields = [
  "totalTimeSpentDead", "damageSelfMitigated", "totalDamageShieldedOnTeammates", "timeCCingOthers",
  "enemyChampionImmobilizations", "damageDealtToTurrets", "snowballsHit", "skillshotsHit", "skillshotsDodged",
  "pentaKills", "quadraKills", "tripleKills", "largestKillingSpree", "largestCriticalStrike",
  "longestTimeSpentLiving", "enemyMissingPings", "survivedSingleDigitHpCount", "saveAllyFromDeath",
  "dodgeSkillShotsSmallWindow", "survivedThreeImmobilizesInFight", "outnumberedKills", "soloKills",
  "firstBloodKill", "doubleKills", "goldSpent", "allInPings", "assistMePings", "getBackPings", "onMyWayPings",
  "spell1Casts", "spell2Casts", "spell3Casts", "spell4Casts", "abilityUses", "effectiveHealAndShielding",
  "flawlessAces", "hadOpenNexus", "killsNearEnemyTurret", "killsUnderOwnTurret", "knockEnemyIntoTeamAndKill",
  "multikillsAfterAggressiveFlash", "tookLargeDamageSurvived",
] as const satisfies readonly (keyof ScoreboardRow)[];

const scalarFields = ["puuid", "name", "damage", "damageTaken", "gold", "minions", "healing", "teammateHealing",
  ...hextechPlayerFields] as const satisfies readonly (keyof ScoreboardRow)[];

function fillSlots(primary?: (number | null)[], fallback?: (number | null)[]) {
  if (!Array.isArray(primary)) return Array.isArray(fallback) ? fallback : undefined;
  if (!Array.isArray(fallback)) return primary;
  return Array.from({ length: Math.max(primary.length, fallback.length) }, (_, index) =>
    primary[index] ?? fallback[index] ?? null);
}

export function mergeScoreboards(primary: ScoreboardRow[], secondary: ScoreboardRow[]) {
  if (primary === secondary) return primary;
  const [roster, fallback] = primary.length >= secondary.length ? [primary, secondary] : [secondary, primary];
  if (!fallback.length) return roster;
  const bySlot = new Map(fallback.map((row) => [row.slot, row]));
  return roster.map((row) => {
    const other = bySlot.get(row.slot);
    if (!other || row.team !== other.team || row.champion !== other.champion) return row;
    const merged: ScoreboardRow = { ...row, items: fillSlots(row.items, other.items), augments: fillSlots(row.augments, other.augments) };
    function fillField<Key extends typeof scalarFields[number]>(key: Key, previous: ScoreboardRow) {
      if (merged[key] == null && previous[key] != null) merged[key] = previous[key];
    }
    scalarFields.forEach((key) => fillField(key, other));
    return merged;
  });
}

export function mostCompleteScoreboard(record: LocalRecord, matchId: string, supplement: LocalRecord | null) {
  const rows = record.scoreboards[matchId] ?? [];
  if (!record.region || !supplement || supplement.region !== record.region || supplement.number !== record.number) return rows;
  const candidate = supplement.scoreboards[matchId];
  return candidate ? mergeScoreboards(rows, candidate) : rows;
}

export const isItemSlot = (value: unknown): value is number =>
  typeof value === "number" && Number.isInteger(value) && value >= 0;

export function knownEquipmentSlots(items: ScoreboardRow["items"]) {
  return Array.isArray(items) ? items.slice(0, 6).filter(isItemSlot) : [];
}

export const hasMetric = (value: number | null | undefined): value is number =>
  typeof value === "number" && Number.isFinite(value) && value >= 0;

type TeamMetric = "damage" | "damageTaken" | "gold" | "healing" | "teammateHealing" | "totalDamageShieldedOnTeammates";

export function teamMetricTotal(team: readonly ScoreboardRow[], metric: TeamMetric) {
  if (team.length < 2 || !team.every((row) => row.team > 0 && hasMetric(row[metric]))) return null;
  return team.reduce((sum, row) => sum + (row[metric] ?? 0), 0);
}

export function teamShare(player: ScoreboardRow, team: readonly ScoreboardRow[], metric: TeamMetric) {
  const total = teamMetricTotal(team, metric);
  const value = player[metric];
  return total && player.team > 0 && hasMetric(value) ? value / total : null;
}

export function damageConversion(player: ScoreboardRow, team: readonly ScoreboardRow[],
  damageShare = teamShare(player, team, "damage")) {
  const goldShare = teamShare(player, team, "gold");
  return damageShare !== null && goldShare !== null && goldShare > 0 ? damageShare / goldShare : null;
}
