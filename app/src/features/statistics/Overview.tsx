import { useMemo, useState } from "react";
import { Activity, History, LayoutDashboard, Swords, X } from "lucide-react";
import { Button } from "../../components/ui/button";
import { ChampionPortrait } from "../../components/ui/ChampionPortrait";
import { championRoleLabels, hasChampionRole } from "../../components/ui/championRoles";
import { calculateStatistics } from "../../domain/matchStatistics";
import { calculateOverview, metricValue, type OverviewMetric } from "../../domain/overviewStatistics";
import type { LocalRecord, Match, PlayerStatistics } from "../../ipc/types";
import { formatKda } from "./Statistics";

const integer = new Intl.NumberFormat("zh-CN", { maximumFractionDigits: 0 });
const decimal = new Intl.NumberFormat("zh-CN", { maximumFractionDigits: 1 });
const percent = new Intl.NumberFormat("zh-CN", { style: "percent", maximumFractionDigits: 1 });

const metrics = {
  damage: { label: "场均英雄伤害", format: integer },
  damagePerMinute: { label: "分均英雄伤害", format: integer, note: "有伤害及有效时长的对局，总英雄伤害 ÷ 总分钟数" },
  conversion: { label: "伤害转换率", format: percent, note: "逐局计算队内英雄伤害占比 ÷ 队内经济占比，再取场均" },
  damageDealtToTurrets: { label: "场均防御塔伤害", format: integer },
  gold: { label: "场均经济", format: integer },
  damageTaken: { label: "场均承受伤害", format: integer },
  damageSelfMitigated: { label: "场均自身减免伤害", format: integer },
  timeCCingOthers: { label: "场均控制时长", format: decimal, unit: " 秒" },
  enemyChampionImmobilizations: { label: "场均定身次数", format: decimal, unit: " 次" },
} satisfies Partial<Record<OverviewMetric, { label: string; format: Intl.NumberFormat; note?: string; unit?: string }>>;

const groups = [
  { title: "输出与经济", icon: Swords, keys: ["damage", "damagePerMinute", "conversion", "damageDealtToTurrets", "gold"] },
  { title: "承伤与控制", icon: Activity, keys: ["damageTaken", "damageSelfMitigated", "timeCCingOthers", "enemyChampionImmobilizations"] },
] as const;

function formatMetric(key: keyof typeof metrics, value: number | null) {
  if (value === null) return "—";
  const metric = metrics[key];
  return metric.format.format(value) + ("unit" in metric ? metric.unit : "");
}

const inGameMetrics = [
  { key: "damage", label: "英雄伤害" },
  { key: "gold", label: "经济" },
  { key: "damageTaken", label: "承受伤害" },
  { key: "healing", label: "总治疗量" },
  { key: "teammateHealing", label: "队友治疗量" },
  { key: "totalDamageShieldedOnTeammates", label: "队友护盾吸收" },
] as const;

const overviewChampionLimit = 5;
type OverviewData = ReturnType<typeof calculateOverview>;

function mostCommonRole({ champions, games }: PlayerStatistics) {
  const [first, second] = Object.entries(championRoleLabels).map(([role, label]) => ({
    label,
    games: champions.reduce((count, usage) => count + (hasChampionRole(usage.name, role) ? usage.games : 0), 0),
  })).sort((a, b) => b.games - a.games);
  return first && first.games > games / 2 && first.games > (second?.games ?? 0) ? first.label : null;
}

function RecentResults({ matches, selectMatch }: { matches: Match[]; selectMatch: (match: Match) => void }) {
  const wins = matches.filter((match) => match.outcome === "win").length;
  return <section className="overview-recent" aria-labelledby="overview-recent-heading">
    <header className="overview-section-heading">
      <h3 id="overview-recent-heading"><History size={16} aria-hidden="true" />近 {matches.length} 场</h3>
      <span className="muted overview-caption">{wins} 胜 {matches.length - wins} 负 · 从旧到新</span>
    </header>
    <ol className="overview-results" aria-label="近期胜负，从旧到新">
      {matches.map((match) => {
        const { id, outcome, champion, playedOn, kills, deaths, assists } = match;
        const result = outcome === "win" ? "胜" : "负";
        const description = `${playedOn} · ${champion} · ${result} · ${kills}/${deaths}/${assists}`;
        return <li key={id} data-outcome={outcome}>
          <button type="button" title={description} aria-label={`查看对局，${description}`} onClick={() => selectMatch(match)}>
            <ChampionPortrait champion={champion} /><span>{result}</span>
          </button>
        </li>;
      })}
    </ol>
  </section>;
}

function PlayerSummary({ stats, data, champion, clearChampion, selectMatch }: {
  stats: PlayerStatistics;
  data: OverviewData;
  champion?: string;
  clearChampion: () => void;
  selectMatch: (match: Match) => void;
}) {
  const { averageMinutes, durationGames, recentMatches } = data;
  const role = champion ? null : mostCommonRole(stats);
  const average = [stats.averageKills, stats.averageDeaths, stats.averageAssists]
    .map((value) => decimal.format(value)).join(" / ");

  return <section className="panel overview-summary" aria-labelledby="overview-summary-heading">
    <header className="overview-section-heading">
      <div className="card-heading">
        <span className="section-icon">{champion
          ? <ChampionPortrait champion={champion} />
          : <LayoutDashboard size={19} aria-hidden="true" />}</span>
        <h2 id="overview-summary-heading">{champion ?? "玩家速览"}</h2>
      </div>
      {champion && <Button size="sm" variant="ghost" onClick={clearChampion}>
        <X size={15} aria-hidden="true" />查看全部英雄
      </Button>}
      {role && <span className="muted overview-caption">常用{role}类英雄</span>}
    </header>
    {stats.games > 0 ? <div className="overview-performance">
      <dl className="overview-score">
        <div>
          <dt>胜率</dt>
          <dd><strong>{stats.winRate === null ? "—" : percent.format(stats.winRate)}</strong>
            <span>{stats.wins} 胜 {stats.games - stats.wins} 负 · {stats.games} 场</span></dd>
        </div>
        <div>
          <dt>KDA</dt>
          <dd><strong>{formatKda(stats)}</strong><span>场均 {average}</span></dd>
        </div>
        <div>
          <dt>场均时长</dt>
          <dd><strong>{averageMinutes === null ? "—" : decimal.format(averageMinutes)}</strong>
            <span>{durationGames === 0 ? "暂无数据" : durationGames === stats.games ? "分钟" : `分钟 · ${durationGames} / ${stats.games} 场`}</span></dd>
        </div>
      </dl>
      <RecentResults matches={recentMatches} selectMatch={selectMatch} />
    </div> : <p className="muted">当前范围暂无有效对局。</p>}
  </section>;
}

function InGameStats({ data, busy, analyze, error }: {
  data: OverviewData;
  busy: boolean;
  analyze: () => void;
  error?: string;
}) {
  const { total, fivePlayerShares, canFillDetails } = data;
  const rows = inGameMetrics.map(({ key, label }) => {
    const amount = total.metrics[key];
    const share = total.metrics[`${key}Share`];
    return { key, label, amount, share, average: metricValue(amount), ratio: metricValue(share) };
  });
  const maxShare = Math.max(...rows.map(({ ratio }) => ratio ?? 0));
  const scale = fivePlayerShares ? Math.max(.4, Math.ceil(maxShare * 5) / 5) : 1;

  return <section className="panel overview-in-game" aria-labelledby="overview-in-game-heading">
    <header className="overview-section-heading">
      <h2 id="overview-in-game-heading"><Activity size={17} aria-hidden="true" />局内数据</h2>
      <span className="muted overview-caption">场均数值 · 队内占比</span>
    </header>
    <dl className="overview-contribution-list">{rows.map(({ key, label, amount, share, average, ratio }) => <div key={key}>
      <dt>{label}</dt>
      <dd className="overview-contribution-value">
        <strong>{average === null ? "—" : integer.format(average)}</strong>
        <span className="muted overview-caption">{amount ? `${amount.games} / ${total.games} 场` : "暂无数据"}</span>
      </dd>
      <dd className="overview-contribution-track" data-empty={ratio === null} aria-hidden="true">
        {ratio !== null && <span style={{ width: `${ratio / scale * 100}%` }} />}
        {fivePlayerShares && <i style={{ left: `${.2 / scale * 100}%` }} />}
      </dd>
      <dd className="overview-contribution-value">
        <strong>{ratio === null ? "—" : percent.format(ratio)}</strong>
        {share && share.games !== amount?.games && <span className="muted overview-caption">{share.games} / {total.games} 场</span>}
      </dd>
    </div>)}</dl>
    {rows.some(({ ratio }) => ratio !== null) &&
      <p className="overview-contribution-note muted" title="逐局计算本人占全队的比例，再取场均">
        占比刻度 0% 至 {percent.format(scale)}{fivePlayerShares && " · 竖线为五人均分（20%）"}
      </p>}
    {(canFillDetails || busy) && <Button className="overview-fill-details" variant="outline" size="sm" disabled={busy} onClick={analyze}>
      {busy ? "正在补充详情…" : "补充近期对局详情"}
    </Button>}
    {error && <p role="alert" className="notice error">{error}</p>}
  </section>;
}

function MostPlayedChampions({ stats, selected, select }: {
  stats: PlayerStatistics;
  selected?: string;
  select: (name: string | undefined) => void;
}) {
  const { champions, games } = stats;
  const leaders = champions.slice(0, overviewChampionLimit);
  const coverage = leaders.reduce((count, champion) => count + champion.games, 0);
  return <section className="panel overview-champions" aria-labelledby="overview-champions-heading">
    <header className="overview-section-heading">
      <h2 id="overview-champions-heading"><Swords size={17} aria-hidden="true" />常用英雄</h2>
      {leaders.length > 0 && <span className="muted overview-caption">
        {champions.length > leaders.length ? `前 ${leaders.length} 位占 ${percent.format(coverage / games)} 出场` : `共 ${champions.length} 位英雄`}
      </span>}
    </header>
    {leaders.length > 0 ? <ul className="overview-champion-list">
      {leaders.map(({ name, games: played, wins }) => <li key={name}>
        <button type="button" className="overview-champion-button" aria-pressed={selected === name}
          title={`${name} · ${wins} 胜 ${played - wins} 负`} onClick={() => select(selected === name ? undefined : name)}>
          <ChampionPortrait champion={name} />
          <span className="overview-champion-usage">
            <strong>{name}</strong>
            <span className="overview-contribution-track" aria-hidden="true"><span style={{ width: `${played / games * 100}%` }} /></span>
            <span className="muted overview-caption">{played} 场 · 占 {percent.format(played / games)} 出场</span>
          </span>
          <span className="overview-champion-rate"><strong>{percent.format(wins / played)}</strong><span className="muted overview-caption">胜率</span></span>
        </button>
      </li>)}
    </ul> : <p className="overview-chart-empty muted">当前范围暂无有效对局。</p>}
  </section>;
}

export function Overview({ record, recentMatchIds, analyze, busy, error, selectMatch }: {
  record: LocalRecord;
  recentMatchIds?: ReadonlySet<string>;
  analyze: () => void;
  busy: boolean;
  error?: string;
  selectMatch: (match: Match) => void;
}) {
  const [selectedChampion, setChampion] = useState<string>();
  const champion = record.statistics.champions.slice(0, overviewChampionLimit).some(({ name }) => name === selectedChampion)
    ? selectedChampion : undefined;
  const stats = useMemo(() => champion
    ? calculateStatistics(record.matches.filter((match) => match.champion === champion))
    : record.statistics, [record.matches, record.statistics, champion]);
  const data = useMemo(() => calculateOverview(record.matches, record.scoreboards, recentMatchIds, champion),
    [record.matches, record.scoreboards, recentMatchIds, champion]);
  const { total } = data;

  return <div className="analysis-content overview">
    <PlayerSummary stats={stats} data={data} champion={champion} clearChampion={() => setChampion(undefined)} selectMatch={selectMatch} />
    <div className="overview-charts">
      <MostPlayedChampions stats={record.statistics} selected={champion} select={setChampion} />
      <InGameStats data={data} busy={busy} analyze={analyze} error={error} />
    </div>
    <section className="panel overview-details" aria-labelledby="overview-details-heading">
      <header className="overview-section-heading"><h2 id="overview-details-heading">对局表现明细</h2></header>
      <div className="overview-metric-groups">
        {groups.map(({ title, icon: Icon, keys }) => <section className="panel overview-metric-group" key={title}>
          <h3><Icon size={17} aria-hidden="true" />{title}</h3>
          <dl>{keys.map((key) => {
            const metric = metrics[key];
            const sample = total.metrics[key];
            return <div className="overview-metric-row" key={key}>
              <dt title={"note" in metric ? metric.note : undefined}>{metric.label}</dt>
              <dd>
                <strong>{formatMetric(key, metricValue(sample))}</strong>
                <span className="muted">{sample ? `${sample.games} / ${total.games} 场` : "暂无数据"}</span>
              </dd>
            </div>;
          })}</dl>
        </section>)}
      </div>
    </section>
  </div>;
}
