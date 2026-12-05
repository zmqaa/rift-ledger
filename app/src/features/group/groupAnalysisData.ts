import type { LocalRecord, Match, ScoreboardRow } from "../../ipc/types";
import { matchDay, matchMinutes, mergeMatchMetadata, resolveMatchMode } from "../../domain/matches";
import { hasMetric, knownEquipmentSlots, mergeScoreboards, teamMetricTotal } from "../../domain/scoreboards";

export function groupPlayers(records: readonly LocalRecord[]) {
  const players = new Map<string, { id: string; name: string; riotId: string; records: LocalRecord[] }>();
  for (const record of records) {
    const riotId = record.tag ? `${record.name}#${record.tag}` : record.name;
    const id = JSON.stringify(record.region && record.number
      ? [record.region, record.number] : [record.region, record.number, riotId.toLowerCase()]);
    const saved = players.get(id);
    if (saved) saved.records.push(record);
    else players.set(id, { id, name: record.name || record.number, riotId, records: [record] });
  }
  return [...players.values()];
}

export type GroupPlayer = ReturnType<typeof groupPlayers>[number];

interface GroupBoard {
  match: Match;
  rows: ScoreboardRow[];
  region: string | null;
  owners: Map<number, string>;
}

export function groupMatches(players: readonly GroupPlayer[]) {
  const games = new Map<string, GroupBoard>();
  const aliases = new Map<string, string | null>();
  const alias = (region: string | null, name: string) => JSON.stringify([region, name.trim().toLowerCase()]);
  for (const player of players) {
    for (const record of player.records) {
      const key = alias(record.region, record.tag ? `${record.name}#${record.tag}` : record.name);
      if (!aliases.has(key)) aliases.set(key, player.id);
      else if (aliases.get(key) !== player.id) aliases.set(key, null);
    }
    for (const record of player.records) {
      for (const match of record.matches) {
        const rows = record.scoreboards[match.id] ?? [];
        if (match.outcome === "remake" || !rows.length) continue;
        const key = JSON.stringify([record.region || player.id, match.id]);
        const game = games.get(key) ?? { match, rows, region: record.region, owners: new Map() };
        const owner = rows.find(({ focus }) => focus);
        if (owner) game.owners.set(owner.slot, player.id);
        if (game.match !== match) game.match = mergeMatchMetadata(game.match, match);
        game.rows = mergeScoreboards(game.rows, rows);
        games.set(key, game);
      }
    }
  }
  return [...games.values()].map(({ match, rows, owners, region }) => {
    const teams = new Map<number, Map<string, ScoreboardRow>>();
    for (const row of rows) {
      if (row.team <= 0) continue;
      const id = owners.get(row.slot) ?? (row.name && aliases.get(alias(region, row.name)));
      if (!id) continue;
      const team = teams.get(row.team) ?? new Map();
      team.set(id, row);
      teams.set(row.team, team);
    }
    return { date: matchDay(match), minutes: matchMinutes(match), mode: resolveMatchMode(match, rows), rows, teams };
  }).filter(({ teams }) => teams.size > 0);
}

export type GroupMatch = ReturnType<typeof groupMatches>[number];
export const pairKey = (a: string, b: string) => JSON.stringify([a, b].sort());
export const tally = (wins = 0, games = 0) => ({ wins, games });
type Tally = ReturnType<typeof tally>;

export function rate({ wins, games }: Tally) {
  return games ? `${wins}/${games}（${(100 * wins / games).toFixed(1)}%）` : "—";
}

export function groupAppearances(matches: readonly GroupMatch[]) {
  return matches.flatMap(({ teams, rows, minutes }) => [...teams].flatMap(([teamId, team]) => {
    const allies = rows.filter((row) => row.team === teamId);
    const teamDamage = teamMetricTotal(allies, "damage") ?? 0;
    return [...team].map(([id, row]) => ({ id, row, minutes, teamDamage }));
  }));
}

type Appearance = ReturnType<typeof groupAppearances>[number];

export function summarizeAppearances(matches: readonly Appearance[]) {
  const average = (field: "kills" | "deaths" | "assists") =>
    matches.reduce((sum, { row }) => sum + row[field], 0) / (matches.length || 1);
  const perMinute = (field: "damage" | "damageTaken" | "gold") => {
    const known = matches.filter(({ row, minutes }) => hasMetric(row[field]) && minutes > 0);
    const duration = known.reduce((sum, { minutes }) => sum + minutes, 0);
    return duration ? known.reduce((sum, { row }) => sum + (row[field] ?? 0), 0) / duration : null;
  };
  const share = matches.filter(({ row, teamDamage }) => hasMetric(row.damage) && teamDamage > 0);
  const totalTeamDamage = share.reduce((sum, game) => sum + game.teamDamage, 0);
  const deaths = average("deaths");
  return {
    result: tally(matches.filter(({ row }) => row.won).length, matches.length),
    kills: average("kills"), deaths, assists: average("assists"),
    kda: deaths ? (average("kills") + average("assists")) / deaths : null,
    damage: perMinute("damage"), taken: perMinute("damageTaken"), gold: perMinute("gold"),
    share: totalTeamDamage ? 100 * share.reduce((sum, { row }) => sum + (row.damage ?? 0), 0) / totalTeamDamage : null,
  };
}

export function groupHeroItems(matches: readonly Appearance[]) {
  const counts = new Map<number, number>();
  const combinations = new Map<string, number>();
  let games = 0;
  for (const { row } of matches) {
    const slots = knownEquipmentSlots(row.items);
    if (!slots.length) continue;
    games++;
    const items = [...new Set(slots.filter((item) => item > 0))].sort((a, b) => a - b);
    for (const [index, item] of items.entries()) {
      counts.set(item, (counts.get(item) ?? 0) + 1);
      for (const other of items.slice(index + 1)) {
        const key = `${item}+${other}`;
        combinations.set(key, (combinations.get(key) ?? 0) + 1);
      }
    }
  }
  return { games, counts, combinations };
}

function count(result: Tally, won: boolean) {
  result.games++;
  result.wins += Number(won);
}

function playerStats() {
  return { solo: tally(), together: tally(), kills: 0, deaths: 0, assists: 0,
    damage: 0, damageMinutes: 0, shareDamage: 0, teamDamage: 0 };
}

function pairStats() {
  return { all: tally(), only: tally(), withOthers: tally(),
    lineups: new Map<string, { ids: string[]; result: Tally }>() };
}

export function summarizeGroup(matches: readonly GroupMatch[]) {
  const players = new Map<string, ReturnType<typeof playerStats>>();
  const pairs = new Map<string, ReturnType<typeof pairStats>>();
  const sizes = new Map<number, Tally>();
  for (const { teams, rows, minutes } of matches) {
    for (const [teamId, team] of teams) {
      const ids = [...team.keys()].sort();
      const first = team.values().next().value;
      if (!first) continue;
      const won = first.won;
      const size = sizes.get(ids.length) ?? tally();
      count(size, won);
      sizes.set(ids.length, size);
      const fullTeam = rows.filter(({ team }) => team === teamId);
      const teamDamage = teamMetricTotal(fullTeam, "damage");
      for (const [id, row] of team) {
        const totals = players.get(id) ?? playerStats();
        count(ids.length === 1 ? totals.solo : totals.together, row.won);
        totals.kills += row.kills;
        totals.deaths += row.deaths;
        totals.assists += row.assists;
        if (hasMetric(row.damage) && minutes > 0) {
          totals.damage += row.damage;
          totals.damageMinutes += minutes;
        }
        if (hasMetric(row.damage) && teamDamage && teamDamage > 0) {
          totals.shareDamage += row.damage;
          totals.teamDamage += teamDamage;
        }
        players.set(id, totals);
      }
      for (const [index, first] of ids.entries()) {
        for (const second of ids.slice(index + 1)) {
          const key = pairKey(first, second);
          const pair = pairs.get(key) ?? pairStats();
          count(pair.all, won);
          count(ids.length === 2 ? pair.only : pair.withOthers, won);
          const lineupKey = JSON.stringify(ids);
          const lineup = pair.lineups.get(lineupKey) ?? { ids, result: tally() };
          count(lineup.result, won);
          pair.lineups.set(lineupKey, lineup);
          pairs.set(key, pair);
        }
      }
    }
  }
  return { players, pairs, sizes };
}
