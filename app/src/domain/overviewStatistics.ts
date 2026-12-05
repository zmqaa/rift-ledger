import type { LocalRecord, Match } from "../ipc/types";
import { completedMatches, matchDay, matchMinutes } from "./matches";
import { damageConversion, hasMetric, teamShare } from "./scoreboards";

const scoreboardMetrics = [
  "damage", "damageDealtToTurrets", "gold", "damageTaken", "damageSelfMitigated",
  "healing", "teammateHealing", "totalDamageShieldedOnTeammates", "timeCCingOthers",
  "enemyChampionImmobilizations",
] as const;

const overviewDetailFields = [
  "damage", "gold", "damageTaken", "healing", "teammateHealing", "totalDamageShieldedOnTeammates",
] as const;

const metricKeys = [...scoreboardMetrics, "damagePerMinute", "conversion", "damageShare", "goldShare", "damageTakenShare",
  "healingShare", "teammateHealingShare", "totalDamageShieldedOnTeammatesShare"] as const;
export type OverviewMetric = typeof metricKeys[number];
type Sample = { sum: number; divisor: number; games: number };
type MetricSamples = Partial<Record<OverviewMetric, Sample>>;
function addSample(metrics: MetricSamples, key: OverviewMetric, value: number, divisor = 1) {
  const sample = metrics[key] ??= { sum: 0, divisor: 0, games: 0 };
  sample.sum += value;
  sample.divisor += divisor;
  sample.games++;
}

export function metricValue(sample: Sample | undefined) {
  return sample ? sample.sum / sample.divisor : null;
}

function recentResults(matchesByDay: Map<string, Match[]>) {
  const recent: Match[] = [];
  const days = [...matchesByDay].sort(([a], [b]) => b.localeCompare(a));
  for (const [, matches] of days) {
    // Date-only snapshots already store matches newest first within each day.
    if (matches.every(({ gameStartTimestamp }) => hasMetric(gameStartTimestamp) && gameStartTimestamp > 0)) {
      matches.sort((a, b) => (b.gameStartTimestamp ?? 0) - (a.gameStartTimestamp ?? 0));
    }
    recent.push(...matches.slice(0, 10 - recent.length));
    if (recent.length === 10) break;
  }
  return recent.reverse();
}

export function calculateOverview(matches: Match[], scoreboards: LocalRecord["scoreboards"],
  recentMatchIds?: ReadonlySet<string>, champion?: string) {
  const total = { games: 0, metrics: {} as MetricSamples };
  const matchesByDay = new Map<string, Match[]>();
  let fivePlayerShares = true;
  let canFillDetails = false;
  let durationTotal = 0;
  let durationGames = 0;

  for (const match of completedMatches(matches)) {
    if (champion && match.champion !== champion) continue;
    total.games++;
    const minutes = matchMinutes(match);
    if (Number.isFinite(minutes) && minutes > 0) {
      durationTotal += minutes;
      durationGames++;
    }
    const day = matchDay(match);
    const dayMatches = matchesByDay.get(day);
    if (dayMatches) dayMatches.push(match);
    else matchesByDay.set(day, [match]);

    const rows = scoreboards[match.id] ?? [];
    const player = rows.find((row) => row.focus);
    if (recentMatchIds?.has(match.id) && overviewDetailFields.some((key) => !hasMetric(player?.[key]))) {
      canFillDetails = true;
    }
    if (!player) continue;
    const team = rows.filter((row) => row.team === player.team);
    const damageShare = teamShare(player, team, "damage");
    const shares = {
      damageShare,
      goldShare: teamShare(player, team, "gold"),
      damageTakenShare: teamShare(player, team, "damageTaken"),
      healingShare: teamShare(player, team, "healing"),
      teammateHealingShare: teamShare(player, team, "teammateHealing"),
      totalDamageShieldedOnTeammatesShare: teamShare(player, team, "totalDamageShieldedOnTeammates"),
    } satisfies Partial<Record<OverviewMetric, number | null>>;
    if (fivePlayerShares && Object.values(shares).some((value) => value !== null)) {
      fivePlayerShares = team.length === 5 && new Set(team.map(({ slot }) => slot)).size === 5;
    }
    const conversion = damageConversion(player, team, damageShare);
    for (const key of scoreboardMetrics) {
      const value = player[key];
      if (hasMetric(value)) addSample(total.metrics, key, value);
    }
    if (hasMetric(player.damage) && Number.isFinite(minutes) && minutes > 0) {
      addSample(total.metrics, "damagePerMinute", player.damage, minutes);
    }
    for (const key of Object.keys(shares) as (keyof typeof shares)[]) {
      const value = shares[key];
      if (value !== null) addSample(total.metrics, key, value);
    }
    if (conversion !== null) addSample(total.metrics, "conversion", conversion);
  }

  return { total, recentMatches: recentResults(matchesByDay), fivePlayerShares, canFillDetails,
    averageMinutes: durationGames ? durationTotal / durationGames : null, durationGames };
}
