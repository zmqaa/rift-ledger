import { useMemo, useRef, useState } from "react";
import { Button } from "../../components/ui/button";
import { ChampionPortrait } from "../../components/ui/ChampionPortrait";
import { championRoleLabels, hasChampionRole } from "../../components/ui/championRoles";
import { compareTableValues, rowsPerPage, SortHeading, type SortDirection, TablePagination } from "../../components/ui/TableControls";
import type { LocalRecord, Match, PlayerStatistics } from "../../ipc/types";
import { History } from "../history/History";
import { emptyMatchFilters, MatchFilters, useFilteredMatches } from "../history/MatchFilters";
import { damageConversion, teamShare } from "../../domain/scoreboards";
import { completedMatches } from "../../domain/matches";
import { calculateStatistics } from "../../domain/matchStatistics";

export function formatKda(stats: Pick<PlayerStatistics, "zeroDeaths" | "kda">) {
  return stats.zeroDeaths ? "零死亡" : stats.kda?.toFixed(2) ?? "—";
}

type ChampionRow = {
  name: string;
  stats: PlayerStatistics;
  damageShare: number | null;
  damageTakenShare: number | null;
  damageConversion: number | null;
  conversionSample: number;
  damageTakenSample: number;
};
const formatAverageShare = (share: number | null) => share === null ? "—" : `${(share * 100).toFixed(1)}%`;
const championColumns = [
  { field: "name", label: "英雄", value: (row: ChampionRow) => row.name },
  { field: "games", label: "场次", value: (row: ChampionRow) => row.stats.games },
  { field: "wins", label: "胜场", value: (row: ChampionRow) => row.stats.wins },
  { field: "losses", label: "负场", value: (row: ChampionRow) => row.stats.games - row.stats.wins },
  { field: "winRate", label: "胜率", value: (row: ChampionRow) => row.stats.winRate },
  { field: "kda", label: "KDA", value: (row: ChampionRow) => row.stats.zeroDeaths ? Infinity : row.stats.kda },
  { field: "damageShare", label: "场均伤害占比", value: (row: ChampionRow) => row.damageShare },
  { field: "damageTakenShare", label: "场均承伤占比", value: (row: ChampionRow) => row.damageTakenShare },
  { field: "damageConversion", label: "伤害转换率", value: (row: ChampionRow) => row.damageConversion },
] as const;
type ChampionColumn = typeof championColumns[number];

function championRows(matches: Match[], scoreboards: LocalRecord["scoreboards"]): ChampionRow[] {
  const matchesByChampion = new Map<string, Match[]>();
  for (const match of matches) {
    const group = matchesByChampion.get(match.champion);
    if (group) group.push(match);
    else matchesByChampion.set(match.champion, [match]);
  }
  return [...matchesByChampion].map(([name, group]) => summarizeMatches(name, group, scoreboards));
}

function summarizeMatches(name: string, group: Match[], scoreboards: LocalRecord["scoreboards"]): ChampionRow {
  const damage = { sum: 0, games: 0 };
  const damageTaken = { sum: 0, games: 0 };
  const conversionRate = { sum: 0, games: 0 };
  for (const match of completedMatches(group)) {
    const rows = scoreboards?.[match.id] ?? [];
    const player = rows.find((row) => row.focus);
    if (!player) continue;
    const team = rows.filter((row) => row.team === player.team);
    const damageShare = teamShare(player, team, "damage");
    const damageTakenShare = teamShare(player, team, "damageTaken");
    const conversion = damageConversion(player, team, damageShare);
    for (const [share, aggregate] of [
      [damageShare, damage], [damageTakenShare, damageTaken], [conversion, conversionRate],
    ] as const) {
      if (share === null) continue;
      aggregate.sum += share;
      aggregate.games++;
    }
  }
  return {
    name,
    stats: calculateStatistics(group),
    damageShare: damage.games ? damage.sum / damage.games : null,
    damageTakenShare: damageTaken.games ? damageTaken.sum / damageTaken.games : null,
    damageConversion: conversionRate.games ? conversionRate.sum / conversionRate.games : null,
    conversionSample: conversionRate.games,
    damageTakenSample: damageTaken.games,
  };
}

export function ChampionAnalysis({ record, select }: { record: LocalRecord; select: (match: Match) => void }) {
  const [page, setPage] = useState(0);
  const [filterValues, setFilterValues] = useState(emptyMatchFilters);
  const filters = useRef<HTMLDivElement>(null);
  const [sort, setSort] = useState<{ column: ChampionColumn; direction: SortDirection }>({
    column: championColumns[1], direction: "descending",
  });
  const { filtering, filtered } = useFilteredMatches(record.matches, filterValues);
  const champions = useMemo(() => championRows(filtered, record.scoreboards), [filtered, record.scoreboards]);
  const ranked = useMemo(() => [...champions].sort((a, b) =>
    compareTableValues(sort.column.value(a), sort.column.value(b), sort.direction) ||
    a.name.localeCompare(b.name, "zh-CN")), [champions, sort]);
  const currentPage = Math.max(0, Math.min(page, Math.ceil(ranked.length / rowsPerPage) - 1));
  const start = currentPage * rowsPerPage;
  function changeFilters(values: typeof emptyMatchFilters) {
    setFilterValues(values);
    setPage(0);
  }

  return <div className="analysis-content champion-analysis">
    <History title="英雄对局" sortable showRoles matches={record.matches} select={select} />
    <section className="panel champion-summary" aria-labelledby="champion-summary-heading">
      <header className="history-header">
        <div className="section-label"><h2 id="champion-summary-heading">英雄使用统计</h2></div>
        <div className="history-summary">
          <span aria-live="polite">{filtering ? "符合 " : ""}{champions.length} 位英雄 · 场次不含重开</span>
          {filtering && <Button className="history-clear" variant="ghost" onClick={() => {
            changeFilters(emptyMatchFilters);
            filters.current?.querySelector("input")?.focus();
          }}>清除筛选</Button>}
        </div>
      </header>
      {record.matches.length > 0 && <MatchFilters label="筛选英雄使用统计" containerRef={filters} showRoles
        values={filterValues} onChange={changeFilters} />}
      {champions.length ? <div className="table-scroll history-table-scroll">
        <table className="data-table champion-summary-table" aria-labelledby="champion-summary-heading">
          <thead><tr>{championColumns.map((column) => <SortHeading key={column.field} label={column.label}
            direction={sort.column === column ? sort.direction : undefined} onSort={() => {
              setSort({ column, direction: sort.column === column && sort.direction === "ascending" ? "descending" : "ascending" });
              setPage(0);
            }} />)}</tr></thead>
          <tbody>{ranked.slice(start, start + rowsPerPage).map(({ name, stats, damageShare, damageTakenShare, damageConversion }) => <tr key={name}>
            <th scope="row"><span className="match-champion"><ChampionPortrait champion={name} /><span>{name}</span></span></th>
            <td>{stats.games}</td><td>{stats.wins}</td><td>{stats.games - stats.wins}</td>
            <td>{stats.winRate === null ? "—" : `${Math.round(stats.winRate * 100)}%`}</td>
            <td>{formatKda(stats)}</td>
            <td title="场均队内英雄伤害占比">{formatAverageShare(damageShare)}</td>
            <td title="场均队内承受伤害占比">{formatAverageShare(damageTakenShare)}</td>
            <td title="逐局计算队内伤害占比 ÷ 队内经济占比，再取场均">{formatAverageShare(damageConversion)}</td>
          </tr>)}</tbody>
        </table>
      </div> : <p className="history-message">{filtering ? "没有符合条件的英雄" : "暂无英雄使用数据。"}</p>}
      {champions.length > 0 && <footer className="history-footer">
        <TablePagination page={currentPage} total={champions.length} unit="位" onPage={setPage} />
      </footer>}
    </section>
  </div>;
}

const roleCharts = [
  { label: "有效场次", value: (row: ChampionRow) => row.stats.games, format: String, minimumScale: 1 },
  { label: "胜率", value: (row: ChampionRow) => row.stats.winRate, format: formatAverageShare, minimumScale: 1 },
  { label: "伤害转换率", value: (row: ChampionRow) => row.damageConversion, format: formatAverageShare, minimumScale: 1 },
  { label: "承受占比", value: (row: ChampionRow) => row.damageTakenShare, format: formatAverageShare, minimumScale: 1 },
];

export function RoleAnalysis({ record }: { record: LocalRecord }) {
  const roles = useMemo(() => Object.entries(championRoleLabels).map(([role, name]) =>
    summarizeMatches(name, record.matches.filter((match) => hasChampionRole(match.champion, role)), record.scoreboards),
  ), [record.matches, record.scoreboards]);

  return <div className="analysis-content">
    <div className="role-charts">
      {roleCharts.map(({ label, value, format, minimumScale }) => {
        const max = Math.max(minimumScale, ...roles.map((row) => value(row) ?? 0));
        return <section className="panel role-chart" key={label}>
          <h2>{label}</h2>
          <ul>{roles.map((row) => {
            const metric = value(row);
            return <li key={row.name}>
              <span>{row.name}</span>
              <div className="chart-bar" aria-hidden="true">
                <span style={{ width: `${(metric ?? 0) / max * 100}%` }} />
              </div>
              <strong>{metric === null ? "—" : format(metric)}</strong>
            </li>;
          })}</ul>
        </section>;
      })}
    </div>
    <section className="panel champion-summary champion-role-summary" aria-labelledby="champion-role-heading">
      <header className="history-header">
        <div className="section-label"><h2 id="champion-role-heading">职业明细</h2></div>
        <div className="history-summary">多职业英雄计入各对应职业</div>
      </header>
      <div className="table-scroll history-table-scroll">
        <table className="data-table champion-summary-table" aria-labelledby="champion-role-heading">
          <thead><tr>
            <th scope="col">职业</th><th scope="col">场次</th><th scope="col">胜 / 负</th><th scope="col">胜率</th>
            <th scope="col">场均伤害占比</th><th scope="col">场均承伤占比</th><th scope="col">承伤样本</th>
            <th scope="col">伤害转换率</th><th scope="col">伤转样本</th>
          </tr></thead>
          <tbody>{roles.map(({ name, stats, damageShare, damageTakenShare, damageConversion, conversionSample, damageTakenSample }) => <tr key={name}>
            <th scope="row">{name}</th><td>{stats.games}</td><td>{stats.wins} / {stats.games - stats.wins}</td>
            <td>{formatAverageShare(stats.winRate)}</td>
            <td>{formatAverageShare(damageShare)}</td><td>{formatAverageShare(damageTakenShare)}</td>
            <td>{damageTakenSample}</td><td>{formatAverageShare(damageConversion)}</td><td>{conversionSample}</td>
          </tr>)}</tbody>
        </table>
      </div>
    </section>
  </div>;
}
