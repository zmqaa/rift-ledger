import { expect, it } from "vitest";
import type { ScoreboardRow } from "../ipc/types";
import { knownEquipmentSlots, mergeScoreboards, teamMetricTotal, teamShare } from "./scoreboards";

const player: ScoreboardRow = { slot: 1, team: 100, name: "样例#CN1", champion: "阿狸", focus: true,
  won: true, kills: 5, deaths: 1, assists: 3, damage: 80, damageTaken: 20, gold: 50, minions: 10 };

it("keeps enhanced metrics, zeroes and slot order when filling a longer roster", () => {
  const current = [{ ...player, timeCCingOthers: 0, items: [null, 0] }, { ...player, slot: 2 }];
  const old = [{ ...player, timeCCingOthers: 8, snowballsHit: 0, items: [3001, 3002] }];
  const merged = mergeScoreboards(current, old);
  expect(merged[0]).toMatchObject({ timeCCingOthers: 0, snowballsHit: 0, items: [3001, 0] });
  expect(merged[1]).not.toHaveProperty("snowballsHit");
  expect(knownEquipmentSlots([3001, 0, null, 1.5, -2, null, 3364])).toEqual([3001, 0]);
});

it("excludes a lone or unknown teammate from a team share denominator", () => {
  expect(teamMetricTotal([player], "damage")).toBeNull();
  expect(teamMetricTotal([player, { ...player, team: 0, damage: 20 }], "damage")).toBeNull();
  expect(teamMetricTotal([player, { ...player, damage: null }], "damage")).toBeNull();
  expect(teamShare(player, [player, { ...player, damage: 20 }], "damage")).toBe(0.8);
});
