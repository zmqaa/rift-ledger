import { useId, useMemo, useRef, useState, type CSSProperties } from "react";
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
import { calculateOverview, metricValue, type OverviewMetric } from "../../domain/overviewStatistics";

export function formatKda(stats: Pick<PlayerStatistics, "zeroDeaths" | "kda">) {
  return stats.zeroDeaths ? "零死亡" : stats.kda?.toFixed(2) ?? "—";
}

type ChampionRow = {
  name: string;
  stats: PlayerStatistics;
  damageShare: number | null;
  damageTakenShare: number | null;
  damageConversion: number | null;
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

type RoleRow = {
  name: string;
  stats: PlayerStatistics;
  metrics: ReturnType<typeof calculateOverview>["total"]["metrics"];
};
type RoleMetric = {
  label: string;
  value: (row: RoleRow) => number | null;
  format: (value: number) => string;
  sampleGames?: (row: RoleRow) => number;
};
type RoleMetricGroup = { label: string; defaultColumn: number; metrics: readonly RoleMetric[] };
const roleNumber = new Intl.NumberFormat("zh-CN", { maximumFractionDigits: 1 });
const formatRoleNumber = (value: number) => roleNumber.format(value);

function roleMetric(key: OverviewMetric, label: string, percent = false): RoleMetric {
  return {
    label,
    value: ({ metrics }) => metricValue(metrics[key]),
    format: percent ? formatAverageShare : formatRoleNumber,
    sampleGames: ({ metrics }) => metrics[key]?.games ?? 0,
  };
}

const roleMetricGroups = [
  { label: "场次与胜负", defaultColumn: 3, metrics: [
    { label: "场次", value: ({ stats }) => stats.games, format: formatRoleNumber },
    { label: "胜场", value: ({ stats }) => stats.wins, format: formatRoleNumber },
    { label: "负场", value: ({ stats }) => stats.games - stats.wins, format: formatRoleNumber },
    { label: "胜率", value: ({ stats }) => stats.winRate, format: formatAverageShare },
  ] },
  { label: "输出与经济", defaultColumn: 0, metrics: [
    roleMetric("damage", "场均英雄伤害"),
    roleMetric("damageShare", "场均伤害占比", true),
    roleMetric("conversion", "伤害转换率", true),
    roleMetric("damageDealtToTurrets", "场均防御塔伤害"),
    roleMetric("gold", "场均经济"),
    roleMetric("goldShare", "场均经济占比", true),
  ] },
  { label: "承伤与控制", defaultColumn: 0, metrics: [
    roleMetric("damageTaken", "场均承受伤害"),
    roleMetric("damageTakenShare", "场均承伤占比", true),
    roleMetric("damageSelfMitigated", "场均自身减免伤害"),
    roleMetric("timeCCingOthers", "场均控制时长（秒）"),
    roleMetric("enemyChampionImmobilizations", "场均定身次数"),
  ] },
  { label: "治疗与护盾", defaultColumn: 2, metrics: [
    roleMetric("healing", "场均总治疗"),
    roleMetric("healingShare", "场均总治疗占比", true),
    roleMetric("teammateHealing", "场均队友治疗"),
    roleMetric("teammateHealingShare", "场均队友治疗占比", true),
    roleMetric("totalDamageShieldedOnTeammates", "场均队友护盾吸收"),
    roleMetric("totalDamageShieldedOnTeammatesShare", "场均队友护盾占比", true),
  ] },
] as const satisfies readonly RoleMetricGroup[];

export function RoleAnalysis({ record }: { record: LocalRecord }) {
  const tableId = useId();
  const [group, setGroup] = useState<RoleMetricGroup>(roleMetricGroups[0]);
  const [selection, setSelection] = useState<{ roleName: string; metric: RoleMetric } | null>(null);
  const [sort, setSort] = useState<{ metric: RoleMetric; direction: SortDirection } | null>(null);
  const roles = useMemo(() => Object.entries(championRoleLabels).map(([role, name]): RoleRow => {
    const matches = record.matches.filter((match) => hasChampionRole(match.champion, role));
    return { name, stats: calculateStatistics(matches), metrics: calculateOverview(matches, record.scoreboards).total.metrics };
  }), [record.matches, record.scoreboards]);
  const columns = group.metrics.map((metric) => {
    const values = roles.map(metric.value).filter((value) => value !== null);
    return { metric, values, min: Math.min(...values), max: Math.max(...values) };
  });
  const activeColumn = columns.find(({ metric }) => metric === selection?.metric) ?? columns[group.defaultColumn]!;
  const activeMetric = activeColumn.metric;
  const activeRole = roles.find(({ name }) => name === selection?.roleName)
    ?? roles.find((role) => activeMetric.value(role) === activeColumn.max) ?? roles[0];
  const activeValue = activeRole ? activeMetric.value(activeRole) : null;
  const rank = activeValue === null ? null : 1 + activeColumn.values.filter((value) => value > activeValue).length;
  const sampleGames = activeRole && activeMetric.sampleGames?.(activeRole);
  const ordered = sort ? [...roles].sort((a, b) =>
    compareTableValues(sort.metric.value(a), sort.metric.value(b), sort.direction)) : roles;

  return <div className="analysis-content role-analysis">
    <section className="panel role-heatmap" aria-label="职业指标热力表">
      <header className="role-heatmap-toolbar">
        <div className="role-heatmap-groups" role="group" aria-label="指标分组">
          {roleMetricGroups.map((item) => <Button key={item.label} type="button" size="sm"
            variant={item === group ? "outline" : "ghost"} aria-pressed={item === group}
            aria-controls={tableId} onClick={() => {
              if (item === group) return;
              setGroup(item);
              setSort(null);
            }}>{item.label}</Button>)}
        </div>
        <div className="role-heatmap-legend">列内数值 <span>低</span><i aria-hidden="true" /><span>高</span></div>
      </header>
      <div className="role-heatmap-scroll">
        <table id={tableId} className="role-heatmap-table" aria-label={group.label}>
          <thead><tr>
            <th scope="col">职业</th>
            {columns.map(({ metric }) => <SortHeading key={metric.label} label={metric.label}
              direction={sort?.metric === metric ? sort.direction : undefined} onSort={() => setSort({
                metric, direction: sort?.metric === metric && sort.direction === "descending" ? "ascending" : "descending",
              })} />)}
          </tr></thead>
          <tbody>{ordered.map((role) => <tr key={role.name}>
            <th scope="row" data-selected={role === activeRole}>{role.name}</th>
            {columns.map(({ metric, min, max }) => {
              const value = metric.value(role);
              const display = value === null ? "—" : metric.format(value);
              const heat = value === null || max === min ? 0 : (value - min) / (max - min);
              return <td key={metric.label}>
                <button className="role-heatmap-cell" type="button" data-missing={value === null}
                  aria-label={`${role.name} ${metric.label} ${value === null ? "暂无数据" : display}`}
                  aria-pressed={role === activeRole && metric === activeMetric}
                  style={{ "--role-heat": `${heat * 100}%` } as CSSProperties}
                  onClick={() => setSelection({ roleName: role.name, metric })}>{display}</button>
              </td>;
            })}
          </tr>)}</tbody>
        </table>
      </div>
      {activeRole && <div className="role-heatmap-detail" aria-live="polite" aria-atomic="true">
        <span><strong>{activeRole.name}</strong> · {activeMetric.label}</span>
        <strong className="role-heatmap-value">{activeValue === null ? "—" : activeMetric.format(activeValue)}</strong>
        {rank !== null && <span className="muted">第 {rank} / {activeColumn.values.length}</span>}
        <span className="muted">职业场次 {formatRoleNumber(activeRole.stats.games)}</span>
        {sampleGames !== undefined && <span className="muted">指标样本 {formatRoleNumber(sampleGames)} 场</span>}
      </div>}
    </section>
    <p className="role-analysis-note">多职业英雄计入各对应职业 · 场次不含重开 · 缺失数据以「—」表示</p>
  </div>;
}
