import { z } from "zod";

// Work in integer IST wall minutes. Only convert to/from UTC at the event boundary.
export const DAY = 1440;
export const minute = (iso: string) =>
  Math.floor(
    Date.parse(iso.slice(0, 16) + (iso.length === 10 ? "T00:00" : "") + "Z") /
      60000,
  );
export const wall = (event: string) =>
  Math.floor(Date.parse(event) / 60000) + 330;
export const stamp = (t: number) =>
  new Date(t * 60000).toISOString().slice(0, 16);
export const date = (t: number) => stamp(t).slice(0, 10);
export const hm = (m: number) =>
  [Math.floor(m / 60), m % 60].map((v) => String(v).padStart(2, "0")).join(":");
export function monday(day: string) {
  const d = minute(day);
  return date(d - ((new Date(d * 60000).getUTCDay() + 6) % 7) * DAY);
}
export const periods = [
  "Hour",
  "Day",
  "Week",
  "Month",
  "Quarter",
  "Project",
] as const;
export type Period = (typeof periods)[number];
export function range(
  mode: Period,
  focus: string,
  min: number,
  max: number,
): [number, number] {
  const t = minute(focus),
    d = minute(date(t));
  if (mode === "Hour") {
    const a = Math.floor(t / 60) * 60;
    return [a, a + 60];
  }
  if (mode === "Day") return [d, d + DAY];
  if (mode === "Week") {
    const a = minute(monday(date(t)));
    return [a, a + 7 * DAY];
  }
  if (mode === "Project")
    return [Math.floor(min / DAY) * DAY, (Math.floor(max / DAY) + 1) * DAY];
  const dt = new Date(d * 60000),
    m = mode === "Quarter" ? 3 : 1;
  const a = Date.UTC(
    dt.getUTCFullYear(),
    Math.floor(dt.getUTCMonth() / m) * m,
    1,
  );
  const end = new Date(a);
  end.setUTCMonth(end.getUTCMonth() + m);
  return [a / 60000, end.valueOf() / 60000];
}
const id = z.string().uuid(),
  time = z.iso
    .datetime({ local: true, precision: -1 })
    .refine((s) => s.length === 16 && s > "1900" && s < "2200");
const days = z.array(z.number().int().min(1).max(7)).min(1).max(7);
const holidays = z.array(z.iso.date()).max(730);
const link = z.object({
  from: id,
  type: z.enum(["FS", "SS", "FF", "SF"]),
  lag: z.number().int().min(-525600).max(525600),
});
export const constraints = [
  "As soon as possible",
  "Start no earlier",
  "Finish no earlier",
  "Start no later",
  "Finish no later",
  "Must start",
  "Must finish",
] as const;
const node = z.object({
  id,
  parent: id.nullable(),
  source: id.nullable(),
  group: z.boolean(),
  title: z.string().trim().min(1).max(180),
  start: time,
  duration: z.number().int().min(1).max(2000000),
  remaining: z.number().int().min(0).max(2000000).nullable(),
  rule: z.enum(constraints),
  boundary: time.nullable(),
  links: z.array(link).max(100),
  shift: z.string().max(50),
  resources: z.array(id).max(100),
  trade: z.string().max(60),
  location: id.nullable(),
  unit: z.string().trim().min(1).max(20),
  target: z.number().finite().min(0).max(1e11),
});
const shift = z.object({
  name: z.string().trim().min(1).max(50),
  days,
  windows: z
    .array(
      z.tuple([
        z.number().int().min(0).max(1439),
        z.number().int().min(1).max(2880),
      ]),
    )
    .min(1)
    .max(16),
});
export const schema = z.object({
  nodes: z.array(node).max(3000),
  shifts: z.array(shift).min(1).max(30),
  holidays,
  calendars: z
    .array(
      z.object({
        resource: id,
        days,
        off: holidays,
        shift: z.string().max(50),
      }),
    )
    .max(1500),
});
export type Plan = z.infer<typeof schema>;
export type Job = Plan["nodes"][number];
export type Link = Job["links"][number];
export type Span = [number, number];
export type Run = {
  started?: number;
  finished?: number;
  progress: number;
  state?: string;
};
export type Row = {
  job: Job;
  code: string;
  begin: number;
  end: number;
  progress: number;
  issues: string[];
  pre: Link[];
  depth: number;
};
export function blank(
  days = [1, 2, 3, 4, 5, 6],
  holidays: string[] = [],
): Plan {
  return {
    nodes: [],
    shifts: [
      {
        name: "Day",
        days,
        windows: [
          [480, 720],
          [780, 1020],
        ],
      },
    ],
    holidays,
    calendars: [],
  };
}
export function newJob(
  start: string,
  title: string,
  id = crypto.randomUUID() as string,
): Job {
  return {
    id,
    parent: null,
    source: null,
    group: false,
    title,
    start,
    duration: 480,
    remaining: null,
    rule: constraints[0],
    boundary: null,
    links: [],
    shift: "",
    resources: [],
    trade: "",
    location: null,
    unit: "units",
    target: 0,
  };
}
export function repeat(job: Job, unit: string, every: number, count: number) {
  if (
    !Number.isInteger(count) ||
    count < 1 ||
    count > 366 ||
    !Number.isInteger(every) ||
    every < 1 ||
    every > 365
  )
    throw Error("Choose 1–366 occurrences and a positive interval.");
  const start = minute(job.start);
  return Array.from({ length: count }, (_, i) => {
    if (!i) return job;
    const d = new Date(start * 60000);
    if (unit === "month") {
      const day = d.getUTCDate();
      d.setUTCDate(1);
      d.setUTCMonth(d.getUTCMonth() + i * every);
      d.setUTCDate(
        Math.min(
          day,
          new Date(
            Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0),
          ).getUTCDate(),
        ),
      );
    } else
      d.setTime(
        d.getTime() +
          i *
            every *
            (unit === "hour" ? 60 : unit === "week" ? 7 * DAY : DAY) *
            60000,
      );
    const t = d.getTime() / 60000;
    return {
      ...job,
      id: crypto.randomUUID(),
      source: null,
      start: stamp(t),
      boundary: job.boundary ? stamp(minute(job.boundary) + t - start) : null,
      title: job.title + " · " + (i + 1),
    };
  });
}
export function merge(spans: Span[]): Span[] {
  const out: Span[] = [];
  for (const [a, b] of spans.sort((x, y) => x[0] - y[0])) {
    if (a >= b) continue;
    const prev = out.at(-1);
    if (prev && a <= prev[1]) prev[1] = Math.max(prev[1], b);
    else out.push([a, b]);
  }
  return out;
}
export function workClock(plan: Plan) {
  const holidays = new Set(plan.holidays),
    shifts = new Map(plan.shifts.map((s) => [s.name, s]));
  if (shifts.size !== plan.shifts.length)
    throw Error("Use unique shift names.");
  for (const s of plan.shifts)
    for (const [a, b] of s.windows)
      if (b <= a || b - a > DAY)
        throw Error("Invalid work interval in " + s.name);
  const calendars = new Map(
    plan.calendars.map((c) => [c.resource, { ...c, off: new Set(c.off) }]),
  );
  const cache = new Map<string, Span[]>();
  function slots(day: number, which: string) {
    const key = day + ":" + which;
    if (cache.has(key)) return cache.get(key)!;
    const shift = shifts.get(which);
    if (which && !shift) throw Error("Missing shift " + which);
    const spans: Span[] = [];
    if (!holidays.has(date(day)))
      for (const s of shift ? [shift] : plan.shifts)
        for (const t of [day - DAY, day]) {
          if (
            holidays.has(date(t)) ||
            !s.days.includes(new Date(t * 60000).getUTCDay() || 7)
          )
            continue;
          for (const [a, b] of s.windows)
            spans.push([Math.max(day, t + a), Math.min(day + DAY, t + b)]);
        }
    const result = merge(spans);
    cache.set(key, result);
    return result;
  }
  function intervals(job: Job, day: number) {
    let pieces = slots(day, job.shift);
    for (const id of job.resources) {
      const cal = calendars.get(id);
      if (!cal) continue;
      if (
        cal.off.has(date(day)) ||
        !cal.days.includes(new Date(day * 60000).getUTCDay() || 7)
      )
        return [];
      if (cal.shift)
        pieces = merge(
          pieces.flatMap(([l, r]) =>
            slots(day, cal.shift).map(([a, b]): Span => [
              Math.max(a, l),
              Math.min(b, r),
            ]),
          ),
        );
    }
    return pieces;
  }
  // Half-open intervals keep touching tasks and breaks from double-counting a minute.
  function move(job: Job, at: number, amount: number) {
    const forward = amount >= 0;
    let day = Math.floor((at - (forward ? 0 : 1)) / DAY) * DAY,
      left = Math.abs(amount);
    for (let i = 0; i < 10958; i++, day += forward ? DAY : -DAY) {
      const work = intervals(job, day);
      for (const [a, b] of forward ? work : [...work].reverse()) {
        const cursor = forward ? Math.max(a, at) : Math.min(b, at);
        const space = forward ? b - cursor : cursor - a;
        if (space <= 0) continue;
        if (left <= space) return cursor + (forward ? left : -left);
        left -= space;
      }
    }
    throw Error(
      "No common working window within 30 years for " +
        job.title +
        ". Check shifts and resource days.",
    );
  }
  function between(job: Job, a: number, b: number) {
    let n = 0;
    for (let d = Math.floor(a / DAY) * DAY; d < b; d += DAY)
      for (const [l, r] of intervals(job, d))
        n += Math.max(0, Math.min(b, r) - Math.max(a, l));
    return n;
  }
  return { move, between, intervals };
}

export function solve(
  plan: Plan,
  runs = new Map<string, Run>(),
  now?: number,
): Row[] {
  const clock = workClock(plan),
    byId = new Map(plan.nodes.map((t) => [t.id, t]));
  if (byId.size !== plan.nodes.length) throw Error("Duplicate activity ID.");
  const children = new Map<string | null, Job[]>();
  for (const job of plan.nodes) {
    if (job.parent && !byId.get(job.parent)?.group)
      throw Error("Select an existing WBS group.");
    if (job.rule !== constraints[0] && !job.boundary)
      throw Error("Enter a constraint date and time for " + job.title);
    if (job.group && (job.resources.length || job.links.length))
      throw Error("Assign resources and links to individual activities.");
    const list = children.get(job.parent) ?? [];
    list.push(job);
    children.set(job.parent, list);
  }
  const ordered: { job: Job; code: string; depth: number }[] = [];
  function visit(parent: string | null, prefix: string, depth: number) {
    if (depth > 64) throw Error("Maximum WBS depth is 64.");
    (children.get(parent) ?? []).forEach((job, i) => {
      const code = prefix + (i + 1);
      ordered.push({ job, code, depth });
      visit(job.id, code + ".", depth + 1);
    });
  }
  visit(null, "", 0);
  if (ordered.length !== plan.nodes.length)
    throw Error("A group cannot belong to itself or its descendants.");
  const result = new Map<string, Row>(),
    waiting = new Map<string, number>(),
    out = new Map<string, string[]>(),
    queue: Job[] = [];
  for (const job of plan.nodes) {
    if (job.group) continue;
    if (!job.links.length) queue.push(job);
    waiting.set(job.id, job.links.length);
    for (const l of job.links) {
      if (!byId.has(l.from) || byId.get(l.from)?.group)
        throw Error("Select an activity as predecessor for " + job.title);
      const successors = out.get(l.from) ?? [];
      successors.push(job.id);
      out.set(l.from, successors);
    }
  }
  for (const job of queue) {
    const run = runs.get(job.id),
      progress = run?.finished !== undefined ? 100 : (run?.progress ?? 0);
    const issues: string[] = [];
    const original = minute(job.start),
      limit = job.boundary ? minute(job.boundary) : original;
    const remaining =
      now === undefined
        ? job.duration
        : (job.remaining ??
          Math.max(1, Math.ceil((job.duration * (100 - progress)) / 100)));
    let release = original;
    let earliestFinish = -Infinity;
    if (job.rule === "Start no earlier" || job.rule === "Must start")
      release = Math.max(release, limit);
    if (job.rule === "Finish no earlier" || job.rule === "Must finish")
      earliestFinish = limit;
    for (const l of job.links) {
      const prev = result.get(l.from)!;
      const point = l.type[0] === "S" ? prev.begin : prev.end;
      const bound = l.lag ? clock.move(job, point, l.lag) : point;
      if (l.type[1] === "S") release = Math.max(release, bound);
      else earliestFinish = Math.max(earliestFinish, bound);
    }
    if (earliestFinish !== -Infinity) {
      // Finish on a nonworking date moves to the first available minute after it.
      let implied = remaining
        ? clock.move(job, earliestFinish, -remaining)
        : earliestFinish;
      if (remaining && clock.move(job, implied, remaining) < earliestFinish)
        implied = clock.move(job, implied, 1);
      release = Math.max(release, implied);
    }
    const begin =
      run?.started ?? clock.move(job, Math.max(release, now ?? release), 0);
    const cursor = Math.max(begin, release, now ?? begin);
    const end =
      run?.finished ??
      (remaining ? clock.move(job, cursor, remaining) : cursor);
    if (begin < release && run?.started !== undefined && job.links.length)
      issues.push("Actual start precedes forecast release");
    if (end < earliestFinish) issues.push("Finish dependency conflict");
    if (
      (job.rule === "Must start" && begin !== limit) ||
      (job.rule === "Start no later" && begin > limit) ||
      (job.rule === "Must finish" && end !== limit) ||
      (job.rule === "Finish no later" && end > limit)
    )
      issues.push("Constraint conflict");
    result.set(job.id, {
      job,
      begin,
      end,
      progress,
      issues,
      code: "",
      depth: 0,
      pre: job.links,
    });
    for (const id of out.get(job.id) ?? []) {
      const n = waiting.get(id)! - 1;
      waiting.set(id, n);
      if (!n) queue.push(byId.get(id)!);
    }
  }
  if (result.size !== waiting.size)
    throw Error("Dependency loop. Change a predecessor.");
  for (const { job } of [...ordered].reverse()) {
    if (!job.group) continue;
    const rows = (children.get(job.id) ?? []).map((t) => result.get(t.id)!);
    const duration = (r: Row) => Math.max(1, r.end - r.begin);
    result.set(job.id, {
      job,
      begin: rows.length
        ? Math.min(...rows.map((t) => t.begin))
        : minute(job.start),
      end: rows.length
        ? Math.max(...rows.map((t) => t.end))
        : minute(job.start),
      progress: rows.length
        ? Math.round(
            rows.reduce((a, r) => a + duration(r) * r.progress, 0) /
              rows.reduce((a, r) => a + duration(r), 0),
          )
        : 0,
      issues: [],
      code: "",
      depth: 0,
      pre: [],
    });
  }
  const busy = new Map<string, Row[]>();
  for (const row of result.values())
    for (const id of row.job.resources) {
      const list = busy.get(id) ?? [];
      list.push(row);
      busy.set(id, list);
    }
  for (const list of busy.values()) {
    let latest: Row | undefined;
    for (const row of list.sort((a, b) => a.begin - b.begin)) {
      if (latest && row.begin < latest.end) {
        for (const t of [row, latest])
          if (!t.issues.includes("Resource overlap"))
            t.issues.push("Resource overlap");
      }
      if (!latest || row.end > latest.end) latest = row;
    }
  }
  return ordered.map(({ job, code, depth }) => ({
    ...result.get(job.id)!,
    code,
    depth,
  }));
}

export function downstream(rows: Row[], id: string) {
  const found = new Set([id]);
  const next = new Map<string, string[]>();
  for (const r of rows)
    for (const l of r.pre) {
      const ids = next.get(l.from) ?? [];
      ids.push(r.job.id);
      next.set(l.from, ids);
    }
  for (const t of found) for (const n of next.get(t) ?? []) found.add(n);
  return found;
}
