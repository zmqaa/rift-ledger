import { knownEquipmentSlots } from "../../domain/scoreboards";
import { itemName } from "../history/ItemIcon";
import type { GroupMatch } from "./groupAnalysisData";

export function groupItemSample(matches: readonly GroupMatch[]) {
  const items = new Map<string, { icon: number; games: number }>();
  const appearances = [];
  let incomplete = 0;
  for (const match of matches) {
    if (match.minutes <= 8) continue;
    for (const team of match.teams.values()) {
      for (const [player, row] of team) {
        const slots = knownEquipmentSlots(row.items);
        if (slots.length !== 6) {
          incomplete++;
          continue;
        }
        const equipped = new Set<string>();
        for (const id of slots) {
          if (!id) continue;
          const name = itemName(id) ?? String(id);
          if (equipped.has(name)) continue;
          equipped.add(name);
          const item = items.get(name) ?? { icon: id, games: 0 };
          item.games++;
          items.set(name, item);
        }
        appearances.push({ player, champion: row.champion, won: row.won, equipped });
      }
    }
  }
  return { appearances, items, incomplete };
}

type ItemResult = { played: number; equipped: number; wins: number };

function recordResult<Key>(results: Map<Key, ItemResult>, key: Key, equipped: boolean, won: boolean) {
  const result = results.get(key) ?? { played: 0, equipped: 0, wins: 0 };
  result.played++;
  result.equipped += Number(equipped);
  result.wins += Number(equipped && won);
  results.set(key, result);
}

export function summarizeGroupItem(appearances: ReturnType<typeof groupItemSample>["appearances"], item: string) {
  const players = new Map<string, ItemResult>();
  const champions = new Map<string, ItemResult>();
  const byChampion = new Map<string, Map<string, ItemResult>>();
  let wins = 0;
  for (const { player, champion, won, equipped } of appearances) {
    const used = equipped.has(item);
    recordResult(players, player, used, won);
    recordResult(champions, champion, used, won);
    const group = byChampion.get(champion) ?? new Map<string, ItemResult>();
    recordResult(group, player, used, won);
    byChampion.set(champion, group);
    wins += Number(used && won);
  }
  const ranked = [...champions].filter(([, result]) => result.equipped > 0)
    .sort(([a, left], [b, right]) => right.equipped - left.equipped || a.localeCompare(b, "zh-CN"));
  return { players, ranked, byChampion, wins };
}
