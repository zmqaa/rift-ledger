import { useEffect, useRef, useState } from "react";
import { Button } from "../../components/ui/button";
import { ChampionPortrait } from "../../components/ui/ChampionPortrait";
import { compareTableValues, rowsPerPage, SortHeading, type SortDirection, TablePagination } from "../../components/ui/TableControls";
import type { Match, QueryError } from "../../ipc/types";
import { emptyMatchFilters, MatchFilters, resultLabel, useFilteredMatches } from "./MatchFilters";

const matchColumns = [
  { field: "outcome", label: "结果", value: (match: Match) => ({ loss: 0, remake: 1, win: 2 })[match.outcome] },
  { field: "champion", label: "英雄", value: (match: Match) => match.champion },
  { field: "mode", label: "模式", value: (match: Match) => match.mode },
  { field: "kills", label: "击杀", value: (match: Match) => match.kills },
  { field: "deaths", label: "死亡", value: (match: Match) => match.deaths },
  { field: "assists", label: "助攻", value: (match: Match) => match.assists },
  { field: "playedOn", label: "日期", value: (match: Match) => match.playedOn },
  { field: "minutes", label: "时长", value: (match: Match) => match.minutes },
] as const;
type MatchColumn = typeof matchColumns[number];

export function History({ matches, hasMore, busy, error, loadMore, retry, cancel, select, simulation = true, sgp = false,
    title = "最近对局", sortable = false }:
  { matches: Match[]; hasMore: boolean; busy: boolean; error: QueryError | null;
    loadMore: () => void; retry: () => void; cancel: () => void; select: (match: Match) => void;
    simulation?: boolean; sgp?: boolean; title?: string; sortable?: boolean }) {
  const [page, setPage] = useState(0);
  const [filterValues, setFilterValues] = useState(emptyMatchFilters);
  const [sort, setSort] = useState<{ column: MatchColumn; direction: SortDirection }>({
    column: matchColumns[6], direction: "descending",
  });
  const filters = useRef<HTMLDivElement>(null);
  const { modes, mode, filtering, filtered } = useFilteredMatches(matches, filterValues);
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
    filters.current?.querySelector<HTMLElement>("input, select")?.focus();
  }

  return <section className="panel history" aria-labelledby="history-heading" aria-busy={busy}>
    <header className="history-header">
      <div className="section-label"><h2 id="history-heading">{title}</h2></div>
      <div className="history-summary">
        <span aria-live="polite">{filtering ? `符合 ${filtered.length} / ${matches.length} 场` : `${matches.length} 场已加载`}</span>
        {filtering && <Button className="history-clear" variant="ghost" onClick={clearFilters}>清除筛选</Button>}
      </div>
    </header>
    {matches.length > 0 && <MatchFilters label="筛选对局" containerRef={filters}
      values={{ ...filterValues, mode }} modes={modes} onChange={changeFilters} />}
    {filtering && filtered.length === 0 && <div className="history-message">
      <p>没有符合条件的对局</p>
    </div>}
    {sortable && filtered.length > 0 && <div className="table-scroll history-table-scroll">
      <table className="data-table match-data-table" aria-labelledby="history-heading">
        <thead><tr>{matchColumns.map((column) => <SortHeading key={column.field} label={column.label}
          direction={sort.column === column ? sort.direction : undefined} onSort={() => {
            setSort({ column, direction: sort.column === column && sort.direction === "ascending" ? "descending" : "ascending" });
            setPage(0);
          }} />)}</tr></thead>
        <tbody>{visibleMatches.map((match) => <tr key={match.id} onClick={(event) => {
          event.currentTarget.querySelector("button")?.focus({ preventScroll: true });
          select(match);
        }}>
          <td><span className={`outcome ${match.outcome}`}>{resultLabel[match.outcome]}</span></td>
          <th scope="row"><button type="button" className="match-champion"
            aria-label={`${match.champion} ${resultLabel[match.outcome]} ${match.playedOn}，查看对局详情`}>
            <ChampionPortrait champion={match.champion} />{match.champion}
          </button></th>
          <td className="mode">{match.mode}</td>
          <td>{match.kills}</td><td>{match.deaths}</td><td>{match.assists}</td>
          <td className="match-day">{match.playedOn.slice(0, 10)}</td><td>{match.minutes} 分钟</td>
        </tr>)}</tbody>
      </table>
    </div>}
    {!sortable && filtered.length > 0 && <div className="table-scroll history-table-scroll">
      <table className="data-table match-compact-table" aria-labelledby="history-heading">
        <thead><tr>
          <th scope="col">结果</th><th scope="col">英雄</th><th scope="col">模式</th>
          <th scope="col">K / D / A</th><th scope="col">日期 / 时长</th>
        </tr></thead>
        <tbody>{visibleMatches.map((match) => <tr key={match.id} onClick={(event) => {
          event.currentTarget.querySelector("button")?.focus({ preventScroll: true });
          select(match);
        }}>
          <td><span className={`outcome ${match.outcome}`}>{resultLabel[match.outcome]}</span></td>
          <th scope="row"><button type="button" className="match-champion"
            aria-label={`${match.champion} ${resultLabel[match.outcome]} ${match.playedOn}，查看对局详情`}>
            <ChampionPortrait champion={match.champion} /><strong>{match.champion}</strong>
          </button></th>
          <td className="mode">{match.mode}</td>
          <td className="score">{match.kills}<i>/</i><b>{match.deaths}</b><i>/</i>{match.assists}</td>
          <td><span className="match-date">{match.playedOn.slice(5).replace("-", "/")}<span>{match.minutes} 分钟</span></span></td>
        </tr>)}</tbody>
      </table>
    </div>}
    {error && <div className="history-message error" role="alert">
      <p>{error.message}</p>
      {error.kind !== "accessDenied" && <Button variant="outline" onClick={retry}>重试</Button>}
    </div>}
    {!matches.length && !busy && !error && !hasMore && <div className="history-message">
      <p>{simulation ? "暂无模拟对局" : sgp ? "SGP 暂无对局" : "客户端近期窗口中暂无对局"}</p>
    </div>}
    <footer className="history-footer">
      <TablePagination page={currentPage} total={filtered.length} unit="场" onPage={setPage} />
      {busy ? <><span role="status">正在加载对局</span>
        <Button variant="ghost" onClick={cancel}>取消</Button></>
        : hasMore && !error ? <Button variant="outline" onClick={loadMore}>加载更多</Button>
        : null}
    </footer>
  </section>;
}

export function MatchDialog({ selection, detail, error, close, retry, simulation = true }:
  { selection: Match; detail: Match | null; error: QueryError | null; close: () => void; retry: () => void; simulation?: boolean }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => { dialog.current?.showModal(); }, []);
  return <dialog ref={dialog} className="match-dialog panel" aria-labelledby="detail-title"
    onCancel={(event) => { event.preventDefault(); close(); }}>
    <header className="history-header">
      <div><div className="eyebrow">{simulation ? "模拟对局" : "客户端对局"}</div><h2 id="detail-title">{selection.champion} · 对局详情</h2></div>
      <Button variant="ghost" onClick={close} aria-label="关闭详情">关闭详情</Button>
    </header>
    {error ? <div className="history-message error" role="alert"><p>{error.message}</p>
      <Button variant="outline" onClick={retry}>重试详情</Button></div>
      : detail ? <div className="detail-body">
        <div className={`outcome ${detail.outcome}`}>{resultLabel[detail.outcome]}</div>
        <div className="detail-score">{detail.kills} / {detail.deaths} / {detail.assists}</div>
        <div className="muted detail-meta">{detail.playedOn} · {detail.minutes} 分钟 · {detail.mode}</div>
      </div> : <div className="history-message" role="status">加载详情</div>}
  </dialog>;
}
