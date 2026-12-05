import type { Match, ScoreboardRow } from "../ipc/types";

export const hextechMode = "海克斯大乱斗";
export const hextechMatchFields = ["gameVersion", "queueId", "gameDuration", "gameStartTimestamp", "gameEndTimestamp",
  "firstTurretKilledTime"] as const satisfies readonly (keyof Match)[];

export function resolveMatchMode({ mode, queueId }: Pick<Match, "mode" | "queueId">,
  rows: readonly Pick<ScoreboardRow, "augments">[] = []) {
  if (queueId === 2400 || queueId === 2410 || queueId === 3270) return hextechMode;
  if (queueId == null && (mode === "其他模式" || mode === "极地大乱斗") && rows.some(({ augments }) =>
    Array.isArray(augments) && augments.some((id) => typeof id === "number" && Number.isInteger(id) && id > 0))) {
    return hextechMode;
  }
  return mode;
}

export function matchDay({ playedOn }: Pick<Match, "playedOn">) {
  return playedOn.slice(0, 10);
}

export function isMatchDay(day: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return false;
  const date = new Date(day);
  return Number.isFinite(date.valueOf()) && date.toISOString().slice(0, 10) === day;
}

export function matchMinutes({ gameDuration, minutes }: Pick<Match, "gameDuration" | "minutes">) {
  return typeof gameDuration === "number" && Number.isFinite(gameDuration) && gameDuration >= 0
    ? gameDuration / 60 : minutes;
}

export function mergeMatchMetadata(primary: Match, fallback: Match) {
  const match = { ...primary };
  function fillField<Key extends typeof hextechMatchFields[number]>(key: Key) {
    if (match[key] == null && fallback[key] != null) match[key] = fallback[key];
  }
  hextechMatchFields.forEach(fillField);
  const mode = resolveMatchMode(match);
  if (mode !== "其他模式") match.mode = mode;
  else if (match.queueId == null && fallback.mode !== "其他模式") match.mode = fallback.mode;
  return match;
}

export function* completedMatches(matches: readonly Match[]) {
  const seen = new Set<string>();
  for (const match of matches) {
    if (match.outcome === "remake" || seen.has(match.id)) continue;
    seen.add(match.id);
    yield match;
  }
}
