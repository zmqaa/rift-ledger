export const weekdays = ["一", "二", "三", "四", "五", "六", "日"];

export function monthStart(month: string) {
  return new Date(`${month}-01T00:00:00Z`);
}

export function shiftMonth(month: string, offset: number) {
  const date = monthStart(month);
  date.setUTCMonth(date.getUTCMonth() + offset);
  return date.toISOString().slice(0, 7);
}
