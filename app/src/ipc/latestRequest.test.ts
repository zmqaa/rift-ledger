import { describe, expect, it } from "vitest";
import { queryError } from "./types";
import { LatestRequest } from "./latestRequest";

describe("offline query state", () => {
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
