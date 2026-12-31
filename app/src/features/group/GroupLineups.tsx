import { useState } from "react";
import { compareTableValues, SortHeading, TablePagination, type SortDirection } from "../../components/ui/TableControls";
import { rate, type GroupPairStats } from "./groupAnalysisData";

type SortKey = "games" | "winRate";
const pageSize = 5;

export function GroupLineups({ title, pair, names }: {
  title: string;
  pair?: GroupPairStats;
  names: ReadonlyMap<string, string>;
}) {
  const [sort, setSort] = useState<{ key: SortKey; direction: SortDirection }>({ key: "games", direction: "descending" });
  const [page, setPage] = useState(0);
  const lineups = [...(pair?.lineups.values() ?? [])].map(({ ids, result }) => ({
    id: JSON.stringify(ids),
    name: ids.map((id) => names.get(id)).join("、"),
    games: result.games,
    winRate: result.wins / result.games,
  })).sort((a, b) => compareTableValues(a[sort.key], b[sort.key], sort.direction) ||
    b.games - a.games || a.name.localeCompare(b.name, "zh-CN") || a.id.localeCompare(b.id));
  const currentPage = Math.min(page, Math.max(0, Math.ceil(lineups.length / pageSize) - 1));

  function changeSort(key: SortKey) {
    setSort((previous) => ({ key, direction: previous.key === key && previous.direction === "descending" ? "ascending" : "descending" }));
    setPage(0);
  }

  return <div className="panel group-panel">
    <div className="group-performance-heading">
      <h2>热门组合</h2><span className="muted" aria-live="polite">{title}</span>
    </div>
    {pair ? <>
      <div className="group-controls group-pair-summary">
        <span>同队 {rate(pair.all)}</span><span>仅这两人 {rate(pair.only)}</span><span>还有熟人 {rate(pair.withOthers)}</span>
      </div>
      <div className="table-scroll"><table className="data-table group-table">
        <thead><tr><th scope="col">组合</th>
          <SortHeading label="总场次" direction={sort.key === "games" ? sort.direction : undefined} onSort={() => changeSort("games")} />
          <SortHeading label="胜率" direction={sort.key === "winRate" ? sort.direction : undefined} onSort={() => changeSort("winRate")} />
        </tr></thead>
        <tbody>{lineups.slice(currentPage * pageSize, (currentPage + 1) * pageSize).map(({ id, name, games, winRate }) =>
          <tr key={id}><th scope="row">{name}</th><td>{games.toLocaleString()}</td><td>{(winRate * 100).toFixed(1)}%</td></tr>)}</tbody>
      </table></div>
      {lineups.length > pageSize && <TablePagination page={currentPage} total={lineups.length} unit="个组合" pageSize={pageSize} onPage={setPage} />}
    </> : <p className="muted">当前范围没有这两位玩家的同队对局。</p>}
  </div>;
}
