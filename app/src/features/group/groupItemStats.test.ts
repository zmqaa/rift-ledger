import { expect, test } from "vitest";
import type { ScoreboardRow } from "../../ipc/types";
import type { GroupMatch } from "./groupAnalysisData";
import { groupItemSample, summarizeGroupItem } from "./groupItemStats";

test("counts same-name equipment once per appearance and excludes short and incomplete games", () => {
  function match(minutes: number, items: (number | null)[], won: boolean, name = "first"): GroupMatch {
    const row: ScoreboardRow = {
      champion: "影流之主", name, slot: 1, team: 100, won, items,
      focus: true, kills: 0, deaths: 0, assists: 0, damage: null, damageTaken: null, gold: null, minions: null,
    };
    return { minutes, rows: [row], teams: new Map([[100, new Map([[name, row]])]]), date: "", mode: "" };
  }
  const sample = groupItemSample([
    match(481 / 60, [6697, 126697, 0, 0, 0, 0], true),
    match(9, [226697, 0, 0, 0, 0, 0], false, "second"),
    match(9, [0, 0, 0, 0, 0, 0, 6697], true),
    match(9, [6697, 0, 0, 0, 0, null], true),
    match(8, [6697, 0, 0, 0, 0, 0], true),
  ]);
  expect(sample.incomplete).toBe(1);
  expect(sample.items.get("狂妄")?.games).toBe(2);
  const result = summarizeGroupItem(sample.appearances, "狂妄");
  expect(result.ranked).toEqual([["影流之主", { played: 3, equipped: 2, wins: 1 }]]);
  expect(result.byChampion.get("影流之主")?.get("first")).toEqual({ played: 2, equipped: 1, wins: 1 });
  expect(result.byChampion.get("影流之主")?.get("second")).toEqual({ played: 1, equipped: 1, wins: 0 });
});
