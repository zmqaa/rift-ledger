import { describe, expect, it } from "vitest";
import { hextechMode } from "../../domain/matches";
import type { LocalRecord, Match, ScoreboardRow } from "../../ipc/types";
import { groupAiData, personalAiData, projectAiData, queryMatches } from "./analysis";

const scope = { mode: hextechMode, start: "", end: "", minMinutes: 8 };
const row = (slot: number): ScoreboardRow => ({
  slot, name: "Player" + slot, team: slot < 6 ? 1 : 2, champion: "兰博", focus: slot === 1,
  won: slot < 6, kills: 2, deaths: 3, assists: 4, damage: 1000, damageTaken: 900,
  gold: null, minions: null, healing: 50,
});
const rows = Array.from({ length: 10 }, (_, index) => row(index + 1));
const match = (id: string, gameDuration: number): Match => ({
  id, gameDuration, minutes: 8, mode: hextechMode, champion: "兰博", outcome: "win",
  playedOn: "2026-12-06", kills: 2, deaths: 3, assists: 4,
});

describe("read-only AI statistics", () => {
  const record: LocalRecord = {
      limit: 10, partial: false, own: true, source: "lcu", name: "Player", tag: "1", number: "1", region: "HN1",
      statistics: { games: 0, wins: 0, winRate: null, kda: null, zeroDeaths: false, averageKills: 0,
        averageDeaths: 0, averageAssists: 0, champions: [] },
      omitted: 0, teammates: [], teammateSample: 0, opponents: [], opponentSample: 0, detailFailures: 0,
      matches: [match("short", 480), match("long", 481), match("long", 481), match("no-board", 540)],
      scoreboards: { long: rows },
  };
  it("uses exact duration, merges hero aliases, and leaves incomplete metrics missing", () => {
    const stats = queryMatches(personalAiData(record), scope, { champions: ["Rumble"] });
    expect(stats.matched).toBe(2);
    expect(stats.results[0]).toMatchObject({ games: 2, wins: 2, boards: 1, scoredGames: 1, damage: 1000 });
  });

  it("combines saved accounts and keeps summary-only matches without counting them as solo games", () => {
    const second = { ...record, number: "2", tag: "2", matches: [match("long", 481)],
      scoreboards: { long: rows.map((entry) => ({ ...entry, focus: entry.slot === 2 })) } };
    const otherRegion = { ...record, region: "HN2" };
    const data = projectAiData([record, second, record, otherRegion]);
    expect(queryMatches(data, scope, { view: "scoreboard", matchId: "long" }).matched).toBe(2);
    expect(queryMatches(data, scope, { region: "HN1", players: ["Player#1"] }).matched).toBe(2);
    expect(queryMatches(data, scope, { players: ["Player#1"], teammates: ["Player#2"] }).matched).toBe(1);
    expect(queryMatches(data, scope, { region: "HN1", maxTeamSize: 1 }).matched).toBe(0);
    expect(queryMatches(data, scope, { region: "HN1", groupBy: "lineup" }).results).toEqual([
      { label: ["Player#1", "Player#2"], games: 1, wins: 1, winRate: 100 },
    ]);
  });

  it("counts a lineup once while retaining both players in individual analysis", () => {
    const data = groupAiData([{ id: "a", riotId: "A" }, { id: "b", riotId: "B" }], [{
      id: "one", region: "HN1", mode: hextechMode, date: "2026-12-06", minutes: 9, rows,
      teams: new Map([[1, new Map([["a", row(1)], ["b", row(2)]])]]),
    }]);
    expect(queryMatches(data, scope, { groupBy: "lineup" }).results).toEqual([
      { label: ["A", "B"], games: 1, wins: 1, winRate: 100 },
    ]);
    expect(queryMatches(data, scope, { players: ["A"], teammates: ["B"] }).matched).toBe(1);
    expect(queryMatches(data, scope, { minTeamSize: 3 }).matched).toBe(0);
  });
});
