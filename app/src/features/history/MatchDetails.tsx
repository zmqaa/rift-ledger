import { useEffect, useRef } from "react";
import { ChampionPortrait } from "../../components/ui/ChampionPortrait";
import type { Match, ScoreboardRow } from "../../ipc/types";
import { hasMetric, isItemSlot, teamShare } from "../../domain/scoreboards";
import augmentCatalog from "./augment-catalog.json";
import { ItemIcon, itemName } from "./ItemIcon";

// Icons are bundled from the CommunityDragon 16.23 export of the League client assets.
const augmentNames = new Map<string, { name: string; tier?: string; icon?: string }>(Object.entries(augmentCatalog));
const numeric = new Intl.NumberFormat("zh-CN");
const show = (value: number | null | undefined) => hasMetric(value) ? numeric.format(value) : "—";
const teamName = (team: number) => team === 100 ? "蓝色方" : team === 200 ? "红色方" : team ? `队伍 ${team}` : "未识别队伍";

const metrics = [
  { key: "damageTaken", label: "承伤" },
  { key: "healing", label: "总治疗" },
  { key: "teammateHealing", label: "队友治疗" },
  { key: "totalDamageShieldedOnTeammates", label: "队友护盾" },
  { key: "damageDealtToTurrets", label: "塔伤" },
  { key: "gold", label: "金币" },
  { key: "minions", label: "补刀" },
] as const;

export function MatchDetails({ match, rows, error, active }:
  { match: Match; rows: ScoreboardRow[] | null; error?: string; active: boolean }) {
  const heading = useRef<HTMLHeadingElement>(null);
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
  const hasAugments = rows?.some((row) => row.augments?.some(isAugmentId));
  return <section className="match-details">
    <h1 ref={heading} id="match-detail-heading" className="sr-only" tabIndex={-1}>对局详情</h1>
    {error && <p className="notice error" role="alert">{error}</p>}
    {!error && !rows && <p className="muted" role="status">正在读取完整对局详情</p>}
    {rows?.length === 0 && <p className="muted">本场记录没有参赛者数据。</p>}
    {rows?.length === 1 && <p className="notice">当前记录只保存了 1 名玩家，完整名单暂无数据。</p>}
    {teams.size > 0 && <div className="table-scroll scoreboard-table"
      data-full-match={rows?.length === 10 && teams.size === 2 ? true : undefined}
      tabIndex={0} role="region" aria-label="对局战绩">
      <table className="data-table">
        <caption className="sr-only">对局战绩，横线表示该字段未返回</caption>
        <thead><tr>
          <th scope="col">玩家 / 英雄</th>
          <th scope="col">装备</th>
          {hasAugments && <th scope="col">海克斯</th>}
          <th scope="col">K / D / A</th>
          <th scope="col">对英雄伤害</th>
          <th scope="col">队内输出占比</th>
          {metrics.map(({ key, label }) => <th scope="col" key={key}>{label}</th>)}
        </tr></thead>
        {Array.from(teams, ([team, teamRows]) => <tbody key={team} data-team={team}>
          <tr className="scoreboard-team">
            <th scope="rowgroup" colSpan={metrics.length + (hasAugments ? 6 : 5)}>
              {teamName(team)}
              {match.outcome !== "remake" && team !== 0 && <span>{teamRows[0]?.won ? "胜利" : "失败"}</span>}
            </th>
          </tr>
          {teamRows.map((row) => {
            const share = teamShare(row, teamRows, "damage");
            const name = row.name ?? "身份未返回";
            return <tr key={row.slot} className={row.focus ? "focus-player" : undefined}>
              <th scope="row">
                <div className="scoreboard-player">
                  <ChampionPortrait champion={row.champion} />
                  <span className="scoreboard-player-label" title={`${name} · ${row.champion}${row.focus ? " · 查询对象" : ""}`}>
                    <strong>{name}</strong>
                    <small>{row.champion}{row.focus ? " · 查询对象" : ""}</small>
                  </span>
                </div>
              </th>
              <td><PlayerItems items={row.items} /></td>
              {hasAugments && <td><PlayerAugments augments={row.augments} /></td>}
              <td className="score">{row.kills}<i>/</i><b>{row.deaths}</b><i>/</i>{row.assists}</td>
              <td className="mono">{show(row.damage)}</td>
              <td className="mono">{share === null ? "—" : `${(share * 100).toFixed(2)}%`}</td>
              {metrics.map(({ key }) => <td className="mono" key={key}>{show(row[key])}</td>)}
            </tr>;
          })}
        </tbody>)}
      </table>
    </div>}
  </section>;
}

function isAugmentId(id: number | null): id is number {
  return typeof id === "number" && Number.isInteger(id) && id > 0;
}

function PlayerAugments({ augments }: { augments: ScoreboardRow["augments"] }) {
  const picks = (augments ?? []).flatMap((id, index) => isAugmentId(id) ? [{ id, index }] : []);
  if (!picks.length) return augments?.includes(0) ? <span title="未选择海克斯">无</span> : "—";

  return <div className="scoreboard-icons" role="group" aria-label="已选海克斯">
    {picks.map(({ id, index }) => {
      const augment = augmentNames.get(String(id));
      const name = augment?.name.trim() || `海克斯 #${id}`;
      const label = augment?.tier ? `${name} · ${augment.tier}` : name;
      return <span key={index} className="scoreboard-augment" data-tier={augment?.tier}
        role="img" aria-label={label} title={label}>
        {augment?.icon && <img src={`${import.meta.env.BASE_URL}augment-icons/${augment.icon}`} alt=""
          onError={(event) => { event.currentTarget.hidden = true; }} />}
      </span>;
    })}
  </div>;
}

function PlayerItems({ items }: { items: ScoreboardRow["items"] }) {
  if (!items?.some(isItemSlot)) return "—";
  return <div className="scoreboard-icons" role="group" aria-label="结算装备">
    {Array.from({ length: 7 }, (_, index) => {
      const slot = index === 6 ? "饰品" : `装备 ${index + 1}`;
      const item = items[index];
      const name = itemName(item) ?? (item === 0 ? "空" : isItemSlot(item) ? `#${item}` : "未返回");
      return <ItemIcon key={index} item={item} label={`${slot}：${name}`} size="var(--scoreboard-item-size)" trinket={index === 6} />;
    })}
  </div>;
}
