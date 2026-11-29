import { useState } from "react";
import { Button } from "../../components/ui/button";
import type { Match } from "../../ipc/types";
import { History } from "../history/History";
import { monthStart, shiftMonth, weekdays } from "./calendarDates";
import { MatchTrend } from "./MatchTrend";

const levels = ["0 场", "1–2 场", "3–5 场", "6 场及以上"];

function activityLevel(count: number) {
  if (count === 0) return 0;
  if (count <= 2) return 1;
  if (count <= 5) return 2;
  return 3;
}

export function DateCalendar({ matches, startDate, endDate, select }:
  { matches: Match[]; startDate: string; endDate: string; select: (match: Match) => void }) {
  const days = new Map<string, Match[]>();
  for (const match of matches) {
    const day = match.playedOn.slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !Number.isFinite(Date.parse(day))) continue;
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
  const lastOfMonth = monthStart(month);
  const weekdayOffset = (lastOfMonth.getUTCDay() + 6) % 7;
  lastOfMonth.setUTCMonth(lastOfMonth.getUTCMonth() + 1, 0);
  const dayCount = lastOfMonth.getUTCDate();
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
            <Button variant="outline" aria-label="上个月" disabled={month <= firstMonth} onClick={() => moveMonth(-1)}>上个月</Button>
            <Button variant="outline" aria-label="下个月" disabled={month >= lastMonth} onClick={() => moveMonth(1)}>下个月</Button>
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
              onClick={() => setSelected(date)}>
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
      <div className="calendar-day-heading">
        <h2 id="calendar-day-heading">{selected || "当日战绩"}</h2>
        {selectedMatches.length > 0 && <span className="muted">{wins} 胜 · {losses} 负{remakes > 0 && ` · ${remakes} 重开`}</span>}
      </div>
      {selectedMatches.length > 0
        ? <History key={selected} title="当日对局" matches={selectedMatches} hasMore={false} busy={false}
          error={null} loadMore={() => {}} retry={() => {}} cancel={() => {}} select={select} simulation={false} />
        : <p className="muted">{selected ? "当日没有已加载的对局。" : "选择日期查看对局。"}</p>}
    </section>
  </div>;
}
