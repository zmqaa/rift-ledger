import type { LocalRecord, Match, SnapshotIdentity } from "../../ipc/types";
import { hextechMatchFields, matchDay, mergeMatchMetadata } from "../../domain/matches";
import { hextechPlayerFields, mergeScoreboards } from "../../domain/scoreboards";
import { calculateStatistics, playersInRange } from "../../domain/matchStatistics";

const numericMatchFields = hextechMatchFields.filter((field) => field !== "gameVersion");

export function snapshotKey({ region, number, name, tag, limit }: SnapshotIdentity) {
  return JSON.stringify(region ? [region, number] : [region, number, name, tag, limit]);
}

export function snapshotUpdateCoverage(previous: readonly Pick<Match, "id">[], fetched: readonly Pick<Match, "id">[]) {
  const archived = new Set(previous.map(({ id }) => id));
  const received = new Set(fetched.map(({ id }) => id));
  let added = 0;
  for (const id of received) {
    if (!archived.has(id)) added++;
  }
  return { added, mayHaveGap: archived.size > 0 && received.size > 0 && added === received.size };
}

export function mergePreviewRecord(next: LocalRecord, older?: LocalRecord): LocalRecord {
  if (!older || !next.region || snapshotKey(next) !== snapshotKey(older)) return next;
  const byId = new Map(older.matches.map((match) => [match.id, match]));
  const seen = new Set<string>();
  const matches = next.matches.flatMap((match) => {
    if (seen.has(match.id)) return [];
    seen.add(match.id);
    const previous = byId.get(match.id);
    return [previous ? mergeMatchMetadata(match, previous) : match];
  });
  for (const match of older.matches) {
    if (seen.has(match.id)) continue;
    seen.add(match.id);
    matches.push(match);
  }
  matches.sort((a, b) => matchDay(b).localeCompare(matchDay(a)));
  const scoreboards = { ...next.scoreboards };
  for (const { id } of matches) {
    const previous = older.scoreboards[id];
    if (previous?.length) scoreboards[id] = mergeScoreboards(scoreboards[id] ?? [], previous);
  }
  const { teammates, opponents, teammateSample, opponentSample } = playersInRange(matches, scoreboards);
  return { ...next, matches, scoreboards, teammates, opponents, teammateSample, opponentSample,
    statistics: calculateStatistics(matches) };
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

const isNumber = (value: unknown) => typeof value === "number" && Number.isFinite(value);

function hasNumbers(value: Record<string, unknown>, fields: string[]) {
  return fields.every((field) => isNumber(value[field]));
}

function optionalNumbers(value: Record<string, unknown>, fields: readonly string[]) {
  return fields.every((field) => value[field] == null || isNumber(value[field]));
}

function isPlayerCount(value: unknown) {
  return isObject(value) && typeof value.name === "string" &&
    hasNumbers(value, ["games", "wins"]) && Number(value.games) > 0;
}

export function parseOfflineRecord(text: string): LocalRecord {
  return validateOfflineRecord(JSON.parse(text));
}

export function validateOfflineRecord(snapshot: unknown): LocalRecord {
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
        hasNumbers(match, ["kills", "deaths", "assists", "minutes"]) &&
        (match.gameVersion == null || typeof match.gameVersion === "string") &&
        optionalNumbers(match, numericMatchFields)) ||
      !isObject(stats) || !hasNumbers(stats, ["games", "wins", "averageKills", "averageDeaths", "averageAssists"]) ||
      (stats.kda !== null && !isNumber(stats.kda)) || (stats.winRate !== null && !isNumber(stats.winRate)) ||
      !Array.isArray(stats.champions) || !stats.champions.every(isPlayerCount) ||
      !Array.isArray(record.teammates) || !record.teammates.every(isPlayerCount) ||
      !Array.isArray(record.opponents) || !record.opponents.every(isPlayerCount) ||
      !isObject(record.scoreboards) || !Object.values(record.scoreboards).every((rows) =>
        Array.isArray(rows) && rows.every((row) => isObject(row) &&
          typeof row.champion === "string" && (row.name === null || typeof row.name === "string") &&
          hasNumbers(row, ["slot", "team", "kills", "deaths", "assists"]) && optionalNumbers(row, hextechPlayerFields)))) {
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
