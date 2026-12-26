import { dayOf, isoDay } from "./schedule";
export type Calendar = { weekdays: number[]; holidays: string[] };
export const daily: Calendar = {
  weekdays: [1, 2, 3, 4, 5, 6, 7],
  holidays: [],
};
export type LinkType = "FS" | "SS" | "FF" | "SF";
export type Edge = {
  task_id: string;
  depends_on_task_id: string;
  link_type?: LinkType;
  lag_days?: number;
};
export function workCalendar(c: Calendar = daily) {
  const week = new Set(c.weekdays);
  if (!week.size) throw Error("Choose working days");
  const works = (n: number) => week.has(((((n + 3) % 7) + 7) % 7) + 1);
  const holidays = [...new Set(c.holidays.map(dayOf))]
    .filter(works)
    .sort((a, b) => a - b);
  // Workday ordinals use inclusive starts and finishes. Invert with binary search
  // so long project ranges do not require allocating one object per day.
  function before(n: number) {
    const weeks = Math.floor(n / 7);
    let count = weeks * week.size;
    for (let i = weeks * 7; i < n; i++) if (works(i)) count++;
    for (const h of holidays) {
      if (h >= n) break;
      count--;
    }
    return count;
  }
  function date(index: number) {
    let lo = Math.floor(index / week.size) * 7,
      hi = lo + 14 + holidays.length * 7;
    while (lo < hi) {
      const mid = Math.floor((lo + hi) / 2);
      if (before(mid + 1) > index) hi = mid;
      else lo = mid + 1;
    }
    return isoDay(lo);
  }
  const start = (d: string) => before(dayOf(d));
  const end = (d: string) => before(dayOf(d) + 1) - 1;
  return {
    date,
    start,
    end,
    span: (a: string, b: string) => Math.max(1, end(b) - start(a) + 1),
  };
}
export function separation(e: Edge, a: number, b: number) {
  const type = e.link_type ?? "FS";
  return (
    (type === "FS" ? a : type === "FF" ? a - b : type === "SF" ? 1 - b : 0) +
    (e.lag_days ?? 0)
  );
}
