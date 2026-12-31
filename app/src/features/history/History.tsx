import { useRef, useState } from "react";
import { Button } from "../../components/ui/button";
import { ChampionPortrait } from "../../components/ui/ChampionPortrait";
import { compareTableValues, rowsPerPage, SortHeading, type SortDirection, TablePagination } from "../../components/ui/TableControls";
import type { Match } from "../../ipc/types";
import { matchDay, matchMinutes } from "../../domain/matches";
import { emptyMatchFilters, MatchFilters, resultLabel, useFilteredMatches } from "./MatchFilters";

const matchColumns = [
  { field: "outcome", label: "结果", value: (match: Match) => ({ loss: 0, remake: 1, win: 2 })[match.outcome] },
  { field: "champion", label: "英雄", value: (match: Match) => match.champion },
  { field: "mode", label: "模式", value: (match: Match) => match.mode },
  { field: "kills", label: "击杀", value: (match: Match) => match.kills },
  { field: "deaths", label: "死亡", value: (match: Match) => match.deaths },
  { field: "assists", label: "助攻", value: (match: Match) => match.assists },
  { field: "playedOn", label: "日期", value: (match: Match) => match.playedOn },
  { field: "minutes", label: "时长", value: matchMinutes },
] as const;
type MatchColumn = typeof matchColumns[number];

function matchKdaRatio(match: Match) {
  if (match.deaths === 0) return "零死亡";
  return `${((match.kills + match.assists) / match.deaths).toFixed(2)} KDA`;
}

export function History({ matches, select, title = "最近对局", sortable = false, showRoles = false }:
  { matches: Match[]; select: (match: Match) => void; title?: string; sortable?: boolean; showRoles?: boolean }) {
  const [page, setPage] = useState(0);
  const [filterValues, setFilterValues] = useState(emptyMatchFilters);
  const [sort, setSort] = useState<{ column: MatchColumn; direction: SortDirection }>({
    column: matchColumns[6], direction: "descending",
  });
  const filters = useRef<HTMLDivElement>(null);
  const { filtering, filtered } = useFilteredMatches(matches, filterValues);
  const { column, direction } = sort;
  const ordered = sortable
    ? [...filtered].sort((a, b) => compareTableValues(column.value(a), column.value(b), direction))
    : filtered;
  const pageCount = Math.ceil(filtered.length / rowsPerPage);
  const currentPage = Math.max(0, Math.min(page, pageCount - 1));
  const start = currentPage * rowsPerPage;
  const visibleMatches = ordered.slice(start, start + rowsPerPage);
  function changeFilters(values: typeof emptyMatchFilters) {
    setFilterValues(values);
    setPage(0);
  }
  function clearFilters() {
    changeFilters(emptyMatchFilters);
    filters.current?.querySelector("input")?.focus();
  }

  return <section className="panel history" aria-labelledby="history-heading">
    <header className="history-header">
      <div className="section-label"><h2 id="history-heading">{title}</h2></div>
      {matches.length > 0 && <MatchFilters label="筛选对局" containerRef={filters} showRoles={showRoles}
        values={filterValues} onChange={changeFilters} />}
      <div className="history-summary">
        <span aria-live="polite">{filtering ? `符合 ${filtered.length} / ${matches.length} 场` : `${matches.length} 场已加载`}</span>
        {filtering && <Button className="history-clear" variant="ghost" onClick={clearFilters}>清除筛选</Button>}
      </div>
    </header>
    {filtering && filtered.length === 0 && <div className="history-message">
      <p>没有符合条件的对局</p>
    </div>}
    {filtered.length > 0 && <div className="table-scroll history-table-scroll">
      <table className={`data-table ${sortable ? "match-data-table" : "match-compact-table"}`} aria-labelledby="history-heading">
        <thead><tr>{sortable ? matchColumns.map((column) => <SortHeading key={column.field} label={column.label}
          direction={sort.column === column ? sort.direction : undefined} onSort={() => {
            setSort({ column, direction: sort.column === column && sort.direction === "ascending" ? "descending" : "ascending" });
            setPage(0);
          }} />) : <>
            <th scope="col">结果</th><th scope="col">英雄</th><th scope="col">模式</th>
            <th scope="col">K / D / A</th><th scope="col">日期 / 时长</th>
          </>}</tr></thead>
        <tbody>{visibleMatches.map((match) => <tr key={match.id} data-outcome={match.outcome} onClick={(event) => {
          event.currentTarget.querySelector("button")?.focus({ preventScroll: true });
          select(match);
        }}>
          <td><span className={`outcome ${match.outcome}`}>{resultLabel[match.outcome]}</span></td>
          <th scope="row"><button type="button" className="match-champion"
            aria-label={`${match.champion} ${resultLabel[match.outcome]} ${match.playedOn}，查看对局详情`}>
            <ChampionPortrait champion={match.champion} />{sortable ? match.champion : <strong>{match.champion}</strong>}
          </button></th>
          <td className="mode">{match.mode}</td>
          {sortable ? <>
            <td className="mono">{match.kills}</td><td className="mono">{match.deaths}</td><td className="mono">{match.assists}</td>
            <td className="match-day">{matchDay(match)}</td><td className="mono">{match.minutes}m</td>
          </> : <>
            <td className="score">
              {match.kills}<i>/</i><b>{match.deaths}</b><i>/</i>{match.assists}
              <span className="kda-ratio-sub">{matchKdaRatio(match)}</span>
            </td>
            <td><span className="match-date">{matchDay(match).slice(5).replace("-", "/")}<span>{match.minutes} 分钟</span></span></td>
          </>}
        </tr>)}</tbody>
      </table>
    </div>}
    {!matches.length && <div className="history-message"><p>暂无对局</p></div>}
    <footer className="history-footer">
      <TablePagination page={currentPage} total={filtered.length} unit="场" onPage={setPage} />
    </footer>
  </section>;
}
