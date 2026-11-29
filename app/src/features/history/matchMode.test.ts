import { describe, expect, it } from "vitest";
import { resolveMatchMode } from "./matchMode";

describe("resolveMatchMode", () => {
  const participants = [{ augments: [null, 0] }, { augments: [null, 103] }];

  it("recognizes augments from any participant in an ambiguous legacy match", () => {
    expect(resolveMatchMode("其他模式", participants)).toBe("海克斯大乱斗");
    expect(resolveMatchMode("极地大乱斗", participants)).toBe("海克斯大乱斗");
  });

  it("keeps known modes and requires a positive augment ID for the fallback", () => {
    expect(resolveMatchMode("斗魂竞技场", participants)).toBe("斗魂竞技场");
    expect(resolveMatchMode("海克斯大乱斗")).toBe("海克斯大乱斗");
    expect(resolveMatchMode("其他模式", [{ augments: [0, null, -1] }])).toBe("其他模式");
    expect(resolveMatchMode("极地大乱斗")).toBe("极地大乱斗");
  });
});
