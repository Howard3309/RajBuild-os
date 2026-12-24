export type TimelineRow = {
  id: string; name: string; start: string | null; end: string | null;
  status: string; progress: number | null; href?: string;
};

const DAY = 86400000;
export const dayOf = (date: string) => Date.parse(date + "T00:00:00Z") / DAY;
export const isoDay = (day: number) => new Date(day * DAY).toISOString().slice(0, 10);

export function indiaToday() {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit",
  }).format(new Date());
}

export function shortDate(date: string) {
  return new Date(dayOf(date) * DAY).toLocaleDateString("en-GB", {
    timeZone: "UTC", day: "numeric", month: "short", year: "2-digit",
  });
}

export function isOverdue(row: TimelineRow, today: string) {
  return row.status !== "completed" && !!row.end && row.end < today;
}

export function timeline(rows: TimelineRow[], today: string, zoom: number) {
  let first = Infinity;
  let last = -Infinity;
  for (const row of rows) {
    for (const date of [row.start, row.end]) {
      if (!date || !Number.isFinite(dayOf(date))) continue;
      first = Math.min(first, dayOf(date));
      last = Math.max(last, dayOf(date));
    }
  }
  if (first === Infinity) return null;
  const pad = Math.max(2, Math.ceil((last - first + 1) * 0.04));
  const origin = first - pad;
  const days = Math.max(7, last + pad - origin + 1);
  const pct = (day: number) => (day - origin) * 100 / days;
  const step = Math.ceil(days / (6 * zoom));
  const ticks = [];
  for (let day = origin; day < origin + days; day += step) {
    ticks.push({label: shortDate(isoDay(day)), left: pct(day)});
  }
  const now = pct(dayOf(today) + 0.5);
  return {
    ticks, today: now >= 0 && now <= 100 ? now : null,
    position(row: TimelineRow) {
      if (!row.start && !row.end) return null;
      const start = dayOf(row.start ?? row.end!);
      const end = dayOf(row.end ?? row.start!);
      if (!Number.isFinite(start + end) || end < start) return null;
      if (!row.start || !row.end) return {left:pct(start + 0.5),width:0};
      return {left:pct(start),width:(end - start + 1) * 100 / days};
    },
  };
}
