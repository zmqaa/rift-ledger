import { useMemo, useRef, useState } from "react";
import { Button } from "../../components/ui/button";
import { ChampionPortrait } from "../../components/ui/ChampionPortrait";
import { compareTableValues, rowsPerPage, SortHeading, type SortDirection, TablePagination } from "../../components/ui/TableControls";
import type { LocalRecord, Match, PlayerStatistics } from "../../ipc/types";
import { History } from "../history/History";
import { emptyMatchFilters, MatchFilters, useFilteredMatches } from "../history/MatchFilters";
import { calculateStatistics } from "./dateAnalysis";

export function Statistics({ stats }: { stats: Omit<PlayerStatistics, "champions"> }) {
  const rate = stats.winRate === null ? "—" : `${Math.round(stats.winRate * 100)}%`;
  const average = [stats.averageKills, stats.averageDeaths, stats.averageAssists]
    .map((value) => value.toFixed(1)).join(" / ");
  return <div className="metrics" role="group" aria-label="表现概览">
      <article className="metric panel"><div>总场次</div>
        <strong>{stats.games}</strong><small>有效样本 · 不含重开</small></article>
      <article className="metric panel"><div>胜率</div>
        <strong className="mint">{rate}</strong><small>{stats.wins} 胜 {stats.games - stats.wins} 负</small></article>
      <article className="metric panel"><div>平均 KDA</div>
        <strong>{formatKda(stats)}</strong><small>{stats.games ? average : "暂无有效对局"}</small></article>
  </div>;
}

function formatKda(stats: Pick<PlayerStatistics, "zeroDeaths" | "kda">) {
  return stats.zeroDeaths ? "零死亡" : stats.kda?.toFixed(2) ?? "—";
}

type ChampionRow = { name: string; stats: PlayerStatistics };
const championColumns = [
  { field: "name", label: "英雄", value: (row: ChampionRow) => row.name },
  { field: "games", label: "场次", value: (row: ChampionRow) => row.stats.games },
  { field: "wins", label: "胜场", value: (row: ChampionRow) => row.stats.wins },
  { field: "losses", label: "负场", value: (row: ChampionRow) => row.stats.games - row.stats.wins },
  { field: "winRate", label: "胜率", value: (row: ChampionRow) => row.stats.winRate },
  { field: "kda", label: "KDA", value: (row: ChampionRow) => row.stats.zeroDeaths ? Infinity : row.stats.kda },
] as const;
type ChampionColumn = typeof championColumns[number];

function championRows(matches: Match[]): ChampionRow[] {
  const matchesByChampion = new Map<string, Match[]>();
  for (const match of matches) {
    const group = matchesByChampion.get(match.champion);
    if (group) group.push(match);
    else matchesByChampion.set(match.champion, [match]);
  }
  return [...matchesByChampion].map(([name, group]) => ({ name, stats: calculateStatistics(group) }));
}

export function ChampionAnalysis({ record, select }: { record: LocalRecord; select: (match: Match) => void }) {
  const [page, setPage] = useState(0);
  const [filterValues, setFilterValues] = useState(emptyMatchFilters);
  const filters = useRef<HTMLDivElement>(null);
  const [sort, setSort] = useState<{ column: ChampionColumn; direction: SortDirection }>({
    column: championColumns[1], direction: "descending",
  });
  const { modes, mode, filtering, filtered } = useFilteredMatches(record.matches, filterValues);
  const champions = useMemo(() => championRows(filtered), [filtered]);
  const ranked = useMemo(() => [...champions].sort((a, b) =>
    compareTableValues(sort.column.value(a), sort.column.value(b), sort.direction) ||
    a.name.localeCompare(b.name, "zh-CN")), [champions, sort]);
  const currentPage = Math.max(0, Math.min(page, Math.ceil(ranked.length / rowsPerPage) - 1));
  const start = currentPage * rowsPerPage;
  function changeFilters(values: typeof emptyMatchFilters) {
    setFilterValues(values);
    setPage(0);
  }

  return <div className="analysis-content champion-analysis">
    <History title="英雄对局" sortable matches={record.matches}
      hasMore={false} busy={false} error={null} loadMore={() => {}} retry={() => {}} cancel={() => {}}
      select={select} simulation={false} sgp={record.source === "sgp"} />
    <section className="panel champion-summary" aria-labelledby="champion-summary-heading">
      <header className="history-header">
        <div className="section-label"><h2 id="champion-summary-heading">英雄使用统计</h2></div>
        <div className="history-summary">
          <span aria-live="polite">{filtering ? "符合 " : ""}{champions.length} 位英雄 · 场次不含重开</span>
          {filtering && <Button className="history-clear" variant="ghost" onClick={() => {
            changeFilters(emptyMatchFilters);
            filters.current?.querySelector("input")?.focus();
          }}>清除筛选</Button>}
        </div>
      </header>
      {record.matches.length > 0 && <MatchFilters label="筛选英雄使用统计" containerRef={filters}
        values={{ ...filterValues, mode }} modes={modes} onChange={changeFilters} />}
      {champions.length ? <div className="table-scroll history-table-scroll">
        <table className="data-table champion-summary-table" aria-labelledby="champion-summary-heading">
          <thead><tr>{championColumns.map((column) => <SortHeading key={column.field} label={column.label}
            direction={sort.column === column ? sort.direction : undefined} onSort={() => {
              setSort({ column, direction: sort.column === column && sort.direction === "ascending" ? "descending" : "ascending" });
              setPage(0);
            }} />)}</tr></thead>
          <tbody>{ranked.slice(start, start + rowsPerPage).map(({ name, stats }) => <tr key={name}>
            <th scope="row"><span className="match-champion"><ChampionPortrait champion={name} /><span>{name}</span></span></th>
            <td>{stats.games}</td><td>{stats.wins}</td><td>{stats.games - stats.wins}</td>
            <td>{stats.winRate === null ? "—" : `${Math.round(stats.winRate * 100)}%`}</td>
            <td>{formatKda(stats)}</td>
          </tr>)}</tbody>
        </table>
      </div> : <p className="history-message">{filtering ? "没有符合条件的英雄" : "暂无英雄使用数据。"}</p>}
      {champions.length > 0 && <footer className="history-footer">
        <TablePagination page={currentPage} total={champions.length} unit="位" onPage={setPage} />
      </footer>}
    </section>
  </div>;
}
