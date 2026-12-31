import { useMemo, useState } from "react";
import { SelectMenu } from "../../components/ui/SelectMenu";
import { averageAppearanceMetric, groupAppearances, rate, summarizeAppearances, type GroupMatch, type GroupPlayer } from "./groupAnalysisData";

const supportColumns = [
  { key: "healing", label: "场均总治疗", digits: 0 },
  { key: "teammateHealing", label: "场均队友治疗", digits: 0 },
  { key: "totalDamageShieldedOnTeammates", label: "场均队友护盾吸收", digits: 0 },
  { key: "damageDealtToTurrets", label: "场均塔伤", digits: 0 },
  { key: "timeCCingOthers", label: "场均控制时长（秒）", digits: 1 },
] as const;

function number(value: number | null, digits = 0) {
  return value === null ? "—" : value.toLocaleString(undefined, { maximumFractionDigits: digits, minimumFractionDigits: digits });
}

const durationBands = [
  { end: 10, label: "10 分钟以下" },
  { end: 15, label: "10–15 分钟" },
  { end: 20, label: "15–20 分钟" },
  { end: 25, label: "20–25 分钟" },
  { end: Infinity, label: "25 分钟及以上" },
] as const;

function DurationWinRates({ matches, onlyTogether }: { matches: readonly GroupMatch[]; onlyTogether: boolean }) {
  const bands = durationBands.map((band) => ({ ...band, wins: 0, games: 0 }));
  for (const { minutes, teams } of matches) {
    if (!Number.isFinite(minutes) || minutes <= 0) continue;
    const band = bands.find(({ end }) => minutes < end);
    if (!band) continue;
    for (const team of teams.values()) {
      if (onlyTogether && team.size < 2) continue;
      const row = team.values().next().value;
      if (!row) continue;
      band.games++;
      if (row.won) band.wins++;
    }
  }
  return <section className="panel group-panel group-performance-panel" aria-labelledby="group-duration-heading">
    <div className="group-performance-heading">
      <h2 id="group-duration-heading">对局时长与胜率</h2>
      <span className="muted">每场按入选玩家所在队伍各计一次。只统计有时长记录的对局，包含胜局和败局。</span>
    </div>
    {bands.some(({ games }) => games > 0) ? <ul className="group-duration-chart">
      {bands.map(({ label, wins, games }) => <li className="group-duration-row" key={label}>
        <span>{label}</span>
        <span className="group-duration-track" aria-hidden="true">
          <span className="group-duration-fill" style={{ width: `${games ? 100 * wins / games : 0}%` }} />
        </span>
        <span className="group-duration-value">{games ? rate({ wins, games }) : "无样本"}</span>
      </li>)}
    </ul> : <p className="muted">当前范围没有可用的对局时长记录。</p>}
  </section>;
}

function PerformanceTable({ players, appearances, showSupport }: {
  players: readonly GroupPlayer[];
  appearances: ReturnType<typeof groupAppearances>;
  showSupport: boolean;
}) {
  const columns = showSupport ? supportColumns.map(({ label }) => label)
    : ["场均击杀 / 死亡 / 助攻", "KDA", "每分钟伤害", "队内累计伤害占比", "每分钟承伤", "每分钟金币"];
  return <div className="table-scroll"><table className="data-table group-table">
    <thead><tr>{["玩家", "胜场 / 场次", ...columns].map((label) =>
      <th scope="col" key={label}>{label}</th>)}</tr></thead>
    <tbody>{players.map(({ id, riotId }) => {
      const played = appearances.filter((game) => game.id === id);
      if (showSupport) return <tr key={id}><th scope="row">{riotId}</th>
        <td>{rate({ games: played.length, wins: played.filter(({ row }) => row.won).length })}</td>
        {supportColumns.map(({ key, digits }) => <td key={key}>{number(averageAppearanceMetric(played, key), digits)}</td>)}
      </tr>;
      const { result, kills, deaths, assists, kda, damage, share, taken, gold } =
        summarizeAppearances(played);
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
  const [metrics, setMetrics] = useState("combat");
  const all = useMemo(() => groupAppearances(matches), [matches]);
  return <>
    <div className="panel group-panel group-performance-panel">
      <div className="group-toolbar">
        <div className="group-performance-heading">
          <h2>队内表现</h2>
          <span className="muted">各项按有记录的对局计算，— 表示没有记录。</span>
        </div>
        <div className="group-controls group-performance-controls" role="group" aria-label="队内表现筛选">
          <SelectMenu label="指标" value={metrics} onChange={setMetrics} options={[
            { value: "combat", label: "战斗与经济" },
            { value: "support", label: "支援与推塔" },
          ]} />
          <SelectMenu label="对局结果" value={outcome} onChange={setOutcome} active={Boolean(outcome)}
            options={[{ value: "", label: "全部结果" }, { value: "win", label: "只看胜局" }, { value: "loss", label: "只看败局" }]} />
          <label className="check-label"><input className="field-check" type="checkbox" checked={onlyTogether}
            onChange={(event) => setOnlyTogether(event.target.checked)} />只看有熟人同队</label>
        </div>
      </div>
      <PerformanceTable players={players} showSupport={metrics === "support"} appearances={(onlyTogether
        ? groupAppearances(matches.map((match) => ({ ...match, teams: new Map([...match.teams].filter(([, team]) => team.size > 1)) })))
        : all).filter(({ row }) => !outcome || row.won === (outcome === "win"))} />
    </div>
    <DurationWinRates matches={matches} onlyTogether={onlyTogether} />
  </>;
}
