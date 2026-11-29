import { useId, useLayoutEffect, useRef, useState } from "react";
import { Button } from "../../components/ui/button";
import type { Match } from "../../ipc/types";
import { shiftMonth } from "./calendarDates";

type Scale = "day" | "month";

export function MatchTrend({ days, bounds, month, dayCount, startDate, endDate }: {
  days: ReadonlyMap<string, Match[]>;
  bounds: readonly [string, string];
  month: string;
  dayCount: number;
  startDate: string;
  endDate: string;
}) {
  const [scale, setScale] = useState<Scale>("day");
  const [hovered, setHovered] = useState<number | null>(null);
  const [width, setWidth] = useState(0);
  const gradient = useId();
  const plot = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const element = plot.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => {
      if (entry) setWidth(entry.contentRect.width);
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const buckets: { date: string; count: number }[] = [];
  if (scale === "day") {
    for (let day = 1; day <= dayCount; day++) {
      const date = `${month}-${String(day).padStart(2, "0")}`;
      if ((startDate && date < startDate) || (endDate && date > endDate)) continue;
      buckets.push({ date, count: days.get(date)?.length ?? 0 });
    }
  } else {
    const counts = new Map<string, number>();
    for (const [date, matches] of days) {
      const key = date.slice(0, 7);
      counts.set(key, (counts.get(key) ?? 0) + matches.length);
    }
    const first = bounds[0].slice(0, 7);
    const last = bounds[1].slice(0, 7);
    for (let date = first; date <= last; date = shiftMonth(date, 1)) {
      buckets.push({ date, count: counts.get(date) ?? 0 });
      if (date === last) break;
    }
  }

  const left = 42;
  const span = Math.max(1, width - left - 28);
  const top = 16;
  const bottom = 235;
  const peak = buckets.reduce((maximum, { count }) => Math.max(maximum, count), 0);
  const step = Math.max(1, Math.ceil(peak / 4));
  const points = buckets.map(({ date, count }, index) => ({
    date, count,
    x: left + span * (buckets.length === 1 ? 0.5 : index / (buckets.length - 1)),
    y: bottom - (bottom - top) * count / (4 * step),
  }));
  // Horizontal control tangents keep the curve within the values of each segment.
  const path = points.map(({ x, y }, index) => {
    const previous = points[index - 1];
    if (!previous) return `M ${x} ${y}`;
    const dx = (x - previous.x) / 3;
    return `C ${previous.x + dx} ${previous.y}, ${x - dx} ${y}, ${x} ${y}`;
  }).join(" ");
  const tickCount = Math.min(points.length, Math.max(2, Math.floor(span / 80) + 1));
  const active = hovered === null ? undefined : points[hovered];
  const singlePoint = points.length === 1 ? points[0] : undefined;
  const area = points.length > 1 ? `${path} L ${left + span} ${bottom} H ${left} Z` : "";

  return <section className="panel match-trend" aria-labelledby="match-trend-heading">
    <div className="calendar-toolbar">
      <div>
        <h2 id="match-trend-heading">对局趋势</h2>
        <p className="muted">{scale === "day" ? "日历当前月 · 每日对局数" : "所选日期范围 · 每月对局数"}</p>
      </div>
      <div className="calendar-nav" role="group" aria-label="统计尺度">
        {(["day", "month"] as const).map((option) =>
          <Button key={option} className="min-h-7 px-2.5 text-xs"
            variant={scale === option ? "default" : "outline"} aria-pressed={scale === option}
            onClick={() => { setScale(option); setHovered(null); }}>
            {option === "day" ? "日" : "月"}
          </Button>
        )}
      </div>
    </div>
    <div className="match-trend-plot" ref={plot}>
      {width > 0 && <svg width={width} height={266} role="img" aria-label={scale === "day" ? "每日对局数曲线" : "每月对局数曲线"}
        onPointerLeave={() => setHovered(null)}
        onPointerMove={(event) => {
          const x = event.clientX - event.currentTarget.getBoundingClientRect().left;
          const index = Math.round((x - left) / span * (points.length - 1));
          setHovered(Math.max(0, Math.min(points.length - 1, index)));
        }}>
        {Array.from({ length: 5 }, (_, index) => {
          const y = bottom - (bottom - top) * index / 4;
          return <g key={index}>
            <line x1={left} x2={left + span} y1={y} y2={y} className="match-trend-gridline" />
            <text x={left - 8} y={y} textAnchor="end" dominantBaseline="central">{index * step}</text>
          </g>;
        })}
        <defs>
          <linearGradient id={gradient} x2="0" y2="1">
            <stop stopColor="var(--accent)" stopOpacity=".26" />
            <stop offset="1" stopColor="var(--accent)" stopOpacity="0" />
          </linearGradient>
        </defs>
        {area && <path d={area} fill={`url(#${gradient})`} />}
        <path d={path} fill="none" stroke="var(--accent)" strokeWidth="2.5" />
        {singlePoint && <circle cx={singlePoint.x} cy={singlePoint.y} r="4" fill="var(--accent)" />}
        {Array.from({ length: tickCount }, (_, tick) => {
          const point = points[Math.round(tick * (points.length - 1) / Math.max(1, tickCount - 1))];
          return point && <text key={point.date} x={point.x} y={bottom + 22} textAnchor="middle">{scale === "day" ? point.date.slice(5) : point.date}</text>;
        })}
        {active && <g>
          <line x1={active.x} x2={active.x} y1={top} y2={bottom} stroke="var(--accent)" strokeDasharray="3 4" opacity=".55" />
          <circle cx={active.x} cy={active.y} r="4" fill="var(--accent)" />
        </g>}
      </svg>}
      {active && <div className="match-trend-tooltip">{active.date} · {active.count} 场</div>}
    </div>
  </section>;
}
