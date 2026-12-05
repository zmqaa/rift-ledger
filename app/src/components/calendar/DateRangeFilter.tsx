import { type ReactNode, useId, useRef, useState } from "react";
import { CalendarDays, ChevronDown, ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "../ui/button";
import { leagueToday, monthLayout, shiftMonth, weekdays } from "./calendarDates";

type DateRange = { start: string; end: string };
const emptyRange = { start: "", end: "" };
const daySteps: Partial<Record<string, number>> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 };

function calendarMonth(date?: string) {
  const month = date?.slice(0, 7);
  return month && /^\d{4}-(0[1-9]|1[0-2])$/.test(month) ? month : leagueToday().slice(0, 7);
}

function focusCalendar(panel: HTMLDivElement) {
  const day = panel.querySelector<HTMLButtonElement>('.range-days [aria-pressed="true"]:not(:disabled)')
    ?? panel.querySelector<HTMLButtonElement>('.range-days [data-has-matches="true"]:not(:disabled)')
    ?? panel.querySelector<HTMLButtonElement>(".range-days button:not(:disabled)");
  day?.focus({ preventScroll: true });
}

function CalendarMonth({ month, setMonth, range, dates, min, max, onSelect }: {
  month: string;
  setMonth: (month: string) => void;
  range: DateRange;
  dates?: ReadonlySet<string>;
  min?: string;
  max?: string;
  onSelect: (date: string) => void;
}) {
  const { offset, days } = monthLayout(month);

  return <>
    <div className="range-month">
      <Button variant="ghost" size="icon" aria-label="上个月"
        disabled={month === "0001-01" || Boolean(min && month <= min.slice(0, 7))}
        onClick={() => setMonth(shiftMonth(month, -1))}>
        <ChevronLeft size={18} aria-hidden="true" />
      </Button>
      <strong aria-live="polite">{month.slice(0, 4)} 年 {Number(month.slice(5))} 月</strong>
      <Button variant="ghost" size="icon" aria-label="下个月"
        disabled={month === "9999-12" || Boolean(max && month >= max.slice(0, 7))}
        onClick={() => setMonth(shiftMonth(month, 1))}>
        <ChevronRight size={18} aria-hidden="true" />
      </Button>
    </div>
    <div className="range-days" onKeyDown={(event) => {
      const step = daySteps[event.key];
      if (step === undefined) return;
      const days = Array.from(event.currentTarget.querySelectorAll("button"));
      const current = days.findIndex((day) => day === document.activeElement);
      event.preventDefault();
      if (current >= 0) days[current + step]?.focus();
    }}>
      {weekdays.map((day) => <span key={day} className="calendar-weekday">{day}</span>)}
      {Array.from({ length: offset }, (_, index) => <span key={`pad-${index}`} aria-hidden="true" />)}
      {Array.from({ length: days }, (_, index) => {
        const day = index + 1;
        const date = `${month}-${String(day).padStart(2, "0")}`;
        const hasMatches = dates?.has(date);
        return <button type="button" key={date} aria-label={hasMatches ? `${date}，有对局` : date}
          disabled={Boolean((min && date < min) || (max && date > max))}
          aria-pressed={date === range.start || date === range.end}
          data-in-range={date > range.start && date < range.end} data-has-matches={hasMatches}
          onClick={() => onSelect(date)}>{day}</button>;
      })}
    </div>
  </>;
}

function CalendarFooter({ children, canClear, onClear }: { children?: ReactNode; canClear: boolean; onClear: () => void }) {
  return <div className="range-footer">
    {children}
    <Button variant="ghost" size="sm" disabled={!canClear} onClick={onClear}>清除</Button>
  </div>;
}

export function DateRangeFilter({ range, matchDates, onChange }:
  { range: DateRange; matchDates: string[]; onChange: (range: DateRange) => void }) {
  const id = useId();
  const panel = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const [draft, setDraft] = useState(range);
  const [month, setMonth] = useState(() => calendarMonth(range.start || matchDates.at(-1)));
  const hasRange = Boolean(range.start);
  const rangeLabel = hasRange ? `${range.start} 至 ${range.end}` : "全部日期";
  const dates = new Set(matchDates);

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
    <button ref={trigger} type="button" className="field-control range-trigger" popoverTarget={id} aria-haspopup="dialog"
      data-active={hasRange} aria-label={`对局日期，${rangeLabel}`} title={hasRange ? rangeLabel : undefined}
      onClick={() => {
        setDraft(range);
        setMonth(calendarMonth(range.start || matchDates.at(-1)));
      }}>
      <CalendarDays size={18} strokeWidth={1.8} aria-hidden="true" />
      <span>{rangeLabel}</span>
      <ChevronDown size={16} aria-hidden="true" className="range-chevron" />
    </button>
    <div ref={panel} id={id} popover="auto" role="dialog" aria-label="筛选对局日期"
      className="field-popover calendar-popover"
      onToggle={(event) => { if (event.newState === "open") focusCalendar(event.currentTarget); }}>
      <div className="range-values" aria-live="polite">
        <span data-current={!draft.start || Boolean(draft.end)}>{draft.start || "开始日期"}</span>
        <span>至</span>
        <span data-current={Boolean(draft.start && !draft.end)}>{draft.end || "结束日期"}</span>
      </div>
      <CalendarMonth month={month} setMonth={setMonth} range={draft} dates={dates} onSelect={select} />
      <CalendarFooter canClear={hasRange || Boolean(draft.start)} onClear={() => { onChange(emptyRange); close(); }}>
        <span className="muted">选中起止日期后自动应用</span>
      </CalendarFooter>
    </div>
  </div>;
}

export function DateField({ label, value, min, max, onChange }: {
  label: string; value: string; min?: string; max?: string; onChange: (value: string) => void;
}) {
  const id = useId();
  const panel = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const [month, setMonth] = useState(() => calendarMonth(value));

  function select(date: string) {
    onChange(date);
    panel.current?.hidePopover();
    trigger.current?.focus();
  }

  return <div className="form-field date-field">
    <label htmlFor={id} className="field-label">{label}</label>
    <div className="field-control field-shell date-input">
      <input id={id} type="date" value={value} min={min} max={max} onChange={(event) => onChange(event.target.value)} />
      <button ref={trigger} className="date-picker-trigger" type="button" popoverTarget={`${id}-calendar`}
        aria-label={`选择${label}`} aria-haspopup="dialog"
        onClick={() => {
          const date = value || leagueToday();
          setMonth(calendarMonth(min && date < min ? min : max && date > max ? max : date));
        }}>
        <CalendarDays size={18} aria-hidden="true" />
      </button>
    </div>
    <div ref={panel} id={`${id}-calendar`} popover="auto" role="dialog" aria-label={`选择${label}`}
      className="field-popover calendar-popover"
      onToggle={(event) => { if (event.newState === "open") focusCalendar(event.currentTarget); }}>
      <CalendarMonth month={month} setMonth={setMonth} range={{ start: value, end: "" }}
        min={min} max={max} onSelect={select} />
      <CalendarFooter canClear={Boolean(value)} onClear={() => select("")} />
    </div>
  </div>;
}
