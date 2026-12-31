import { type Ref, useMemo, useState } from "react";
import { Button } from "../../components/ui/button";
import { SelectMenu } from "../../components/ui/SelectMenu";
import type { LocalRecord } from "../../ipc/types";
import { DateRangeFilter } from "../../components/calendar/DateRangeFilter";
import { hextechMode, isMatchDay, matchDay } from "../../domain/matches";
import { dayInRange } from "../../domain/matchStatistics";
import { GroupPerformance } from "./GroupComparison";
import { GroupItemAnalysis } from "./GroupItemAnalysis";
import { GroupLineups } from "./GroupLineups";
import "./groupPairMatrix.css";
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
  const [view, setView] = useState<"overview" | "pairs" | "performance" | "items">("overview");
  const [item, setItem] = useState("狂妄");
  const [mode, setMode] = useState(hextechMode);
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [activePair, setActivePair] = useState<[string, string] | null>(null);
  const players = useMemo(() => available.filter(({ id }) => applied.includes(id)), [available, applied]);
  const games = useMemo(() => groupMatches(players), [players]);
  const modes = useMemo(() => [...new Set([hextechMode, ...games.map((game) => game.mode)])], [games]);
  const activeMode = modes.includes(mode) ? mode : "";
  const modeGames = useMemo(() => activeMode ? games.filter((game) => game.mode === activeMode) : games, [games, activeMode]);
  const matchDates = useMemo(() => [...new Set(modeGames.map(({ date }) => date))].filter(isMatchDay).sort(), [modeGames]);
  const filtered = useMemo(() => modeGames.filter((game) => dayInRange(game.date, start, end)), [modeGames, start, end]);
  const stats = useMemo(() => view === "overview" || view === "pairs" ? summarizeGroup(filtered) : null, [filtered, view]);
  const selection = available.filter(({ id }) => selected.includes(id));
  const names = new Map(players.map(({ id, name }) => [id, name]));
  const pair = activePair && stats?.pairs.get(pairKey(...activePair));

  return <section className="group-analysis">
    <header className="page-heading group-toolbar">
      <div>
        <h1 id="group-analysis-heading" ref={headingRef} tabIndex={-1}>开黑分析</h1>
        {!choosing && <p className="muted">{players.length} 位玩家 · {filtered.length.toLocaleString()} 场去重对局</p>}
      </div>
      {!choosing && <div className="topbar-controls group-heading-controls">
        <SelectMenu label="游戏模式" value={activeMode} onChange={setMode} active={Boolean(activeMode)}
          options={[{ value: "", label: "全部模式" }, ...modes.map((value) => ({ value, label: value }))]} />
        <DateRangeFilter range={{ start, end }} matchDates={matchDates}
          onChange={(range) => { setStart(range.start); setEnd(range.end); }} />
        <Button variant="outline" onClick={() => setChoosing(true)}>修改玩家</Button>
      </div>}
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
      <nav className="group-controls group-view-tabs" aria-label="开黑分析视图">
        <Button size="sm" variant={view === "overview" ? "default" : "outline"} aria-pressed={view === "overview"}
          onClick={() => setView("overview")}>概览</Button>
        <Button size="sm" variant={view === "pairs" ? "default" : "outline"} aria-pressed={view === "pairs"}
          onClick={() => setView("pairs")}>搭档与阵容</Button>
        <Button size="sm" variant={view === "performance" ? "default" : "outline"} aria-pressed={view === "performance"}
          onClick={() => setView("performance")}>队内表现</Button>
        <Button size="sm" variant={view === "items" ? "default" : "outline"} aria-pressed={view === "items"}
          onClick={() => setView("items")}>出装分析</Button>
      </nav>
      {view === "overview" && <p className="muted">仅自己表示同队只识别到自己。所有胜率均排除重开和缺少记分板的对局。</p>}
      {!filtered.length && <p className="notice" role="status">当前范围没有可分析的对局。</p>}
      {view === "overview" && stats && <>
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
      {view === "pairs" && stats && <>
        <div className="panel group-panel group-pair-panel">
          <div className="group-toolbar">
            <div className="group-performance-heading">
              <h2>搭档胜率</h2>
              <span className="muted">格内为胜率和同队场次，点击查看阵容。</span>
            </div>
            <div className="group-pair-legend" aria-label="颜色图例">
              <span data-band="low">低于 50%</span><span data-band="even">50%</span><span data-band="high">高于 50%</span>
            </div>
          </div>
          <div className="table-scroll"><table className="data-table group-pair-matrix"
            aria-label="搭档胜率矩阵" style={{ minWidth: 120 + players.length * 72 }}>
            <thead><tr><th scope="col">玩家</th>{players.map(({ id, name, riotId }) =>
              <th scope="col" key={id} title={riotId}>{name}</th>)}</tr></thead>
            <tbody>{players.map(({ id, name, riotId }, index) => <tr key={id}>
              <th scope="row" title={riotId}>{name}</th>
              {players.map((other, column) => {
                if (column <= index) return <td key={other.id} />;
                const score = stats.pairs.get(pairKey(id, other.id));
                if (!score?.all.games) return <td key={other.id} className="muted" title="没有同队对局">—</td>;
                const { wins, games } = score.all;
                const winRate = (100 * wins / games).toFixed(1);
                const band = Number(winRate) < 50 ? "low" : Number(winRate) > 50 ? "high" : "even";
                const label = `${riotId}和${other.riotId}，${rate(score.all)}`;
                return <td key={other.id}><button type="button" className="group-pair-cell" data-band={band}
                  title={label} aria-label={label}
                  aria-pressed={activePair?.[0] === id && activePair[1] === other.id}
                  onClick={() => setActivePair([id, other.id])}>
                  <strong>{winRate}%</strong>{" "}<small>{games.toLocaleString()} 场</small>
                </button></td>;
              })}
            </tr>)}</tbody>
          </table></div>
        </div>
        {activePair && <GroupLineups key={JSON.stringify([activePair, activeMode, start, end])}
          title={activePair.map((id) => names.get(id)).join(" × ")} pair={pair ?? undefined} names={names} />}
      </>}
      {view === "performance" && <GroupPerformance players={players} matches={filtered} />}
      {view === "items" && <GroupItemAnalysis players={players} matches={filtered} item={item} onItemChange={setItem} />}
    </>}
  </section>;
}
