import type { LocalRecord, ScoreboardRow } from "../../ipc/types";

function fillSlots(primary?: (number | null)[], fallback?: (number | null)[]) {
  if (!Array.isArray(primary)) return Array.isArray(fallback) ? fallback : undefined;
  if (!Array.isArray(fallback)) return primary;
  return Array.from({ length: Math.max(primary.length, fallback.length) }, (_, index) =>
    primary[index] ?? fallback[index] ?? null);
}

export function mergeScoreboards(primary: ScoreboardRow[], secondary: ScoreboardRow[]) {
  const [roster, fallback] = primary.length >= secondary.length ? [primary, secondary] : [secondary, primary];
  if (!fallback.length) return roster;
  const bySlot = new Map(fallback.map((row) => [row.slot, row]));
  return roster.map((row) => {
    const other = bySlot.get(row.slot);
    if (!other || row.team !== other.team || row.champion !== other.champion) return row;
    return {
      ...row,
      name: row.name ?? other.name,
      damage: row.damage ?? other.damage,
      damageTaken: row.damageTaken ?? other.damageTaken,
      gold: row.gold ?? other.gold,
      minions: row.minions ?? other.minions,
      healing: row.healing ?? other.healing,
      teammateHealing: row.teammateHealing ?? other.teammateHealing,
      items: fillSlots(row.items, other.items),
      augments: fillSlots(row.augments, other.augments),
    };
  });
}

export function mostCompleteScoreboard(record: LocalRecord, matchId: string, snapshots: { record: LocalRecord }[]) {
  let rows = record.scoreboards[matchId] ?? [];
  if (record.region === null) return rows;

  for (const { record: saved } of snapshots) {
    if (saved.region !== record.region || saved.number !== record.number) continue;
    const candidate = saved.scoreboards[matchId];
    if (candidate) rows = mergeScoreboards(rows, candidate);
  }
  return rows;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

const isNumber = (value: unknown) => typeof value === "number" && Number.isFinite(value);

function hasNumbers(value: Record<string, unknown>, fields: string[]) {
  return fields.every((field) => isNumber(value[field]));
}

function isPlayerCount(value: unknown) {
  return isObject(value) && typeof value.name === "string" &&
    hasNumbers(value, ["games", "wins"]) && Number(value.games) > 0;
}

export function parseOfflineRecord(text: string): LocalRecord {
  const snapshot: unknown = JSON.parse(text);
  if (!isObject(snapshot) || snapshot.version !== 1 || !isObject(snapshot.record)) {
    throw new Error("请选择本工具导出的离线战绩 JSON 文件。");
  }
  const record = snapshot.record;
  const stats = record.statistics;
  if ((record.source !== "sgp" && record.source !== "lcu") ||
      typeof record.name !== "string" || typeof record.tag !== "string" || typeof record.number !== "string" ||
      (record.region !== null && typeof record.region !== "string") ||
      !hasNumbers(record, ["limit", "omitted", "teammateSample", "opponentSample", "detailFailures"]) ||
      !Array.isArray(record.matches) || !record.matches.every((match) => isObject(match) &&
        ["id", "champion", "mode", "playedOn"].every((field) => typeof match[field] === "string") &&
        (match.outcome === "win" || match.outcome === "loss" || match.outcome === "remake") &&
        hasNumbers(match, ["kills", "deaths", "assists", "minutes"])) ||
      !isObject(stats) || !hasNumbers(stats, ["games", "wins", "averageKills", "averageDeaths", "averageAssists"]) ||
      (stats.kda !== null && !isNumber(stats.kda)) || (stats.winRate !== null && !isNumber(stats.winRate)) ||
      !Array.isArray(stats.champions) || !stats.champions.every(isPlayerCount) ||
      !Array.isArray(record.teammates) || !record.teammates.every(isPlayerCount) ||
      !Array.isArray(record.opponents) || !record.opponents.every(isPlayerCount) ||
      !isObject(record.scoreboards) || !Object.values(record.scoreboards).every((rows) =>
        Array.isArray(rows) && rows.every((row) => isObject(row) &&
          typeof row.champion === "string" && (row.name === null || typeof row.name === "string") &&
          hasNumbers(row, ["slot", "team", "kills", "deaths", "assists"])))) {
    throw new Error("离线战绩文件缺少必要字段或格式有误。");
  }
  return snapshot.record as unknown as LocalRecord;
}

export function downloadOfflineRecord(record: LocalRecord) {
  const file = new Blob([JSON.stringify({ version: 1, record })], { type: "application/json" });
  const url = URL.createObjectURL(file);
  const link = document.createElement("a");
  link.href = url;
  link.download = `rift-ledger-${record.number}-${Date.now()}.json`;
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  return link.download;
}
