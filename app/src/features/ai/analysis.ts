import portraits from "../../components/ui/champion-portraits.json";
import { hasChampionRole } from "../../components/ui/championRoles";
import { hextechMode, matchDay, matchMinutes, resolveMatchMode } from "../../domain/matches";
import { hasMetric } from "../../domain/scoreboards";
import type { LocalRecord, ScoreboardRow } from "../../ipc/types";
import { groupMatches, groupPlayers } from "../group/groupAnalysisData";

type Player = { id: string; name: string };
type GroupGame = ReturnType<typeof groupMatches>[number];
type Game = Pick<GroupGame, "id" | "region" | "mode" | "date" | "minutes" | "rows">;
type Appearance = ReturnType<typeof appearance>;
type Scope = { mode: string; start: string; end: string; minMinutes: number };

const aliases = new Map(Object.entries(portraits).map(([name, file]) => [name.toLowerCase(), file]));
const heroKey = (name: string) => aliases.get(name.trim().toLowerCase()) ?? name.trim().toLowerCase();
const rounding = (value: number) => Math.round(value * 100) / 100;
const metrics = ["damage", "deaths", "damageTaken", "healing"] as const;
const weights = [30.8533028468, -26.8450312436, 16.9100570468, 5.8498808674];

function appearance(game: Game, player: Player, row: ScoreboardRow, lineup: string[], hasBoard = true) {
  const allies = game.rows.filter((ally) => ally.team === row.team);
  const kills = allies.reduce((sum, ally) => sum + ally.kills, 0);
  const participation = allies.length === 5 && kills > 0 ? (row.kills + row.assists) / kills : null;
  function share(field: typeof metrics[number], rows: readonly ScoreboardRow[], required: number) {
    if (rows.length !== required || !rows.every((entry) => hasMetric(entry[field])) || !hasMetric(row[field])) return null;
    const total = rows.reduce((sum, entry) => sum + (entry[field] ?? 0), 0);
    return total > 0 ? row[field] / total : 0;
  }
  const shares = metrics.map((field) => share(field, game.rows, 10));
  const score = game.mode === hextechMode && participation !== null && shares.every((value) => value !== null)
    ? -1.4634177417 + 12.2960686619 * participation
      + shares.reduce<number>((sum, value, index) => sum + (value ?? 0) * (weights[index] ?? 0), 0) : null;
  const percent = (value: number | null) => value === null ? null : rounding(100 * value);
  return {
    id: game.id, region: game.region, mode: game.mode, date: game.date, minutes: game.minutes,
    player: player.name, champion: row.champion, won: row.won, lineup, hasBoard,
    kills: row.kills, deaths: row.deaths, assists: row.assists, damage: row.damage,
    damageTaken: row.damageTaken, healing: row.healing ?? null, teammateHealing: row.teammateHealing ?? null,
    participationPct: percent(participation), score: score === null ? null : rounding(score),
    damagePerMinute: hasMetric(row.damage) && game.minutes > 0 ? rounding(row.damage / game.minutes) : null,
    damageSharePct: percent(share("damage", allies, 5)), deathSharePct: percent(share("deaths", allies, 5)),
    takenSharePct: percent(share("damageTaken", allies, 5)), healingSharePct: percent(share("healing", allies, 5)),
    items: row.items, augments: row.augments,
    shields: row.totalDamageShieldedOnTeammates, crowdControlSeconds: row.timeCCingOthers,
  };
}

function isZeroRecord(row: ScoreboardRow) {
  return ["kills", "assists", ...metrics].every((field) => row[field as keyof ScoreboardRow] === 0);
}

export function personalAiData(record: LocalRecord) {
  const player = { id: JSON.stringify([record.region, record.number, record.tag]),
    name: record.tag ? `${record.name}#${record.tag}` : record.name };
  const games = new Map<string, Game>();
  const rows: Appearance[] = [];
  for (const match of record.matches) {
    if (match.outcome === "remake" || games.has(match.id)) continue;
    const board = record.scoreboards[match.id] ?? [];
    const game = { id: match.id, region: record.region, date: matchDay(match), minutes: matchMinutes(match),
      mode: resolveMatchMode(match, board), rows: board };
    games.set(match.id, game);
    const focus = board.find((row) => row.focus);
    if (focus && isZeroRecord(focus)) continue;
    const subject = focus ?? { slot: 0, team: 0, name: player.name, champion: match.champion, focus: true,
      won: match.outcome === "win", kills: match.kills, deaths: match.deaths, assists: match.assists,
      damage: null, damageTaken: null, gold: null, minions: null };
    rows.push(appearance(game, player, subject, [player.name], Boolean(focus)));
  }
  return { players: [player], games: [...games.values()], rows };
}

export function groupAiData(players: readonly { id: string; riotId: string }[], games: readonly GroupGame[]) {
  const names = new Map(players.map(({ id, riotId }) => [id, riotId]));
  const rows = games.flatMap((game) => [...game.teams.values()].flatMap((team) => {
    const known = [...team].filter(([, row]) => !isZeroRecord(row));
    const lineup = known.map(([id]) => names.get(id) ?? id).sort();
    return known.map(([id, row]) => appearance(game, { id, name: names.get(id) ?? id }, row, lineup));
  }));
  return { players: players.map(({ id, riotId }) => ({ id, name: riotId })), games, rows };
}

export type AiData = ReturnType<typeof personalAiData> | ReturnType<typeof groupAiData>;

const gameKey = (region: string | null, id: string, owner: string) => JSON.stringify([region || owner, id]);

export function projectAiData(records: readonly LocalRecord[]): AiData {
  const players = groupPlayers(records);
  const groupGames = groupMatches(players);
  const data = groupAiData(players, groupGames);
  const games = new Map<string, Game>();
  const represented = new Map<string, Set<string>>();
  for (const game of groupGames) {
    for (const team of game.teams.values()) {
      for (const owner of team.keys()) {
        const key = gameKey(game.region, game.id, owner);
        games.set(key, game);
        const owners = represented.get(key) ?? new Set<string>();
        owners.add(owner);
        represented.set(key, owners);
      }
    }
  }
  const rows = [...data.rows];
  for (const player of players) {
    for (const record of player.records) {
      const personal = personalAiData(record);
      for (const game of personal.games) {
        const key = gameKey(game.region, game.id, player.id);
        if (!games.get(key)?.rows.length) games.set(key, game);
      }
      for (const row of personal.rows) {
        const key = gameKey(row.region, row.id, player.id);
        const owners = represented.get(key) ?? new Set<string>();
        if (owners.has(player.id)) continue;
        owners.add(player.id);
        represented.set(key, owners);
        rows.push({ ...row, player: player.riotId, lineup: [player.riotId] });
      }
    }
  }
  return { players: data.players, games: [...games.values()], rows };
}

const aggregateMetrics = ["kills", "deaths", "assists", "participationPct", "damage", "damagePerMinute",
  "damageSharePct", "deathSharePct", "takenSharePct", "healingSharePct", "teammateHealing",
  "shields", "crowdControlSeconds", "score"] as const;

function summarize(rows: Appearance[]) {
  const wins = rows.filter(({ won }) => won).length;
  const averages = Object.fromEntries(aggregateMetrics.map((field) => {
    const values = rows.map((row) => row[field]).filter((value): value is number => hasMetric(value) || field === "score" && typeof value === "number");
    return [field, values.length ? rounding(values.reduce((sum, value) => sum + value, 0) / values.length) : null];
  }));
  return { games: rows.length, wins, losses: rows.length - wins,
    winRate: rows.length ? rounding(100 * wins / rows.length) : null,
    boards: rows.filter(({ hasBoard }) => hasBoard).length, scoredGames: rows.filter(({ score }) => score !== null).length,
    ...averages } as { games: number; wins: number; losses: number; winRate: number | null; boards: number; scoredGames: number }
    & Record<typeof aggregateMetrics[number], number | null>;
}

const orderFields = ["games", "wins", "winRate", "score", ...aggregateMetrics.filter((key) => key !== "score"), "date", "minutes"] as const;
const labels = ["player", "champion", "player_champion", "lineup", "team_size", "mode", "month", "none"] as const;
const strings = { type: "array", items: { type: "string" } };
const choices = (values: readonly string[]) => ({ type: "string", enum: values });
export const analysisTool = { type: "function", function: {
  name: "query_matches",
  description: "只读查询项目战绩。summary 聚合平均指标，matches 返回玩家单局和装备 ID，scoreboard 用对局 ID 查看记分板。找擅长英雄可按 player_champion 取高分并设 minimumGames。lineup 是同队已识别玩家，hasBoard 为 false 时同队人数未知。比例用百分数。region 可筛选区服，mode 传空表示全部，minMinutes 为严格大于。",
  parameters: { type: "object", properties: {
    view: choices(["summary", "matches", "scoreboard"]), groupBy: choices(labels),
    players: strings, champions: strings, teammates: strings, championRole: choices(["Marksman", "Mage", "Fighter", "Tank", "Assassin", "Support"]),
    mode: { type: "string" }, start: { type: "string" }, end: { type: "string" },
    minMinutes: { type: "number" }, minTeamSize: { type: "integer" }, maxTeamSize: { type: "integer" },
    outcome: choices(["win", "loss"]), minimumGames: { type: "integer" },
    orderBy: choices(orderFields), ascending: { type: "boolean" }, limit: { type: "integer" },
    matchId: { type: "string" }, region: { type: "string" },
  }, additionalProperties: false },
} };

export function queryMatches(data: AiData, scope: Scope, input: Record<string, unknown>) {
  const mode = typeof input.mode === "string" ? input.mode : scope.mode;
  const start = typeof input.start === "string" ? input.start : scope.start;
  const end = typeof input.end === "string" ? input.end : scope.end;
  const number = (value: unknown, fallback: number) => typeof value === "number" && Number.isFinite(value) ? value : fallback;
  const minMinutes = Math.max(0, number(input.minMinutes, scope.minMinutes));
  const minTeamSize = Math.max(1, number(input.minTeamSize, 1));
  const maxTeamSize = Math.min(5, number(input.maxTeamSize, 5));
  const minimumGames = Math.max(1, number(input.minimumGames, 1));
  const limit = Math.trunc(Math.min(30, Math.max(1, number(input.limit, 10))));
  const list = (value: unknown) => Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
  const players = list(input.players).map((player) => player.toLowerCase());
  const teammates = list(input.teammates).map((player) => player.toLowerCase());
  const champions = list(input.champions).map(heroKey);
  const nameMatches = (name: string, query: string) => name.toLowerCase() === query || name.toLowerCase().split("#")[0] === query;
  const filters = { mode, start, end, minMinutes, minTeamSize, maxTeamSize, outcome: input.outcome, region: input.region,
    players: input.players, champions: input.champions, teammates: input.teammates, championRole: input.championRole,
    minimumGames, excludesRemakesAndZeroRows: true };
  const selected = data.rows.filter((row) => (!mode || row.mode === mode) && (!start || row.date >= start)
    && (!end || row.date <= end) && (!input.region || row.region === input.region) && row.minutes > minMinutes
    && (row.hasBoard ? row.lineup.length >= minTeamSize && row.lineup.length <= maxTeamSize
      : minTeamSize === 1 && maxTeamSize === 5)
    && (!players.length || players.some((name) => nameMatches(row.player, name)))
    && (!champions.length || champions.includes(heroKey(row.champion)))
    && (typeof input.championRole !== "string" || hasChampionRole(row.champion, input.championRole))
    && teammates.every((name) => row.lineup.some((member) => member !== row.player && nameMatches(member, name)))
    && (input.outcome !== "win" && input.outcome !== "loss" || row.won === (input.outcome === "win")));
  if (input.view === "scoreboard") {
    const games = data.games.filter((game) => game.id === input.matchId && (!input.region || game.region === input.region));
    return { filters: null, results: games.slice(0, 3).map(({ rows, ...game }) => ({
      ...game, rows: rows.map(({ focus: _focus, ...row }) => row),
    })), matched: games.length };
  }
  const orderBy = orderFields.find((key) => key === input.orderBy) ?? (input.view === "matches" ? "date" : "games");
  function order(left: Record<string, unknown>, right: Record<string, unknown>) {
    const a = left[orderBy], b = right[orderBy];
    if (a == null || b == null) return a == null ? (b == null ? 0 : 1) : -1;
    const comparison = typeof a === "number" && typeof b === "number" ? a - b : String(a).localeCompare(String(b));
    return input.ascending === true ? comparison : -comparison;
  }
  if (input.view === "matches") {
    return { filters, matched: selected.length, results: selected.sort(order).slice(0, limit) };
  }
  const grouped = new Map<string, { label: unknown; rows: Appearance[] }>();
  const seenTeams = new Set<string>();
  const groupBy = input.groupBy ?? "player";
  for (const row of selected) {
    if (groupBy === "lineup" || groupBy === "team_size") {
      if (!row.hasBoard) continue;
      const team = JSON.stringify([row.region, row.id, row.lineup]);
      if (seenTeams.has(team)) continue;
      seenTeams.add(team);
    }
    const key = groupBy === "champion" ? heroKey(row.champion)
      : groupBy === "player_champion" ? JSON.stringify([row.player, heroKey(row.champion)])
      : groupBy === "lineup" ? JSON.stringify([row.lineup, row.region])
      : groupBy === "team_size" ? String(row.lineup.length)
      : groupBy === "mode" ? row.mode : groupBy === "month" ? row.date.slice(0, 7)
      : groupBy === "none" ? "全部" : row.player;
    const label = groupBy === "champion" ? row.champion : groupBy === "player_champion" ? [row.player, row.champion]
      : groupBy === "lineup" ? row.lineup : key;
    const group = grouped.get(key) ?? { label, rows: [] };
    group.rows.push(row);
    grouped.set(key, group);
  }
  const results = [...grouped.values()].filter(({ rows }) => rows.length >= minimumGames).map(({ label, rows }) =>
    input.groupBy === "lineup" || input.groupBy === "team_size"
      ? { label, games: rows.length, wins: rows.filter((r) => r.won).length,
        winRate: rounding(rows.filter((r) => r.won).length / rows.length * 100) }
      : { label, ...summarize(rows) }).sort(order);
  return { filters, matched: selected.length, groups: results.length, results: results.slice(0, limit) };
}
