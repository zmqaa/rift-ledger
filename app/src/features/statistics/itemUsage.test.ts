import { expect, it } from "vitest";
import type { Match, ScoreboardRow } from "../../ipc/types";
import { calculateItemUsage } from "./itemUsage";

const match: Match = {
  id: "1", champion: "Ahri", mode: "排位", outcome: "win",
  kills: 2, deaths: 1, assists: 3, minutes: 20, playedOn: "2026-11-24",
};
const focus: ScoreboardRow = {
  slot: 1, team: 100, name: null, champion: "Ahri", focus: true, won: true,
  kills: 2, deaths: 1, assists: 3, damage: null, damageTaken: null, gold: null, minions: null,
};

it("ranks equipment slots from the queried player and skips duplicate matches, remakes and trinkets", () => {
  const matches: Match[] = [match, match, { ...match, id: "2", outcome: "loss" }, { ...match, id: "3", outcome: "remake" }];
  const other = { ...focus, focus: false, slot: 2, items: [3072] };
  const scoreboards: Record<string, ScoreboardRow[]> = {
    "1": [other, { ...focus, items: [3097, 3001, 3097, 0, 0, 0, 3364] }],
    "2": [{ ...focus, won: false, items: [3001, 3097, 3097, 3097, 123456, 0, 3364] }],
    "3": [{ ...focus, items: [3072] }],
  };
  expect(calculateItemUsage(matches, (id) => scoreboards[id] ?? [])).toEqual({
    items: [{ id: 3097, count: 5, winRate: 0.5 }, { id: 3001, count: 2, winRate: 0.5 }, { id: 123456, count: 1, winRate: 0 }],
    games: 2, matchesWithData: 2, partialMatches: 0,
  });
});

it("counts known slots in partial records and distinguishes empty loadouts from missing data", () => {
  const matches = [match, ...["2", "3", "4"].map((id) => ({ ...match, id }))];
  const scoreboards: Record<string, ScoreboardRow[]> = {
    "1": [{ ...focus, items: [0, 0, 0, 0, 0, 0] }],
    "2": [{ ...focus, items: [3001, null, -1, 1.5] }],
    "3": [focus],
    "4": [{ ...focus, focus: false, items: [3001] }],
  };
  expect(calculateItemUsage(matches, (id) => scoreboards[id] ?? [])).toEqual({
    items: [{ id: 3001, count: 1, winRate: 1 }], games: 4, matchesWithData: 2, partialMatches: 1,
  });
});
