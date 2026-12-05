import { expect, it } from "vitest";
import type { Match, ScoreboardRow } from "../ipc/types";
import { calculateOverview, metricValue } from "./overviewStatistics";

const match: Match = { id: "1", champion: "Ahri", mode: "排位", outcome: "win",
  kills: 2, deaths: 1, assists: 3, minutes: 10, playedOn: "2026-11-24" };
const player: ScoreboardRow = { slot: 1, team: 100, name: "Player", champion: "Ahri", focus: true, won: true,
  kills: 2, deaths: 1, assists: 3, damage: 1000, damageTaken: 0, gold: 200, minions: null,
  healing: 0, teammateHealing: 0, totalDamageShieldedOnTeammates: 0 };
const ally: ScoreboardRow = { ...player, slot: 2, focus: false, damage: 1000, gold: 400, damageTaken: 300 };

it("uses independent samples and exact durations while excluding remakes and duplicate matches", () => {
  const second = { ...match, id: "2", gameDuration: 1800, playedOn: "2026-11-27" };
  const zeroDuration = { ...match, id: "3", gameDuration: 0 };
  const data = calculateOverview([match, match, second, zeroDuration, { ...match, id: "4", outcome: "remake" }], {
    "1": [player, ally],
    "2": [{ ...player, damage: 2000, healing: undefined }, { ...ally, gold: null }],
    "3": [{ ...player, gold: 0 }],
  });
  const { total } = data;

  expect(total.games).toBe(3);
  expect(total.metrics.healing?.games).toBe(2);
  expect(metricValue(total.metrics.healing)).toBe(0);
  expect(metricValue(total.metrics.damageTaken)).toBe(0);
  expect(metricValue(total.metrics.damagePerMinute)).toBe(75);
  expect(total.metrics.damagePerMinute?.games).toBe(2);
  expect(metricValue(total.metrics.conversion)).toBeCloseTo(1.5);
  expect(total.metrics.conversion?.games).toBe(1);
  expect(metricValue(total.metrics.damageDealtToTurrets)).toBeNull();
  expect(metricValue(total.metrics.goldShare)).toBeCloseTo(1 / 3);
  expect(total.metrics.goldShare?.games).toBe(1);
  expect(total.metrics.damageShare?.games).toBe(2);
});

it("tracks missing scoreboards separately from chart samples and detail availability", () => {
  const old = { ...match, id: "old", outcome: "loss" as const, playedOn: "2026-09-01" };
  const matches = [match, old];
  const scoreboards = { "1": [player, ally] };
  const data = calculateOverview(matches, scoreboards, new Set(["1"]));

  expect(data.canFillDetails).toBe(false);
  expect(data.total.games).toBe(2);
  expect(data.total.metrics.damageShare?.games).toBe(1);
  expect(calculateOverview(matches, scoreboards, new Set(["old"])).canFillDetails).toBe(true);
});

it("tracks healing and shielding independently and can fill an older recent scoreboard missing teammate shields", () => {
  const second = { ...match, id: "2" };
  const data = calculateOverview([match, second], {
    "1": [{ ...player, healing: 1200, teammateHealing: 450, totalDamageShieldedOnTeammates: undefined },
      { ...ally, healing: 400, teammateHealing: 450, totalDamageShieldedOnTeammates: 300 }],
    "2": [player, { ...ally, healing: 0, teammateHealing: 0, totalDamageShieldedOnTeammates: 200 }],
  }, new Set(["1", "2"]));

  expect(metricValue(data.total.metrics.healing)).toBe(600);
  expect(metricValue(data.total.metrics.teammateHealing)).toBe(225);
  expect(metricValue(data.total.metrics.totalDamageShieldedOnTeammates)).toBe(0);
  expect(data.total.metrics.totalDamageShieldedOnTeammates?.games).toBe(1);
  expect(metricValue(data.total.metrics.healingShare)).toBe(0.75);
  expect(metricValue(data.total.metrics.teammateHealingShare)).toBe(0.5);
  expect(metricValue(data.total.metrics.totalDamageShieldedOnTeammatesShare)).toBe(0);
  expect(data.total.metrics.healingShare?.games).toBe(1);
  expect(data.total.metrics.totalDamageShieldedOnTeammatesShare?.games).toBe(1);
  expect(data.canFillDetails).toBe(true);
});

it("scopes the team contribution and metric samples to the selected champion", () => {
  const second = { ...match, id: "2", champion: "Lux", playedOn: "2026-09-01" };
  const data = calculateOverview([match, second], { "1": [player, ally], "2": [{ ...player, damage: 4000 }, ally] },
    undefined, "Ahri");

  expect(data.total.games).toBe(1);
  expect(metricValue(data.total.metrics.damage)).toBe(1000);
  expect(metricValue(data.total.metrics.damageShare)).toBe(0.5);
  expect(data.recentMatches.map(({ id }) => id)).toEqual(["1"]);
});

it("takes the ten latest completed games, using timestamps when a day has them and archive order otherwise", () => {
  const legacy = Array.from({ length: 12 }, (_, index) => ({ ...match, id: `legacy-${index}`, playedOn: "2026-11-25" }));
  const newer = { ...match, id: "newer", playedOn: "2026-11-26", gameStartTimestamp: 200 };
  const earlier = { ...newer, id: "earlier", gameStartTimestamp: 100 };
  const remake = { ...newer, id: "remake", outcome: "remake" as const, playedOn: "2026-11-27" };
  const data = calculateOverview([match, ...legacy, earlier, newer, newer, remake], {});

  expect(data.recentMatches.map(({ id }) => id)).toEqual([
    "legacy-7", "legacy-6", "legacy-5", "legacy-4", "legacy-3", "legacy-2", "legacy-1", "legacy-0", "earlier", "newer",
  ]);
});

it("uses the five-player reference only when the contributing teams all have five unique players", () => {
  const five = [player, ...Array.from({ length: 4 }, (_, index) => ({ ...ally, slot: index + 2 }))];
  const second = { ...match, id: "2" };

  expect(calculateOverview([match, second], { "1": five }).fivePlayerShares).toBe(true);
  expect(calculateOverview([match, second], { "1": five, "2": [player, ally] }).fivePlayerShares).toBe(false);
  expect(calculateOverview([match], { "1": [player, ally, ally, ally, ally] }).fivePlayerShares).toBe(false);
});
