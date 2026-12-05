import { expect, it } from "vitest";
import type { Match, ScoreboardRow } from "../ipc/types";
import { calculateStatistics, playersInRange } from "./matchStatistics";

it("counts the completed copy if an earlier copy of the same game was marked as a remake", () => {
  const game: Match = { id: "1", champion: "Ahri", mode: "排位", outcome: "win",
    kills: 2, deaths: 1, assists: 3, minutes: 20, playedOn: "2026-11-24" };
  expect(calculateStatistics([{ ...game, outcome: "remake" }, game, game])).toMatchObject({ games: 1, wins: 1, kda: 5 });
});

it("counts known players while reporting matches whose rosters still need loading", () => {
  const match: Match = {
    id: "1", champion: "Ahri", mode: "排位", outcome: "win",
    kills: 2, deaths: 1, assists: 3, minutes: 20, playedOn: "2026-11-24",
  };
  const focus: ScoreboardRow = {
    slot: 1, team: 100, name: "Focus", champion: "Ahri", focus: true, won: true,
    kills: 2, deaths: 1, assists: 3, damage: null, damageTaken: null, gold: null, minions: null,
  };
  const ally = { ...focus, slot: 2, name: "Ally", focus: false };
  const rival = { ...ally, slot: 3, team: 200, name: "Rival", won: false };
  const unnamed = { ...ally, slot: 4, name: null };
  const matches = [match, { ...match, id: "2" }];
  const completeRoster = [focus, ally, rival];
  const partial = playersInRange(matches, { "1": completeRoster, "2": [...completeRoster, unnamed] });
  expect(partial).toMatchObject({
    missing: 1, teammateSample: 2, opponentSample: 2,
    teammates: [{ name: "Ally", games: 2, wins: 2 }],
    opponents: [{ name: "Rival", games: 2, wins: 2 }],
  });
  const filled = playersInRange(matches, {
    "1": completeRoster, "2": [...completeRoster, { ...unnamed, name: "Other ally" }],
  });
  expect(filled.missing).toBe(0);
  expect(filled.teammates).toContainEqual({ name: "Other ally", games: 1, wins: 1 });
});
