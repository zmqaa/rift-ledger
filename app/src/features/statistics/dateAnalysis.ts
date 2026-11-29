import type { LocalRecord, Match, PlayerStatistics, Teammate } from "../../ipc/types";

export function matchesInRange(matches: Match[], start: string, end: string) {
  return matches.filter(({ playedOn }) => {
    const date = playedOn.slice(0, 10);
    return (!start || date >= start) && (!end || date <= end);
  });
}

export function calculateStatistics(matches: Match[]): PlayerStatistics {
  const seen = new Set<string>();
  const champions = new Map<string, { name: string; games: number; wins: number }>();
  let games = 0, wins = 0, kills = 0, deaths = 0, assists = 0;
  for (const match of matches) {
    if (match.outcome === "remake" || seen.has(match.id)) continue;
    seen.add(match.id);
    const won = Number(match.outcome === "win");
    games++;
    wins += won;
    kills += match.kills;
    deaths += match.deaths;
    assists += match.assists;
    const champion = champions.get(match.champion) ?? { name: match.champion, games: 0, wins: 0 };
    champion.games++;
    champion.wins += won;
    champions.set(champion.name, champion);
  }
  const divisor = Math.max(games, 1);
  return {
    games, wins, winRate: games ? wins / games : null,
    kda: deaths ? (kills + assists) / deaths : null, zeroDeaths: games > 0 && deaths === 0,
    averageKills: kills / divisor, averageDeaths: deaths / divisor, averageAssists: assists / divisor,
    champions: [...champions.values()].sort((a, b) => b.games - a.games || a.name.localeCompare(b.name, "zh-CN")),
  };
}

export function playersInRange(matches: Match[], scoreboards: LocalRecord["scoreboards"]) {
  const allies = new Map<string, Teammate>();
  const rivals = new Map<string, Teammate>();
  const teammateMatches = new Map<string, Match[]>();
  const opponentMatches = new Map<string, Match[]>();
  const seen = new Set<string>();
  let teammateSample = 0, opponentSample = 0, missing = 0;
  for (const match of matches) {
    if (match.outcome === "remake" || seen.has(match.id)) continue;
    seen.add(match.id);
    const rows = scoreboards[match.id] ?? [];
    const focus = rows.find((row) => row.focus);
    if (!focus?.team || !rows.some((row) => !row.focus && row.team)) {
      missing++;
      continue;
    }
    const allyNames = new Set<string>();
    const rivalNames = new Set<string>();
    let unnamed = false;
    for (const row of rows) {
      if (row.focus) continue;
      const name = row.name?.trim();
      if (!row.team || !name) {
        unnamed = true;
        continue;
      }
      const sameTeam = row.team === focus.team;
      const team = sameTeam ? allies : rivals;
      const matchesByPlayer = sameTeam ? teammateMatches : opponentMatches;
      const names = sameTeam ? allyNames : rivalNames;
      if (names.has(name)) continue;
      names.add(name);
      const playerMatches = matchesByPlayer.get(name) ?? [];
      playerMatches.push(match);
      matchesByPlayer.set(name, playerMatches);
      const player = team.get(name) ?? { name, games: 0, wins: 0 };
      player.games++;
      player.wins += Number(match.outcome === "win");
      team.set(name, player);
    }
    if (unnamed) missing++;
    teammateSample += Number(allyNames.size > 0);
    opponentSample += Number(rivalNames.size > 0);
  }
  const sort = (players: Map<string, Teammate>) =>
    [...players.values()].sort((a, b) => b.games - a.games || a.name.localeCompare(b.name, "zh-CN"));
  return { teammates: sort(allies), opponents: sort(rivals), teammateMatches, opponentMatches,
    teammateSample, opponentSample, missing };
}
