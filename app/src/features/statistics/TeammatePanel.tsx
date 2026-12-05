import { useEffect, useId, useRef, useState } from "react";
import { Button } from "../../components/ui/button";
import { SelectMenu } from "../../components/ui/SelectMenu";
import { rowsPerPage, SortHeading, TablePagination } from "../../components/ui/TableControls";
import type { Match, Teammate } from "../../ipc/types";
import { History } from "../history/History";

type SortField = "games" | "rate";
type PlayerSelection = { player: Teammate; opponent: boolean };

function PlayerTable({ title, players, sample, size, busy, opponent = false, selectedName, selectPlayer }:
  { title: string; players: Teammate[]; sample: number; size: number; busy: boolean; opponent?: boolean;
    selectedName?: string; selectPlayer: (player: Teammate, trigger: HTMLButtonElement) => void }) {
  const heading = useId();
  const [page, setPage] = useState(0);
  const [sort, setSort] = useState<{ field: SortField; direction: "ascending" | "descending" }>({
    field: "games", direction: "descending",
  });
  const columns: { field: SortField; label: string }[] = [
    { field: "games", label: opponent ? "交手场次" : "同队场次" },
    { field: "rate", label: "胜率" },
  ];
  const ranked = [...players].sort((a, b) => {
    const difference = sort.field === "games" ? a.games - b.games : a.wins / a.games - b.wins / b.games;
    return difference * (sort.direction === "ascending" ? 1 : -1) ||
      b.games - a.games || a.name.localeCompare(b.name, "zh-CN");
  }).slice(0, size);
  const pageSize = rowsPerPage;
  const pageCount = Math.ceil(ranked.length / pageSize);
  const currentPage = Math.max(0, Math.min(page, pageCount - 1));
  const start = currentPage * pageSize;

  return <section className="panel player-table-card" data-opponent={opponent} aria-labelledby={heading}>
    <div className="player-table-heading">
      <h2 id={heading}>{title}</h2>
      <span className="muted">{sample} 场含可识别玩家</span>
    </div>
    <div className="table-scroll"><table className="data-table player-table" aria-labelledby={heading}>
      <thead><tr>
        <th scope="col">玩家</th>
        {columns.map(({ field, label }) => {
          const direction = sort.field === field ? sort.direction : undefined;
          return <SortHeading key={field} label={label} direction={direction} onSort={() => {
              setSort((current) => ({
                field, direction: current.field === field && current.direction === "descending" ? "ascending" : "descending",
              }));
              setPage(0);
            }} />;
        })}
      </tr></thead>
      <tbody>
        {ranked.slice(start, start + pageSize).map((player, index) => <tr key={start + index} data-selected={player.name === selectedName}>
          <th scope="row"><button type="button" className="player-match-link truncate" title={player.name}
            aria-label={`查看与 ${player.name} ${opponent ? "交手" : "同队"}的对局`}
            aria-expanded={player.name === selectedName}
            onClick={(event) => selectPlayer(player, event.currentTarget)}>{player.name}</button></th>
          <td>{player.games}</td>
          <td className="player-rate"><span>{Math.round(player.wins / player.games * 100)}%</span>
            <small className="muted">{player.wins} 胜</small>
          </td>
        </tr>)}
        {!ranked.length && <tr><td className="player-table-empty muted" colSpan={3}>
          {busy ? "正在读取玩家名单…" : "暂无可识别的玩家名单"}
        </td></tr>}
      </tbody>
    </table></div>
    {pageCount > 1 && <div className="player-table-pager" role="group" aria-label={`${title}分页`}>
      <TablePagination page={currentPage} total={ranked.length} unit="位" onPage={setPage} />
    </div>}
  </section>;
}

export function TeammatePanel({ teammates, opponents, teammateSample, opponentSample, missing, busy, error, analyze, limit,
  matchCount, filteredDates, teammateMatches, opponentMatches, selectMatch }:
  { teammates: Teammate[] | null; opponents: Teammate[] | null; teammateSample: number; opponentSample: number;
    missing: number; busy: boolean;
    error?: string; analyze?: () => void; limit: number; matchCount: number; filteredDates: boolean;
    teammateMatches?: Map<string, Match[]>; opponentMatches?: Map<string, Match[]>; selectMatch: (match: Match) => void }) {
  const [size, setSize] = useState(10);
  const [selection, setSelection] = useState<PlayerSelection | null>(null);
  const matchPanel = useRef<HTMLDivElement>(null);
  const playerTrigger = useRef<HTMLButtonElement>(null);
  const relatedMatches = selection
    ? (selection.opponent ? opponentMatches : teammateMatches)?.get(selection.player.name.trim()) ?? []
    : [];
  const currentPlayer = (selection?.opponent ? opponents : teammates)?.find((player) => player.name === selection?.player.name);

  useEffect(() => {
    if (selection) matchPanel.current?.focus();
  }, [selection]);

  function showPlayer(player: Teammate, opponent: boolean, trigger: HTMLButtonElement) {
    playerTrigger.current = trigger;
    setSelection({ player, opponent });
  }

  return <div className="player-analysis">
    <div className="player-analysis-toolbar">
      <div className="muted">
        <p>胜率按查询玩家的视角计算。{filteredDates && "日期筛选下按记分板显示名汇总。"}</p>
        {missing > 0 && <p>有 {missing} 场缺少可用的玩家名单。</p>}
      </div>
      <div className="player-analysis-actions">
        {matchCount > 0 && analyze && !busy && <Button variant="outline" onClick={analyze}>
          {error ? "重试读取对局详情" : "补读对局详情"}
        </Button>}
        <div className="player-limit">
          <span className="field-label" aria-hidden="true">每表最多</span>
          <SelectMenu label="每表最多" value={String(size)} onChange={(value) => setSize(Number(value))}
            options={[10, 20, 50].map((count) => ({ value: String(count), label: `${count} 名` }))} />
        </div>
      </div>
    </div>
    {busy && <p className="muted text-sm" role="status">正在读取近 {limit} 场的对局详情</p>}
    {error && <p className="error" role="alert">{error}</p>}
    <div className="player-tables">
      <PlayerTable title="同队玩家" players={teammates ?? []} sample={teammateSample} size={size} busy={busy}
        selectedName={selection?.opponent === false ? selection.player.name : undefined}
        selectPlayer={(player, trigger) => showPlayer(player, false, trigger)} />
      <PlayerTable title="交手对手" players={opponents ?? []} sample={opponentSample} size={size} busy={busy} opponent
        selectedName={selection?.opponent ? selection.player.name : undefined}
        selectPlayer={(player, trigger) => showPlayer(player, true, trigger)} />
    </div>
    {selection && <div ref={matchPanel} tabIndex={-1} className="player-match-panel" role="region"
      aria-label={`与 ${selection.player.name} 的${selection.opponent ? "交手" : "同队"}对局`}>
      <div className="player-match-toolbar">
        {relatedMatches.length < (currentPlayer?.games ?? 0) && <p className="muted text-sm">
          排行记录了 {currentPlayer?.games} 场，当前记分板可定位 {relatedMatches.length} 场。
        </p>}
        <Button variant="ghost" onClick={() => { setSelection(null); playerTrigger.current?.focus(); }}>收起对局</Button>
      </div>
      {relatedMatches.length ? <History key={JSON.stringify([selection.opponent, selection.player.name])}
        title={`${selection.player.name} · ${selection.opponent ? "交手对局" : "同队对局"}`}
        matches={relatedMatches} select={selectMatch} />
        : <p className="panel player-match-empty">当前日期范围内没有可打开的对局。</p>}
    </div>}
  </div>;
}
