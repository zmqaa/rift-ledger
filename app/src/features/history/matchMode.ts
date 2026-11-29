import type { ScoreboardRow } from "../../ipc/types";

export function resolveMatchMode(mode: string, rows: readonly Pick<ScoreboardRow, "augments">[] = []) {
  if ((mode === "其他模式" || mode === "极地大乱斗") && rows.some(({ augments }) =>
    Array.isArray(augments) && augments.some((id) => typeof id === "number" && Number.isInteger(id) && id > 0))) {
    return "海克斯大乱斗";
  }
  return mode;
}
