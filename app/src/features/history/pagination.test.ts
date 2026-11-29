import { describe, expect, it } from "vitest";
import type { Match, MatchPage } from "../../ipc/types";
import { queryError } from "../../ipc/types";
import { LatestRequest, mergePage } from "./pagination";

const match = (id: string): Match => ({
  id, champion: "阿狸", mode: "单双排", outcome: "win",
  kills: 1, deaths: 0, assists: 2, minutes: 20, playedOn: "2026-11-23",
});
const page: MatchPage = {
  items: [match("a"), match("b")], nextCursor: "opaque-next",
  hasMore: true, generation: 2, source: "simulation",
};

describe("offline query state", () => {
  it("deduplicates rows and keeps the exact server cursor", () => {
    const merged = mergePage([match("a")], page, 2, "previous");
    expect(merged.items.map((game) => game.id)).toEqual(["a", "b"]);
    expect(merged.cursor).toBe("opaque-next");
  });

  it("rejects stale generations and non-progressing cursors", () => {
    expect(() => mergePage([], page, 1, null)).toThrow(expect.objectContaining({ kind: "sessionChanged" }));
    expect(() => mergePage([], page, 2, "opaque-next")).toThrow(expect.objectContaining({ kind: "unavailable" }));
  });

  it("invalidates responses on player switch and cancel", () => {
    const gate = new LatestRequest();
    const previous = gate.start();
    const current = gate.start();
    expect(previous()).toBe(false);
    expect(current()).toBe(true);
    gate.cancel();
    expect(current()).toBe(false);
    expect(gate.start()()).toBe(true);
  });

  it("keeps access denial distinct and sanitizes unknown IPC errors", () => {
    const denied = { kind: "accessDenied", message: "拒绝" };
    expect(queryError(denied)).toEqual(denied);
    expect(queryError({ kind: "unknown", message: "internal error" })).toMatchObject({ kind: "unavailable" });
  });
});
