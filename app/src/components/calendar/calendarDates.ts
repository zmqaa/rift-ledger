export const weekdays = ["一", "二", "三", "四", "五", "六", "日"];

const leagueCalendar = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "Asia/Shanghai", year: "numeric", month: "2-digit", day: "2-digit",
});

export function leagueToday() {
  return leagueCalendar.format(new Date());
}

export function monthStart(month: string) {
  return new Date(`${month}-01T00:00:00Z`);
}

export function shiftMonth(month: string, offset: number) {
  const date = monthStart(month);
  date.setUTCMonth(date.getUTCMonth() + offset);
  return date.toISOString().slice(0, 7);
}

export function monthLayout(month: string) {
  const first = monthStart(month);
  const offset = (first.getUTCDay() + 6) % 7;
  first.setUTCMonth(first.getUTCMonth() + 1, 0);
  return { offset, days: first.getUTCDate() };
}
