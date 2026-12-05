import { describe, expect, it } from "vitest";
import { mergePreviewRecord, snapshotKey, snapshotUpdateCoverage } from "./offlineRecord";
import { calculateStatistics } from "../../domain/matchStatistics";
import type { LocalRecord, Match } from "../../ipc/types";

const matches = (...ids: string[]) => ids.map((id) => ({ id }));

describe("snapshot update coverage", () => {
  it("counts unique additions and detects overlap at the edge of the latest window", () => {
    expect(snapshotUpdateCoverage(matches("3", "2", "1"), matches("5", "4", "3", "3"))).toEqual({
      added: 2, mayHaveGap: false,
    });
  });

  it("flags an update with no match IDs in common", () => {
    expect(snapshotUpdateCoverage(matches("2", "1"), matches("5", "4"))).toEqual({
      added: 2, mayHaveGap: true,
    });
  });

  it("does not treat a player's first recorded batch as a gap", () => {
    expect(snapshotUpdateCoverage([], matches("1"))).toEqual({
      added: 1, mayHaveGap: false,
    });
  });
});

it("accumulates browser imports for the same player across query windows", () => {
  const game: Match = { id: "2", mode: "其他模式", playedOn: "2026-12-05", champion: "阿狸", outcome: "win",
    kills: 1, deaths: 2, assists: 3, minutes: 14 };
  const record = (matches: Match[], limit: number): LocalRecord => ({
    matches, limit, name: "样例", tag: "CN1", region: "HN1", number: "123", own: false, source: "sgp", partial: false,
    omitted: 0, scoreboards: {}, teammates: [], opponents: [], teammateSample: 0, opponentSample: 0, detailFailures: 0,
    statistics: calculateStatistics(matches),
  });
  const previous = record([{ ...game, queueId: 3270, gameDuration: 845 }, { ...game, id: "1" }], 100);
  const current = record([game, { ...game, id: "3" }], 20);
  expect(snapshotKey(previous)).toBe(snapshotKey(current));
  const merged = mergePreviewRecord(current, previous);
  expect(merged.matches.map(({ id }) => id)).toEqual(["2", "3", "1"]);
  expect(merged.matches[0]).toMatchObject({ mode: "海克斯大乱斗", queueId: 3270, gameDuration: 845 });
  expect(merged.statistics.games).toBe(3);
});
