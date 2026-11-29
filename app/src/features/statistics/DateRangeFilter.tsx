import { useId, useRef, useState } from "react";
import { monthStart, shiftMonth, weekdays } from "./calendarDates";

type DateRange = { start: string; end: string };
const emptyRange = { start: "", end: "" };

export function DateRangeFilter({ range, matchDates, onChange }:
  { range: DateRange; matchDates: string[]; onChange: (range: DateRange) => void }) {
  const id = useId();
  const panel = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const [draft, setDraft] = useState(range);
  const [month, setMonth] = useState(() => matchDates.at(-1)?.slice(0, 7) ?? new Date().toISOString().slice(0, 7));
  const hasRange = Boolean(range.start);
  const dates = new Set(matchDates);
  const first = monthStart(month);
  const offset = (first.getUTCDay() + 6) % 7;
  first.setUTCMonth(first.getUTCMonth() + 1, 0);

  function close() {
    panel.current?.hidePopover();
    trigger.current?.focus();
  }

  function select(date: string) {
    if (!draft.start || draft.end) {
      setDraft({ start: date, end: "" });
      return;
    }
    onChange(date < draft.start ? { start: date, end: draft.start } : { start: draft.start, end: date });
    close();
  }

  return <div className="range-filter">
    <button ref={trigger} type="button" className="range-trigger" popoverTarget={id}
      data-active={hasRange} aria-label={hasRange ? `对局日期，${range.start} 至 ${range.end}` : "对局日期，全部日期"}
      onClick={() => {
        setDraft(range);
        setMonth((range.start || matchDates.at(-1) || new Date().toISOString()).slice(0, 7));
        const rect = trigger.current?.getBoundingClientRect();
        if (rect && panel.current) {
          panel.current.style.setProperty("--range-top", `${rect.bottom + 8}px`);
          panel.current.style.setProperty("--range-right", `${document.documentElement.clientWidth - rect.right}px`);
        }
      }}>
      <span>{hasRange ? `${range.start} 至 ${range.end}` : "全部日期"}</span>
    </button>
    <div ref={panel} id={id} popover="auto" role="dialog" aria-label="筛选对局日期" className="range-popover">
      <div className="range-values" aria-live="polite">
        <span data-current={!draft.start || Boolean(draft.end)}>{draft.start || "开始日期"}</span>
        <span>至</span>
        <span data-current={Boolean(draft.start && !draft.end)}>{draft.end || "结束日期"}</span>
      </div>
      <div className="range-month">
        <button type="button" onClick={() => setMonth(shiftMonth(month, -1))}>上个月</button>
        <strong aria-live="polite">{month.slice(0, 4)} 年 {Number(month.slice(5))} 月</strong>
        <button type="button" onClick={() => setMonth(shiftMonth(month, 1))}>下个月</button>
      </div>
      <div className="range-days">
        {weekdays.map((day) => <span key={day} className="calendar-weekday">{day}</span>)}
        {Array.from({ length: offset }, (_, index) => <span key={`pad-${index}`} aria-hidden />)}
        {Array.from({ length: first.getUTCDate() }, (_, index) => {
          const day = index + 1;
          const date = `${month}-${String(day).padStart(2, "0")}`;
          return <button type="button" key={date} aria-label={dates.has(date) ? `${date}，有对局` : date}
            aria-pressed={date === draft.start || date === draft.end}
            data-in-range={date > draft.start && date < draft.end} data-has-matches={dates.has(date)}
            onClick={() => select(date)}>{day}</button>;
        })}
      </div>
      <div className="range-footer">
        <span className="muted">选中起止日期后自动应用</span>
        <button type="button" disabled={!hasRange && !draft.start} onClick={() => { onChange(emptyRange); close(); }}>清除</button>
      </div>
    </div>
  </div>;
}
