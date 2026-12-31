import { useRef, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "../../components/ui/button";
import { isMatchDay, matchDay } from "../../domain/matches";
import type { LocalRecord, Match } from "../../ipc/types";
import { calculateStatistics } from "../../domain/matchStatistics";
import { calculateOverview, metricValue } from "../../domain/overviewStatistics";
import { formatKda } from "./Statistics";
import { History } from "../history/History";
import { monthLayout, shiftMonth, weekdays } from "../../components/calendar/calendarDates";
import { MatchTrend } from "./MatchTrend";

const levels = ["0 场", "1–2 场", "3–5 场", "6 场及以上"];

function activityLevel(count: number) {
  if (count === 0) return 0;
  if (count <= 2) return 1;
  if (count <= 5) return 2;
  return 3;
}

type DayData = Pick<LocalRecord, "matches" | "scoreboards">;
const dayMetrics = [
  ["damage", "场均英雄伤害"], ["damageTaken", "场均承伤"], ["gold", "场均经济"],
  ["damagePerMinute", "分均英雄伤害"], ["healing", "场均治疗"],
] as const;

function DaySummary({ matches, scoreboards }: DayData) {
  const stats = calculateStatistics(matches);
  if (!stats.games) return <p className="muted">当日对局均为重开，不计入胜率和局内表现。</p>;
  const { total, averageMinutes, durationGames } = calculateOverview(matches, scoreboards);
  const average = [stats.averageKills, stats.averageDeaths, stats.averageAssists]
    .map(value => value.toFixed(1)).join(" / ");
  return <dl className="day-summary">
    <div><dt>胜率</dt><dd>{((stats.winRate ?? 0) * 100).toFixed(1)}%</dd></div>
    <div><dt>KDA</dt><dd>{formatKda(stats)}</dd></div>
    <div><dt>场均击杀 / 死亡 / 助攻</dt><dd>{average}</dd></div>
    <div><dt>场均时长</dt><dd>{averageMinutes === null ? "—" : averageMinutes.toFixed(1) + " 分钟"}{durationGames > 0 && durationGames < stats.games && <small>{durationGames}/{stats.games} 场</small>}</dd></div>
    {dayMetrics.map(([key, label]) => {
      const sample = total.metrics[key];
      const value = metricValue(sample);
      return <div key={key}><dt>{label}</dt>
        <dd>{value === null ? "—" : Math.round(value).toLocaleString("zh-CN")}
          {sample && sample.games < stats.games && <small>{sample.games}/{stats.games} 场</small>}
        </dd></div>;
    })}
  </dl>;
}

export function DateCalendar({ matches, scoreboards, startDate, endDate, select }:
  DayData & { startDate: string; endDate: string; select: (match: Match) => void }) {
  const summary = useRef<HTMLDivElement>(null);
  const days = new Map<string, Match[]>();
  for (const match of matches) {
    const day = matchDay(match);
    if (!isMatchDay(day)) continue;
    const entries = days.get(day) ?? [];
    entries.push(match);
    days.set(day, entries);
  }
  const dates = [...days.keys()].sort();
  const first = dates[0];
  const last = dates[dates.length - 1];
  const [month, setMonth] = useState(last?.slice(0, 7) ?? "");
  const [selected, setSelected] = useState(last ?? "");
  if (!first || !last) return <p className="analysis-empty">暂无可用于日历的对局日期。</p>;

  const firstMonth = first.slice(0, 7);
  const lastMonth = last.slice(0, 7);
  const { offset: weekdayOffset, days: dayCount } = monthLayout(month);
  const monthDates = dates.filter((date) => date.startsWith(month));
  const monthGames = monthDates.reduce((sum, date) => sum + (days.get(date)?.length ?? 0), 0);
  const selectedMatches = days.get(selected) ?? [];
  const wins = selectedMatches.filter((match) => match.outcome === "win").length;
  const losses = selectedMatches.filter((match) => match.outcome === "loss").length;
  const remakes = selectedMatches.length - wins - losses;

  function moveMonth(offset: number) {
    const next = shiftMonth(month, offset);
    setMonth(next);
    const nextDates = dates.filter((date) => date.startsWith(next));
    setSelected(nextDates[nextDates.length - 1] ?? "");
  }

  return <div className="analysis-content">
    <div className="calendar-overview">
      <section className="panel match-calendar" aria-labelledby="calendar-month">
        <div className="calendar-toolbar">
          <div>
            <h2 id="calendar-month" aria-live="polite">{month.slice(0, 4)} 年 {Number(month.slice(5))} 月</h2>
            <p className="muted">{monthGames} 场对局 · {monthDates.length} 个对局日</p>
          </div>
          <div className="calendar-nav">
            <Button variant="outline" size="icon" aria-label="上个月" disabled={month <= firstMonth} onClick={() => moveMonth(-1)}>
              <ChevronLeft size={14} aria-hidden="true" />
            </Button>
            <Button variant="outline" size="icon" aria-label="下个月" disabled={month >= lastMonth} onClick={() => moveMonth(1)}>
              <ChevronRight size={14} aria-hidden="true" />
            </Button>
          </div>
        </div>
        <div className="calendar-grid">
          {weekdays.map((day) => <span className="calendar-weekday" key={day}>周{day}</span>)}
          {Array.from({ length: weekdayOffset }, (_, index) => <span key={`pad-${index}`} aria-hidden />)}
          {Array.from({ length: dayCount }, (_, index) => {
            const day = index + 1;
            const date = `${month}-${String(day).padStart(2, "0")}`;
            const count = days.get(date)?.length ?? 0;
            const outside = Boolean((startDate && date < startDate) || (endDate && date > endDate));
            return <button key={date} className="calendar-day" data-level={activityLevel(count)}
              type="button" disabled={outside} aria-pressed={date === selected}
              aria-label={`${date} · ${outside ? "筛选范围外" : `${count} 场对局`}`}
              aria-controls="day-performance" onClick={() => {
                setSelected(date);
                requestAnimationFrame(() => summary.current?.scrollIntoView({ block: "nearest" }));
              }}>
              <span>{day}</span>{count > 0 && <small>{count} 场</small>}
            </button>;
          })}
        </div>
        <div className="calendar-legend muted" aria-label="颜色表示当日对局数">
          {levels.map((label, level) => <span key={label}><i data-level={level} aria-hidden />{label}</span>)}
        </div>
      </section>
      <MatchTrend days={days} bounds={[startDate || first, endDate || last]}
        month={month} dayCount={dayCount} startDate={startDate} endDate={endDate} />
    </div>
    <section className="calendar-detail" aria-labelledby="calendar-day-heading">
      <div ref={summary} id="day-performance" className="panel day-performance" aria-live="polite">
        <div className="calendar-day-heading">
          <h2 id="calendar-day-heading">{selected || "当日战绩"}</h2>
          {selectedMatches.length > 0 && <span>{selectedMatches.length} 场 · {wins} 胜 · {losses} 负{remakes > 0 && ` · ${remakes} 重开`}</span>}
        </div>
        {selectedMatches.length > 0
          ? <DaySummary matches={selectedMatches} scoreboards={scoreboards} />
          : <p className="muted">{selected ? "当日没有已加载的对局。" : "选择日期查看对局。"}</p>}
      </div>
      {selectedMatches.length > 0 && <History key={selected} title="当日对局" matches={selectedMatches} select={select} />}
    </section>
  </div>;
}
