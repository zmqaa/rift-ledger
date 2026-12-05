import type { Match, ScoreboardRow } from "../../ipc/types";
import { completedMatches } from "../../domain/matches";
import { knownEquipmentSlots } from "../../domain/scoreboards";

export function calculateItemUsage(matches: Match[], scoreboard: (matchId: string) => ScoreboardRow[]) {
  const stats = new Map<number, { count: number; games: number; wins: number }>();
  let games = 0;
  let matchesWithData = 0;
  let partialMatches = 0;

  for (const match of completedMatches(matches)) {
    games++;
    const knownSlots = knownEquipmentSlots(scoreboard(match.id).find((row) => row.focus === true)?.items);
    if (!knownSlots.length) continue;
    matchesWithData++;
    if (knownSlots.length < 6) partialMatches++;
    const equipped = new Set<number>();
    for (const id of knownSlots) {
      if (id === 0) continue;
      const item = stats.get(id) ?? { count: 0, games: 0, wins: 0 };
      item.count++;
      if (!equipped.has(id)) {
        equipped.add(id);
        item.games++;
        if (match.outcome === "win") item.wins++;
      }
      stats.set(id, item);
    }
  }

  const items = Array.from(stats, ([id, { count, games, wins }]) => ({ id, count, winRate: wins / games }))
    .sort((a, b) => b.count - a.count || a.id - b.id);
  return { items, games, matchesWithData, partialMatches };
}
