import { useMemo, useState } from "react";
import { SelectMenu } from "../../components/ui/SelectMenu";
import { itemName } from "../history/ItemIcon";
import { hasMetric } from "../../domain/scoreboards";
import { groupAppearances, groupHeroItems, rate, summarizeAppearances, type GroupMatch, type GroupPlayer } from "./groupAnalysisData";

function number(value: number | null, digits = 0) {
  return value === null ? "—" : value.toLocaleString(undefined, { maximumFractionDigits: digits, minimumFractionDigits: digits });
}

function PlayerPairFields({ players, first, second, onFirstChange, onSecondChange }: {
  players: readonly GroupPlayer[];
  first?: string;
  second?: string;
  onFirstChange: (id: string) => void;
  onSecondChange: (id: string) => void;
}) {
  const options = players.map(({ id, riotId }) => ({ value: id, label: riotId }));
  return <>
    <SelectMenu label="玩家一" showLabel value={first ?? ""} options={options} onChange={onFirstChange} />
    <SelectMenu label="玩家二" showLabel value={second ?? ""} options={options.filter(({ value }) => value !== first)}
      onChange={onSecondChange} />
  </>;
}

function PerformanceTable({ players, appearances }: {
  players: readonly GroupPlayer[];
  appearances: ReturnType<typeof groupAppearances>;
}) {
  return <div className="table-scroll"><table className="data-table group-table">
    <thead><tr>{["玩家", "胜场 / 场次", "场均击杀 / 死亡 / 助攻", "KDA", "每分钟伤害", "队内累计伤害占比", "每分钟承伤", "每分钟金币"].map((label) =>
      <th scope="col" key={label}>{label}</th>)}</tr></thead>
    <tbody>{players.map(({ id, riotId }) => {
      const { result, kills, deaths, assists, kda, damage, share, taken, gold } =
        summarizeAppearances(appearances.filter((game) => game.id === id));
      return <tr key={id}><th scope="row">{riotId}</th>{result.games ? <>
        <td>{rate(result)}</td><td>{[kills, deaths, assists].map((value) => number(value, 1)).join(" / ")}</td>
        <td>{number(kda, 2)}</td><td>{number(damage)}</td>
        <td>{share === null ? "—" : `${number(share, 1)}%`}</td>
        <td>{number(taken)}</td><td>{number(gold)}</td>
      </> : <td colSpan={7}>—</td>}</tr>;
    })}</tbody>
  </table></div>;
}

export function GroupPerformance({ players, matches }: { players: GroupPlayer[]; matches: GroupMatch[] }) {
  const [outcome, setOutcome] = useState("");
  const [onlyTogether, setOnlyTogether] = useState(false);
  const [first, setFirst] = useState(players[0]?.id ?? "");
  const [second, setSecond] = useState(players[1]?.id ?? "");
  const a = players.find(({ id }) => id === first) ?? players[0];
  const b = players.find(({ id }) => id === second && id !== a?.id) ?? players.find(({ id }) => id !== a?.id);
  const all = useMemo(() => groupAppearances(matches), [matches]);
  const shared = matches.filter(({ teams }) => [...teams.values()].some((team) =>
    a && b && team.has(a.id) && team.has(b.id)));
  const split = [true, false].map((won) => {
    let higher = 0, lower = 0, equal = 0, damageA = 0, damageB = 0;
    for (const { teams } of shared) {
      const team = [...teams.values()].find((rows) => a && b && rows.has(a.id) && rows.has(b.id));
      const left = a && team?.get(a.id);
      const right = b && team?.get(b.id);
      if (!left || !right || left.won !== won || !hasMetric(left.damage) || !hasMetric(right.damage)) continue;
      damageA += left.damage;
      damageB += right.damage;
      if (left.damage > right.damage) higher++;
      else if (left.damage < right.damage) lower++;
      else equal++;
    }
    return { won, higher, lower, equal, damageA, damageB, games: higher + lower + equal };
  });
  return <>
    <div className="panel group-panel">
      <div className="group-toolbar">
        <h2>队内表现</h2>
        <div className="group-filters">
          <SelectMenu label="对局结果" showLabel value={outcome} onChange={setOutcome}
            options={[{ value: "", label: "全部结果" }, { value: "win", label: "只看胜局" }, { value: "loss", label: "只看败局" }]} />
          <label className="check-label"><input className="field-check" type="checkbox" checked={onlyTogether}
            onChange={(event) => setOnlyTogether(event.target.checked)} />只看有熟人同队</label>
        </div>
      </div>
      <PerformanceTable players={players} appearances={(onlyTogether
        ? groupAppearances(matches.map((match) => ({ ...match, teams: new Map([...match.teams].filter(([, team]) => team.size > 1)) })))
        : all).filter(({ row }) => !outcome || row.won === (outcome === "win"))} />
    </div>
    <div className="panel group-panel">
      <div className="group-toolbar"><h2>同场伤害对比</h2><div className="group-filters">
        <PlayerPairFields players={players} first={a?.id} second={b?.id} onFirstChange={setFirst} onSecondChange={setSecond} />
      </div></div>
      <p className="muted">只比较两人同队且均有伤害记录的对局。按胜局和败局分别统计。</p>
      <div className="table-scroll"><table className="data-table group-table">
        <thead><tr>{["对局结果", "同队场次", `${a?.name} 场均伤害`, `${b?.name} 场均伤害`, `${a?.name} 伤害较高`, `${b?.name} 伤害较高`, "持平"].map((label) =>
          <th scope="col" key={label}>{label}</th>)}</tr></thead>
        <tbody>{split.map(({ won, games, damageA, damageB, higher, lower, equal }) =>
          <tr key={String(won)}><th scope="row">{won ? "胜局" : "败局"}</th><td>{games}</td>
            <td>{number(games ? damageA / games : null)}</td><td>{number(games ? damageB / games : null)}</td>
            <td>{rate({ wins: higher, games })}</td><td>{rate({ wins: lower, games })}</td><td>{equal}</td></tr>)}</tbody>
      </table></div>
    </div>
  </>;
}

export function GroupHeroes({ players, matches }: { players: GroupPlayer[]; matches: GroupMatch[] }) {
  const [chosen, setChosen] = useState("暗夜猎手");
  const [showAll, setShowAll] = useState(false);
  const [first, setFirst] = useState(players[0]?.id ?? "");
  const [second, setSecond] = useState(players[1]?.id ?? "");
  const [pattern, setPattern] = useState("");
  const a = players.find(({ id }) => id === first) ?? players[0];
  const b = players.find(({ id }) => id === second && id !== a?.id) ?? players.find(({ id }) => id !== a?.id);
  const appearances = useMemo(() => groupAppearances(matches), [matches]);
  const heroes = useMemo(() => {
    const counts = new Map<string, number>();
    for (const { row } of appearances) counts.set(row.champion, (counts.get(row.champion) ?? 0) + 1);
    return [...counts].sort(([a, x], [b, y]) => y - x || a.localeCompare(b, "zh-CN"));
  }, [appearances]);
  const champion = heroes.find(([name]) => name === chosen)?.[0] ?? heroes[0]?.[0];
  const played = appearances.filter(({ row }) => row.champion === champion);
  const builds = players.map((player) => ({ player, items: groupHeroItems(played.filter(({ id }) => id === player.id)) }))
    .filter(({ items }) => items.games > 0);
  const totals = new Map<number, number>();
  const combos = new Map<string, number>();
  for (const { items } of builds) {
    for (const [id, count] of items.counts) totals.set(id, (totals.get(id) ?? 0) + count);
    for (const [key, count] of items.combinations) combos.set(key, (combos.get(key) ?? 0) + count);
  }
  const comparison = useMemo(() => {
    const left = new Map<string, typeof appearances>();
    const right = new Map<string, typeof appearances>();
    for (const game of appearances) {
      const list = game.id === a?.id ? left : game.id === b?.id ? right : null;
      if (!list) continue;
      const hero = game.row.champion;
      const existing = list.get(hero);
      if (existing) existing.push(game);
      else list.set(hero, [game]);
    }
    return [...left].flatMap(([name, leftGames]) => {
      const rightGames = right.get(name);
      if (leftGames.length < 5 || !rightGames || rightGames.length < 5) return [];
      const x = summarizeAppearances(leftGames);
      const y = summarizeAppearances(rightGames);
      const gap = x.result.wins / x.result.games - y.result.wins / y.result.games;
      let leftLeads = false;
      let rightLeads = false;
      if (x.damage !== null && y.damage !== null && x.kda !== null && y.kda !== null) {
        leftLeads = x.damage > y.damage && x.kda > y.kda;
        rightLeads = x.damage < y.damage && x.kda < y.kda;
      }
      return [{ name, x, y, gap, leftLeads, rightLeads }];
    }).sort((x, y) => Math.abs(y.gap) - Math.abs(x.gap));
  }, [appearances, a?.id, b?.id]);
  const comparedHeroes = comparison.filter(({ gap, leftLeads, rightLeads }) =>
    !pattern || (pattern === "left" ? leftLeads && gap < 0 : rightLeads && gap > 0));
  function buildTable<T>({ rows, label, name, count }: {
    rows: T[]; label: string; name: (value: T) => string; count: (index: number, value: T) => number;
  }) {
    return <div className="table-scroll"><table className="data-table group-table">
      <thead><tr><th scope="col">{label}</th>{builds.map(({ player, items }) =>
        <th scope="col" key={player.id}>{player.name}（{items.games} 场）</th>)}</tr></thead>
      <tbody>{rows.map((value) => <tr key={String(value)}><th scope="row">{name(value)}</th>
        {builds.map(({ player, items }, index) =>
          <td key={player.id}>{rate({ wins: count(index, value), games: items.games })}</td>)}</tr>)}</tbody>
    </table></div>;
  }
  return <>
    <div className="panel group-panel">
      <div className="group-toolbar"><h2>英雄战绩</h2><div className="group-filters">
        <SelectMenu label="英雄" showLabel value={champion ?? ""} disabled={!heroes.length} onChange={setChosen}
          options={heroes.length ? heroes.map(([name, games]) => ({ value: name, label: `${name}（${games} 场）` }))
            : [{ value: "", label: "暂无英雄" }]} />
      </div></div>
      <PerformanceTable players={players} appearances={played} />
    </div>
    {builds.length > 0 && <div className="panel group-panel">
      <div className="group-toolbar"><h2>结算装备占比</h2>
        <label className="check-label"><input className="field-check" type="checkbox" checked={showAll}
          onChange={(event) => setShowAll(event.target.checked)} />显示所有单件</label>
      </div>
      <p className="muted">只统计有装备数据的对局。同一装备在一局只计一次，搭配表示结算时同时持有。</p>
      {buildTable({
        rows: [...totals].sort(([, a], [, b]) => b - a).slice(0, showAll ? totals.size : 15).map(([id]) => id),
        label: "装备", name: (id) => itemName(id) ?? String(id), count: (index, id) => builds[index]?.items.counts.get(id) ?? 0,
      })}
      <h2>常见两件搭配</h2>
      {buildTable({
        rows: [...combos].sort(([, a], [, b]) => b - a).slice(0, 12).map(([key]) => key),
        label: "装备搭配", name: (key) => key.split("+").map((id) => itemName(Number(id)) ?? id).join(" + "),
        count: (index, key) => builds[index]?.items.combinations.get(key) ?? 0,
      })}
    </div>}
    <div className="panel group-panel">
      <h2>共同英雄横向对比</h2>
      <div className="group-filters">
        <PlayerPairFields players={players} first={a?.id} second={b?.id} onFirstChange={setFirst} onSecondChange={setSecond} />
        <SelectMenu label="筛选" showLabel value={pattern} onChange={setPattern} options={[
          { value: "", label: "全部共同英雄" },
          { value: "left", label: "玩家一伤害和 KDA 较高，胜率较低" },
          { value: "right", label: "玩家二伤害和 KDA 较高，胜率较低" },
        ]} />
      </div>
      <p className="muted">每人至少 5 场，按胜率差排序。指标按玩家一 / 玩家二排列。</p>
      {comparedHeroes.length ? <div className="table-scroll"><table className="data-table group-table">
        <thead><tr>{["英雄", "玩家一战绩", "玩家二战绩", "每分钟伤害", "KDA"].map((label) =>
          <th scope="col" key={label}>{label}</th>)}</tr></thead>
        <tbody>{comparedHeroes.map(({ name, x, y }) => <tr key={name}><th scope="row">{name}</th>
          <td>{rate(x.result)}</td><td>{rate(y.result)}</td>
          <td>{number(x.damage)} / {number(y.damage)}</td><td>{number(x.kda, 2)} / {number(y.kda, 2)}</td>
        </tr>)}</tbody>
      </table></div> : <p className="muted">当前范围没有符合条件的英雄。</p>}
    </div>
  </>;
}
