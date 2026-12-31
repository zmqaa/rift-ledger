import { useMemo, useState } from "react";
import { Button } from "../../components/ui/button";
import { SelectMenu } from "../../components/ui/SelectMenu";
import { ItemIcon } from "../history/ItemIcon";
import { groupItemSample, summarizeGroupItem } from "./groupItemStats";
import type { GroupMatch, GroupPlayer } from "./groupAnalysisData";

const percentage = (count: number, games: number) => games ? `${(100 * count / games).toFixed(1)}%` : "—";

export function GroupItemAnalysis({ players, matches, item, onItemChange }: {
  players: GroupPlayer[];
  matches: GroupMatch[];
  item: string;
  onItemChange: (item: string) => void;
}) {
  const [showAll, setShowAll] = useState(false);
  const { appearances, items, incomplete } = useMemo(() => groupItemSample(matches), [matches]);
  const options = useMemo(() => [...items].sort(([a, left], [b, right]) =>
    right.games - left.games || a.localeCompare(b, "zh-CN"))
    .map(([name, { games }]) => ({ value: name, label: `${name}（${games.toLocaleString()} 场）` })), [items]);
  const { players: totals, ranked, byChampion, wins } = useMemo(() => summarizeGroupItem(appearances, item), [appearances, item]);
  const selected = items.get(item);
  const games = selected?.games ?? 0;
  const visible = showAll ? ranked : ranked.slice(0, 10);

  return <>
    <div className="panel group-panel">
      <div className="group-toolbar">
        <h2 className="group-item-heading">{selected && <ItemIcon item={selected.icon} />}{item}出装分析</h2>
        <div className="group-filters">
          <SelectMenu label="装备" value={item} active disabled={!options.length}
            options={selected ? options : [{ value: item, label: `${item}（0 场）` }, ...options]}
            onChange={(name) => { onItemChange(name); setShowAll(false); }} />
        </div>
      </div>
      <p className="muted">统计超过 8 分钟且六个结算装备栏有记录的玩家场次，同名装备合并。
        {incomplete > 0 && `已排除 ${incomplete.toLocaleString()} 个装备记录不完整的玩家场次。`}</p>
      {appearances.length > 0 ? <>
        <p aria-live="polite">全员出装 {games.toLocaleString()} / {appearances.length.toLocaleString()} 场
          （{percentage(games, appearances.length)}） · 出装时胜率 {percentage(wins, games)}</p>
        <div className="table-scroll"><table className="data-table group-table">
          <thead><tr>{["玩家", "出装 / 可判定场次", "出装率", "出装胜场", "出装时胜率"].map((label) =>
            <th scope="col" key={label}>{label}</th>)}</tr></thead>
          <tbody>{players.map(({ id, riotId }) => {
            const result = totals.get(id);
            return <tr key={id}><th scope="row">{riotId}</th>
              {result ? <><td>{result.equipped} / {result.played}</td><td>{percentage(result.equipped, result.played)}</td>
                <td>{result.wins}</td><td>{percentage(result.wins, result.equipped)}</td></> : <td colSpan={4}>—</td>}
            </tr>;
          })}</tbody>
        </table></div>
      </> : <p className="muted" role="status">当前范围没有可判定装备的对局。</p>}
    </div>
    <div className="panel group-panel">
      <div className="group-toolbar">
        <h2>英雄出装排行</h2>
        {ranked.length > 10 && <Button variant="outline" size="sm" aria-expanded={showAll}
          onClick={() => setShowAll(!showAll)}>{showAll ? "只看前 10" : `显示全部 ${ranked.length} 个英雄`}</Button>}
      </div>
      {ranked.length ? <>
        <p className="muted">按全员出装场次排序。玩家列显示出装 / 使用场次，以及出装时胜率。</p>
        <div className="table-scroll"><table className="data-table group-table">
          <thead><tr>{["英雄", "全员出装 / 使用", "全员出装率", "全员出装时胜率"].map((label) =>
            <th scope="col" key={label}>{label}</th>)}
          {players.map(({ id, riotId }) => <th scope="col" key={id}>{riotId}</th>)}</tr></thead>
          <tbody>{visible.map(([champion, result]) => <tr key={champion}>
            <th scope="row">{champion}</th><td>{result.equipped} / {result.played}</td>
            <td>{percentage(result.equipped, result.played)}</td><td>{percentage(result.wins, result.equipped)}</td>
            {players.map(({ id }) => {
              const personal = byChampion.get(champion)?.get(id);
              return <td key={id}>{personal
                ? `${personal.equipped} / ${personal.played}${personal.equipped ? ` · ${percentage(personal.wins, personal.equipped)}` : ""}`
                : "—"}</td>;
            })}
          </tr>)}</tbody>
        </table></div>
      </> : <p className="muted">当前范围没有{item}出装记录。</p>}
    </div>
  </>;
}
