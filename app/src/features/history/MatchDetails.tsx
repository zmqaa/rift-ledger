import { useEffect, useRef, useState } from "react";
import { Button } from "../../components/ui/button";
import { ChampionPortrait } from "../../components/ui/ChampionPortrait";
import type { Match, ScoreboardRow } from "../../ipc/types";
import itemCatalog from "./item-catalog.json";
import augmentCatalog from "./augment-catalog.json";

// Riot Data Dragon 16.23.1, plus the retired item 3097 from 16.16.1.
const itemSprites = new Map(Object.entries(itemCatalog.sprites));
const itemIcons = new Map(Object.entries(itemCatalog.items));
// Localized metadata from the League client /lol-game-data/assets/v1/cherry-augments.json.
const augmentNames = new Map<string, { name: string; tier?: string; description?: string }>(
  Object.entries(augmentCatalog),
);
const hasItemSlots = (items: ScoreboardRow["items"]) =>
  Array.isArray(items) && items.some((item) => typeof item === "number" && Number.isInteger(item) && item >= 0);
const isAugmentId = (id: number | null): id is number =>
  typeof id === "number" && Number.isInteger(id) && id > 0;

const numeric = new Intl.NumberFormat("zh-CN");
const show = (value: number | null | undefined) =>
  typeof value === "number" && Number.isFinite(value) ? numeric.format(value) : "—";
const teamName = (team: number) => team === 100 ? "蓝色方" : team === 200 ? "红色方" : team ? `队伍 ${team}` : "未识别队伍";
const hasMetric = (value: number | null | undefined): value is number =>
  typeof value === "number" && Number.isFinite(value) && value >= 0;

function damageShare(player: ScoreboardRow, team: ScoreboardRow[]) {
  if (player.team <= 0 || team.length < 2 || !hasMetric(player.damage) ||
    !team.every((row) => hasMetric(row.damage))) return null;
  const total = team.reduce((sum, row) => sum + (row.damage ?? 0), 0);
  return total > 0 ? player.damage / total : null;
}

export function MatchDetails({ match, rows, error, active }:
  { match: Match; rows: ScoreboardRow[] | null; error?: string; active: boolean }) {
  const heading = useRef<HTMLHeadingElement>(null);
  const [slot, setSlot] = useState<number | null>(null);
  useEffect(() => {
    if (active) {
      heading.current?.focus({ preventScroll: true });
      window.scrollTo({ top: 0 });
    }
  }, [active]);
  const teams = new Map<number, ScoreboardRow[]>();
  for (const row of rows ?? []) {
    const team = teams.get(row.team);
    if (team) team.push(row);
    else teams.set(row.team, [row]);
  }
  const player = rows?.find((row) => row.slot === slot) ?? rows?.find((row) => row.focus) ?? rows?.[0];
  return <section className="match-details">
    <h1 ref={heading} id="match-detail-heading" className="sr-only" tabIndex={-1}>对局详情</h1>
    <div className={player ? "match-detail-grid with-sidebar" : "match-detail-grid"}>
    <div className="scoreboard-body">
      {error && <p className="error" role="alert">{error}</p>}
      {!error && !rows && <p className="muted" role="status">
        正在读取完整对局详情
      </p>}
      {rows?.length === 0 && <p className="muted">本场记录没有参赛者数据。</p>}
      {rows?.length === 1 && <p className="notice">当前记录只保存了 1 名玩家，完整名单暂无数据。</p>}
      {Array.from(teams, ([team, teamRows]) => <div className="table-scroll scoreboard-table" key={team} data-team={team}>
        <table className="data-table">
          <caption>
            {teamName(team)}
            {match.outcome !== "remake" && team !== 0 && <span>{teamRows[0]?.won ? "胜利" : "失败"}</span>}
          </caption>
          <thead><tr><th scope="col">玩家 / 英雄</th><th scope="col">K / D / A</th>
            <th scope="col">对英雄伤害</th><th scope="col">队内输出占比</th><th scope="col">承伤</th>
            <th scope="col">总治疗</th><th scope="col">队友治疗</th>
            <th scope="col">金币</th><th scope="col">补刀</th></tr></thead>
          <tbody>{teamRows.map((row) => <tr key={row.slot} className={row === player ? "focus-player" : undefined}>
            <th scope="row"><button type="button" className="scoreboard-player" aria-pressed={row === player}
              onClick={() => setSlot(row.slot)}>
              <ChampionPortrait champion={row.champion} />
              <span><strong>{row.name ?? "身份未返回"}</strong><small>{row.champion}{row.focus ? " · 查询对象" : ""}</small></span>
            </button><PlayerItems items={row.items} /></th>
            <td>{row.kills} / {row.deaths} / {row.assists}</td>
            <td>{show(row.damage)}</td><td>{formatShare(damageShare(row, teamRows))}</td><td>{show(row.damageTaken)}</td>
            <td>{show(row.healing)}</td><td>{show(row.teammateHealing)}</td>
            <td>{show(row.gold)}</td><td>{show(row.minions)}</td>
          </tr>)}</tbody>
        </table>
      </div>)}
      {!!rows?.length && <p className="muted text-xs">名单和数据以数据源返回为准。— 表示该字段未返回。</p>}
    </div>
    {player && <div className="match-detail-sidebar">
      {rows && rows.length > 1 && <MatchRanking rows={rows} player={player} select={setSlot} />}
      <PlayerAugments player={player} />
    </div>}
    </div>
  </section>;
}

const formatShare = (share: number | null) => share === null ? "—" : `${(share * 100).toFixed(2)}%`;

function PlayerAugments({ player }: { player: ScoreboardRow }) {
  const slots = Array.isArray(player.augments) ? player.augments : [];
  const picks = slots.flatMap((id, index) => isAugmentId(id) ? [{ id, index }] : []);
  const hasData = picks.length > 0 || slots.some((id) => id === 0);
  return <section className="panel match-augment-panel" aria-labelledby="match-augment-heading">
    <h2 id="match-augment-heading">玩家海克斯</h2>
    <div className="match-augment-content" aria-live="polite">
      <div className="scoreboard-player">
        <ChampionPortrait champion={player.champion} />
        <div><strong>{player.name ?? "身份未返回"}</strong><p className="muted text-sm">{player.champion}</p></div>
      </div>
      {picks.length ? <ol className="match-augment-list">
        {picks.map(({ id, index }) => {
          const augment = augmentNames.get(String(id));
          return <li key={index} data-tier={augment?.tier}>
            {augment?.tier && <span className="sr-only">{augment.tier} </span>}
            <strong className="match-augment-label">{augment?.name ?? `海克斯 #${id}`}</strong>
            {augment?.description && <p className="muted text-sm">{augment.description}</p>}
          </li>;
        })}
      </ol> : <p className="muted text-sm">{hasData ? "这名玩家没有选中的海克斯。" : "这场记录没有提供这名玩家的海克斯。"}</p>}
    </div>
  </section>;
}

const rankingMetrics = [
  { key: "damage", label: "对英雄伤害" },
  { key: "damageTaken", label: "承受伤害" },
  { key: "healing", label: "总治疗量" },
  { key: "teammateHealing", label: "队友治疗量" },
] as const;

function MatchRanking({ rows, player, select }: {
  rows: ScoreboardRow[]; player: ScoreboardRow; select: (slot: number) => void;
}) {
  const [metric, setMetric] = useState<typeof rankingMetrics[number]["key"]>("damage");
  const ranking = rows.flatMap((row) => {
    const value = row[metric];
    return hasMetric(value) ? [{ row, value }] : [];
  }).sort((a, b) => b.value - a.value);
  const max = ranking[0]?.value ?? 0;
  return <section className="panel match-ranking-panel" aria-labelledby="match-ranking-heading">
    <h2 id="match-ranking-heading">全场排行</h2>
    <div className="match-ranking-controls" role="group" aria-label="排行指标">
      {rankingMetrics.map(({ key, label }) =>
        <Button key={key} variant={metric === key ? "default" : "outline"} aria-pressed={metric === key}
          onClick={() => setMetric(key)}>{label}</Button>)}
    </div>
    {ranking.length < rows.length && <p className="muted text-xs">有数据的玩家 {ranking.length} / {rows.length}</p>}
    {ranking.length > 0 && <ol className="match-ranking">
      {ranking.map(({ row, value }) => <li key={row.slot}>
        <button type="button" onClick={() => select(row.slot)} aria-pressed={row === player}
          title={`${row.name ?? "身份未返回"} · ${row.champion} · ${teamName(row.team)}`}>
          <ChampionPortrait champion={row.champion} />
          <span className="match-ranking-player">
            <span className="match-ranking-label"><strong>{row.name ?? row.champion}</strong><span>{show(value)}</span></span>
            <span className="match-ranking-track" aria-hidden="true">
              <span className={row.team === 100 ? "blue" : row.team === 200 ? "red" : undefined}
                style={{ width: `${max > 0 ? value / max * 100 : 0}%` }} />
            </span>
          </span>
        </button>
      </li>)}
    </ol>}
  </section>;
}

function PlayerItems({ items }: { items: ScoreboardRow["items"] }) {
  if (!items || !hasItemSlots(items)) return null;
  return <div className="scoreboard-items" role="group" aria-label="结算装备">
    {Array.from({ length: 7 }, (_, index) => {
      const slot = index === 6 ? "饰品" : `装备 ${index + 1}`;
      const item = items[index];
      const icon = itemIcons.get(String(item));
      const label = icon ? `${slot}：${icon[0]}`
        : `${slot}：${item === 0 ? "空" : typeof item === "number" && item > 0 ? `#${item}` : "未返回"}`;
      const sheet = icon && itemSprites.get(String(icon[1]));
      return <span key={index} className="scoreboard-item" data-trinket={index === 6 || undefined}
        title={label} role="img" aria-label={label}
        style={icon && sheet ? {
          backgroundImage: `url("${import.meta.env.BASE_URL}item-sprites/${icon[1]}")`,
          backgroundSize: `${Number(sheet[0]) / 2}px ${Number(sheet[1]) / 2}px`,
          backgroundPosition: `${-Number(icon[2]) / 2}px ${-Number(icon[3]) / 2}px`,
        } : undefined}>
        {!icon && typeof item === "number" && item > 0 ? "?" : null}
      </span>;
    })}
  </div>;
}
