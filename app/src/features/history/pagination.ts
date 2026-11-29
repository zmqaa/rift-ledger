import type { Match, MatchPage } from "../../ipc/types";

export function mergePage(existing: Match[], page: MatchPage, generation: number, cursor: string | null) {
  if (page.generation !== generation) {
    throw { kind: "sessionChanged", message: "当前会话已变化，请重新搜索。" };
  }
  if (page.hasMore !== (page.nextCursor !== null) || (page.hasMore && page.nextCursor === cursor)) {
    throw { kind: "unavailable", message: "分页状态异常，请重试。" };
  }
  const matches = new Map(existing.map((match) => [match.id, match]));
  for (const match of page.items) {
    if (!matches.has(match.id)) matches.set(match.id, match);
  }
  return { items: Array.from(matches.values()), cursor: page.nextCursor };
}

export class LatestRequest {
  #generation = 0;
  start() {
    const generation = ++this.#generation;
    return () => generation === this.#generation;
  }
  cancel() {
    this.#generation++;
  }
}
