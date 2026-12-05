import { type Ref, useMemo, useState } from "react";
import { Button } from "../../components/ui/button";
import { SelectMenu } from "../../components/ui/SelectMenu";
import type { LocalRecord } from "../../ipc/types";
import { DateField } from "../../components/calendar/DateRangeFilter";
import { hextechMode, matchDay } from "../../domain/matches";
import { dayInRange } from "../../domain/matchStatistics";
import { GroupHeroes, GroupPerformance } from "./GroupComparison";
import { groupMatches, groupPlayers, pairKey, rate, summarizeGroup, tally } from "./groupAnalysisData";

export function GroupAnalysis({ snapshots, loading, error, headingRef }: {
  snapshots: readonly { record: LocalRecord }[];
  loading: boolean;
  error: string | null;
  headingRef: Ref<HTMLHeadingElement>;
}) {
  const available = useMemo(() => groupPlayers(snapshots.map(({ record }) => record)), [snapshots]);
  const [selected, setSelected] = useState<string[]>([]);
  const [applied, setApplied] = useState<string[]>([]);
  const [choosing, setChoosing] = useState(true);
  const [view, setView] = useState<"overview" | "pairs" | "performance" | "heroes">("overview");
  const [mode, setMode] = useState(hextechMode);
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [activePair, setActivePair] = useState<[string, string] | null>(null);
  const players = useMemo(() => available.filter(({ id }) => applied.includes(id)), [available, applied]);
  const games = useMemo(() => groupMatches(players), [players]);
  const modes = useMemo(() => [...new Set([hextechMode, ...games.map((game) => game.mode)])], [games]);
  const activeMode = modes.includes(mode) ? mode : "";
  const filtered = useMemo(() => games.filter((game) =>
    (!activeMode || game.mode === activeMode) && dayInRange(game.date, start, end)),
  [games, activeMode, start, end]);
  const stats = useMemo(() => summarizeGroup(filtered), [filtered]);
  const selection = available.filter(({ id }) => selected.includes(id));
  const names = new Map(players.map(({ id, name }) => [id, name]));
  const pair = activePair && stats.pairs.get(pairKey(...activePair));

  return <section className="group-analysis">
    <header className="page-heading group-toolbar">
      <div>
        <h1 id="group-analysis-heading" ref={headingRef} tabIndex={-1}>开黑分析</h1>
        {!choosing && <p className="muted">{players.length} 位玩家 · {filtered.length.toLocaleString()} 场去重对局</p>}
      </div>
      {!choosing && <Button variant="outline" onClick={() => setChoosing(true)}>修改玩家</Button>}
    </header>
    {error && <p role="alert" className="notice error">{error}</p>}
    {choosing || players.length < 2 ? <div className="panel group-panel">
      <div className="group-toolbar">
        <div><h2>选择玩家</h2><p className="muted">选择开黑成员。搭档和阵容只识别所选名单中的玩家。</p></div>
        <div className="group-controls">
          <Button variant="outline" disabled={!available.length || selection.length === available.length}
            onClick={() => setSelected(available.map(({ id }) => id))}>全选</Button>
          <Button variant="ghost" disabled={!selection.length} onClick={() => setSelected([])}>清空</Button>
        </div>
      </div>
      {available.length > 0 ? <ul className="group-player-picker">
        {available.map(({ id, riotId, name, records }) => {
          const matches = records.flatMap(({ matches }) => matches);
          const dates = matches.map(matchDay).filter(Boolean).sort();
          const matchCount = new Set(matches.map(({ id }) => id)).size;
          return <li key={id}><label>
            <input className="field-check" type="checkbox" checked={selected.includes(id)} onChange={(event) =>
              setSelected(event.target.checked ? [...selected, id] : selected.filter((value) => value !== id))} />
            <span><strong>{riotId || name}</strong>
              <small className="muted">{records[0]?.region ?? "未知大区"} · {records.length} 份快照 · {matchCount} 场</small>
              {dates.length > 0 && <small className="muted">{dates[0]} 至 {dates.at(-1)}</small>}
            </span>
          </label></li>;
        })}
      </ul> : <p className="muted" role="status">{loading ? "正在读取本地快照…" : "请在查战绩页先保存或导入至少两位玩家的快照。"}</p>}
      <div className="group-controls">
        <Button disabled={selection.length < 2} onClick={() => {
          setApplied(selection.map(({ id }) => id));
          setActivePair(null);
          setView("overview");
          setChoosing(false);
        }}>开始分析</Button>
        <span className="muted">已选 {selection.length} 人，至少选择 2 人</span>
      </div>
    </div> : <>
      <div className="panel group-panel group-filters">
        <SelectMenu label="模式" showLabel value={activeMode} onChange={setMode}
          options={[{ value: "", label: "全部模式" }, ...modes.map((value) => ({ value, label: value }))]} />
        <DateField label="开始日期" value={start} max={end || undefined} onChange={setStart} />
        <DateField label="结束日期" value={end} min={start || undefined} onChange={setEnd} />
        {(start || end) && <Button variant="ghost" onClick={() => { setStart(""); setEnd(""); }}>清除日期</Button>}
      </div>
      <nav className="group-controls group-view-tabs" aria-label="开黑分析视图">
        <Button size="sm" variant={view === "overview" ? "default" : "outline"} aria-pressed={view === "overview"}
          onClick={() => setView("overview")}>概览</Button>
        <Button size="sm" variant={view === "pairs" ? "default" : "outline"} aria-pressed={view === "pairs"}
          onClick={() => setView("pairs")}>搭档与阵容</Button>
        <Button size="sm" variant={view === "performance" ? "default" : "outline"} aria-pressed={view === "performance"}
          onClick={() => setView("performance")}>队内表现</Button>
        <Button size="sm" variant={view === "heroes" ? "default" : "outline"} aria-pressed={view === "heroes"}
          onClick={() => setView("heroes")}>英雄与出装</Button>
      </nav>
      <p className="muted">仅自己表示同队只识别到自己。所有胜率均排除重开和缺少记分板的对局。</p>
      {!filtered.length && <p className="notice" role="status">当前范围没有可分析的对局。</p>}
      {view === "overview" && <>
        <div className="panel group-panel">
          <h2>玩家表现</h2>
          <div className="table-scroll"><table className="data-table group-table">
            <thead><tr>{["玩家", "所有局", "仅自己", "有熟人同队", "KDA", "每分钟伤害", "队内累计伤害占比"].map((label) =>
              <th scope="col" key={label}>{label}</th>)}</tr></thead>
            <tbody>{players.map(({ id, riotId }) => {
              const row = stats.players.get(id);
              return <tr key={id}><th scope="row">{riotId}</th>{row ? <>
                <td>{rate(tally(row.solo.wins + row.together.wins, row.solo.games + row.together.games))}</td>
                <td>{rate(row.solo)}</td><td>{rate(row.together)}</td>
                <td>{row.deaths ? ((row.kills + row.assists) / row.deaths).toFixed(2) : "—"}</td>
                <td>{row.damageMinutes ? Math.round(row.damage / row.damageMinutes).toLocaleString() : "—"}</td>
                <td>{row.teamDamage ? `${(100 * row.shareDamage / row.teamDamage).toFixed(1)}%` : "—"}</td>
              </> : <td colSpan={6}>—</td>}</tr>;
            })}</tbody>
          </table></div>
        </div>
        <div className="panel group-panel">
          <h2>按同队人数</h2>
          <div className="table-scroll"><table className="data-table group-table">
            <thead><tr><th scope="col">名单成员</th><th scope="col">胜场 / 场次（胜率）</th></tr></thead>
            <tbody>{[...stats.sizes].sort(([a], [b]) => a - b).map(([size, score]) =>
              <tr key={size}><th scope="row">{size} 人</th><td>{rate(score)}</td></tr>)}</tbody>
          </table></div>
        </div>
      </>}
      {view === "pairs" && <>
        <div className="panel group-panel">
          <h2>搭档矩阵</h2>
          <p className="muted">格子显示胜场 / 场次（胜率）。点开查看仅这两人同队和其他阵容。</p>
          <div className="table-scroll"><table className="data-table group-table">
            <thead><tr><th scope="col">玩家</th>{players.map(({ id, name, riotId }) =>
              <th scope="col" key={id} title={riotId}>{name}</th>)}</tr></thead>
            <tbody>{players.map(({ id, name, riotId }, index) => <tr key={id}>
              <th scope="row" title={riotId}>{name}</th>
              {players.map((other, column) => {
                const score = column > index && stats.pairs.get(pairKey(id, other.id));
                return <td key={other.id}>{score ? <Button variant="outline"
                  aria-label={`${riotId}和${other.riotId}，${rate(score.all)}`}
                  aria-pressed={activePair?.[0] === id && activePair[1] === other.id}
                  onClick={() => setActivePair([id, other.id])}>{rate(score.all)}</Button> : "—"}</td>;
              })}
            </tr>)}</tbody>
          </table></div>
        </div>
        {activePair && <div className="panel group-panel" aria-live="polite">
          <h2>{activePair.map((id) => names.get(id)).join(" × ")}</h2>
          {pair ? <><div className="group-controls group-pair-summary">
            <span>同队 {rate(pair.all)}</span><span>仅这两人 {rate(pair.only)}</span><span>还有熟人 {rate(pair.withOthers)}</span>
          </div>
          <div className="table-scroll"><table className="data-table group-table">
            <thead><tr><th scope="col">同队名单</th><th scope="col">胜场 / 场次（胜率）</th></tr></thead>
            <tbody>{[...pair.lineups.values()].sort((a, b) => b.result.games - a.result.games).map(({ ids, result }) =>
              <tr key={JSON.stringify(ids)}><th scope="row">{ids.map((id) => names.get(id)).join("、")}</th>
                <td>{rate(result)}</td></tr>)}</tbody>
          </table></div></> : <p className="muted">当前范围没有这两位玩家的同队对局。</p>}
        </div>}
      </>}
      {view === "performance" && <GroupPerformance players={players} matches={filtered} />}
      {view === "heroes" && <GroupHeroes players={players} matches={filtered} />}
    </>}
  </section>;
}
