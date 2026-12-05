import { describe, expect, it } from "vitest";
import { matchMinutes, resolveMatchMode } from "./matches";

describe("resolveMatchMode", () => {
  const participants = [{ augments: [null, 0] }, { augments: [null, 103] }];

  it("recognizes augments from any participant in an ambiguous legacy match", () => {
    expect(resolveMatchMode({ mode: "其他模式" }, participants)).toBe("海克斯大乱斗");
    expect(resolveMatchMode({ mode: "极地大乱斗" }, participants)).toBe("海克斯大乱斗");
  });

  it("keeps known modes and requires a positive augment ID for the fallback", () => {
    expect(resolveMatchMode({ mode: "斗魂竞技场" }, participants)).toBe("斗魂竞技场");
    expect(resolveMatchMode({ mode: "海克斯大乱斗" })).toBe("海克斯大乱斗");
    expect(resolveMatchMode({ mode: "其他模式" }, [{ augments: [0, null, -1] }])).toBe("其他模式");
    expect(resolveMatchMode({ mode: "极地大乱斗" })).toBe("极地大乱斗");
  });

  it("uses the original queue when an archived label is stale", () => {
    for (const queueId of [2400, 2410, 3270]) {
      expect(resolveMatchMode({ mode: "其他模式", queueId })).toBe("海克斯大乱斗");
    }
    expect(resolveMatchMode({ mode: "其他模式", queueId: 2450 }, [{ augments: [1205] }])).toBe("其他模式");
  });
});

it("prefers precise durations and falls back to the legacy minutes field", () => {
  expect(matchMinutes({ gameDuration: 845, minutes: 14 })).toBe(845 / 60);
  expect(matchMinutes({ minutes: 14 })).toBe(14);
  expect(matchMinutes({ gameDuration: 0, minutes: 1 })).toBe(0);
});
