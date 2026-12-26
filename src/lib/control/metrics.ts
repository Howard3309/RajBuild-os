import {
  type Plan,
  type Span,
  type Run,
  type Job,
  DAY,
  minute,
  date,
  stamp,
  wall,
  monday,
  solve,
  workClock,
  blank,
  newJob,
} from "./schedule";
import type { Calendar, Edge } from "../work-calendar";
import type { Activity } from "../monitoring";
export type EventKind =
  | "start"
  | "pause"
  | "resume"
  | "complete"
  | "output"
  | "in"
  | "out"
  | "on"
  | "off"
  | "idle"
  | "run"
  | "plan"
  | "freeze"
  | "ready"
  | "handover"
  | "constraint"
  | "delay"
  | "meeting"
  | "action"
  | "recovery"
  | "resolve";
export type Entry = {
  id: string;
  kind: EventKind;
  day: string;
  activity: string | null;
  resource: string | null;
  qty: number | null;
  note: string;
  responsible: string;
  reason: string;
  due: string | null;
  related: string | null;
  windows: Span[] | null;
  recorded_at: string;
  sequence_no: number;
};
export type Resource = {
  id: string;
  code: string;
  name: string;
  type: "worker" | "equipment";
  available: boolean;
};
export type Location = {
  id: string;
  tower: string;
  block: string;
  floor_name: string;
  unit_name: string;
};
export type Source = Activity & {
  location_id?: string;
  planned_qty?: number;
  uom?: string;
};
export type Snapshot = {
  day: string;
  revision: number;
  completed: number;
  total: number;
  progress: number;
  frozen: number;
  delivered: number;
  official: Record<string, number>;
};
export type BoardData = {
  id: string;
  company: string;
  name: string;
  target: string | null;
  calendar: Calendar;
  tasks: Source[];
  links: Edge[];
  events: Entry[];
  plan: Plan;
  revision: number;
  resources: Resource[];
  locations: Location[];
  milestones: {
    id: string;
    name: string;
    due_date: string | null;
    status: string;
  }[];
  shortages: string[];
  manager: boolean;
  hr: boolean;
  site: boolean;
  history: Snapshot[];
  versions: {
    revision: number;
    planned_finish: string;
    published_at: string;
  }[];
  closed: boolean;
};
export function initialProgramme(
  tasks: Source[],
  links: Edge[],
  calendar: Calendar,
) {
  const p = blank(calendar.weekdays, calendar.holidays),
    clock = workClock(p);
  const groups = new Set(tasks.map((t) => t.parent_task_id));
  function leaves(id: string, path = new Set<string>()): string[] {
    if (path.has(id) || path.size > 64)
      throw Error("Invalid project task hierarchy");
    if (!groups.has(id)) return [id];
    const next = new Set(path).add(id);
    return tasks
      .filter((t) => t.parent_task_id === id)
      .flatMap((t) => leaves(t.id, next));
  }
  const deps = new Map<string, Job["links"]>();
  for (const e of links)
    for (const to of leaves(e.task_id))
      for (const from of leaves(e.depends_on_task_id)) {
        const list = deps.get(to) ?? [];
        list.push({
          from,
          type: e.link_type ?? "FS",
          lag: (e.lag_days ?? 0) * 480,
        });
        deps.set(to, list);
      }
  p.nodes = tasks.map((t) => {
    const j = newJob(t.start_date + "T08:00", t.title, t.id);
    return {
      ...j,
      source: t.id,
      group: groups.has(t.id),
      parent: t.parent_task_id ?? null,
      duration: Math.max(
        1,
        clock.between(j, minute(t.start_date), minute(t.end_date) + DAY),
      ),
      links: deps.get(t.id) ?? [],
      target: Number(t.planned_qty ?? 0),
      unit: t.uom || j.unit,
      location: t.location_id ?? null,
    };
  });
  return p;
}
export function liveRuns(plan: Plan, events: Entry[], sources: Source[]) {
  const source = new Map(sources.map((t) => [t.id, t])),
    runs = new Map<string, Run & { quantity: number }>();
  for (const job of plan.nodes) {
    const t = job.source ? source.get(job.source) : undefined;
    runs.set(job.id, {
      progress: t?.progress_pct ?? 0,
      quantity: 0,
      state: "planned",
      ...(t?.actual_start
        ? { started: minute(t.actual_start + "T08:00") }
        : {}),
      ...(t?.actual_finish
        ? { finished: minute(t.actual_finish + "T17:00") }
        : {}),
    });
  }
  for (const e of events) {
    const r = runs.get(e.activity ?? "");
    if (!r) continue;
    if (e.kind === "start") r.started = wall(e.recorded_at);
    if (e.kind === "complete") r.finished = wall(e.recorded_at);
    if (["start", "pause", "resume", "complete"].includes(e.kind))
      r.state = e.kind;
    if (e.kind === "output") r.quantity += Number(e.qty);
  }
  for (const j of plan.nodes) {
    const r = runs.get(j.id)!;
    if (r.finished !== undefined) r.progress = 100;
    else if (j.target > 0)
      r.progress = Math.max(
        r.progress,
        Math.min(99, (r.quantity / j.target) * 100),
      );
  }
  return runs;
}
export const num = (n: number) => Number(n.toFixed(3));
export const pp = (n: number, d: number) =>
  d ? Math.round((n / d) * 100) + "%" : "—";
export const elapsed = (spans: Span[], a: number, b: number) =>
  spans.reduce(
    (n, [x, y]) => n + Math.max(0, Math.min(y, b) - Math.max(x, a)),
    0,
  );
export function workWindows(plan: Plan, job: Job, day: string) {
  const at = minute(day);
  return workClock(plan)
    .intervals(job, at)
    .map(([a, b]): Span => [a - at, b - at]);
}
export function commitments(entries: Entry[], now: number) {
  const goals = new Map<string, Entry>(),
    locks = new Set<string>(),
    logs = new Map<string, Entry[]>();
  for (const e of entries) {
    const key = e.day + e.activity;
    if (e.kind === "freeze") locks.add(e.day);
    if (e.kind === "plan") goals.set(key, e);
    if (e.kind === "output") {
      const items = logs.get(key) ?? [];
      items.push(e);
      logs.set(key, items);
    }
  }
  return Array.from(goals, ([key, e]) => {
    const slots = e.windows ?? [],
      base = minute(e.day),
      total = elapsed(slots, 0, DAY),
      used = elapsed(slots, 0, now - base);
    const outputs = logs.get(key) ?? [],
      done = num(outputs.reduce((n, r) => n + Number(r.qty), 0)),
      target = Number(e.qty);
    const expected = total ? (target * used) / total : 0,
      rate = used ? (done * 60) / used : 0;
    const required =
      total > used ? (Math.max(0, target - done) * 60) / (total - used) : null;
    return {
      entry: e,
      id: e.id,
      job: e.activity!,
      day: e.day,
      slots,
      locked: locks.has(monday(e.day)),
      done,
      target,
      total,
      used,
      expected,
      rate,
      required,
      forecast: used ? done + ((total - used) * rate) / 60 : null,
      delayed: used >= Math.min(total, 60) && done < expected * 0.9,
      outputs,
    };
  }).sort((a, b) => a.day.localeCompare(b.day));
}
export type Commitment = ReturnType<typeof commitments>[number];
export function hourly(c: Commitment, now: number) {
  const day = minute(c.day);
  const opening = Math.min(...c.slots.map((s) => s[0]));
  return Array.from({ length: 24 }, (_, i) => {
    const a = i * 60,
      b = a + 60,
      expected = (c.target * elapsed(c.slots, a, b)) / c.total;
    const actual = c.outputs
      .filter(
        (e) => wall(e.recorded_at) >= day + a && wall(e.recorded_at) < day + b,
      )
      .reduce((s, e) => s + Number(e.qty), 0);
    return { a, expected, actual, future: day + a > now, opening };
  }).filter((x) => x.expected > 0 || x.actual > 0);
}
export function weekStats(goals: Commitment[], week: string, now: number) {
  const end = date(minute(week) + 7 * DAY);
  const all = goals.filter((t) => t.day >= week && t.day < end);
  const locked = all.filter((t) => t.locked),
    met = locked.filter((t) => t.done >= t.target);
  const due = locked.filter(
    (t) => minute(t.day) + Math.max(...t.slots.map((p) => p[1])) <= now,
  );
  return {
    planned: all.length,
    count: locked.length,
    met: met.length,
    ppc: pp(met.length, locked.length),
    due: due.length,
    toDate: pp(due.filter((t) => t.done >= t.target).length, due.length),
  };
}
export function achievement(goals: Commitment[]) {
  return goals.length
    ? Math.round(
        (100 * goals.reduce((n, c) => n + Math.min(1, c.done / c.target), 0)) /
          goals.length,
      ) + "%"
    : "—";
}
export function resourceTime(
  events: Entry[],
  resource: string,
  start: number,
  end: number,
  now: number,
) {
  let active = 0,
    idle = 0;
  const logs = events.filter((e) => e.resource === resource);
  for (let i = 0; i < logs.length; i++) {
    const t = logs[i],
      a = Math.max(start, wall(t.recorded_at)),
      b = Math.min(end, now, logs[i + 1] ? wall(logs[i + 1].recorded_at) : now);
    if (b <= a) continue;
    if (t.kind === "idle") idle += b - a;
    if (["in", "on", "run"].includes(t.kind)) active += b - a;
  }
  return { active, idle, state: logs.at(-1)?.kind, last: logs.at(-1) };
}
export function solveHistory(plan: Plan, snapshot: Snapshot, entries: Entry[]) {
  const at = minute(snapshot.day) + DAY;
  const official = Object.entries(snapshot.official).map(
    ([id, progress_pct]) => ({
      id,
      progress_pct,
      title: "",
      start_date: "",
      end_date: "",
    }),
  );
  const runs = liveRuns(
    plan,
    entries.filter((e) => wall(e.recorded_at) < at),
    official,
  );
  // For linked tasks already completed before observation, suppress future remaining work.
  const before = solve(plan);
  for (const row of before) {
    const run = runs.get(row.job.id)!;
    if (run.progress === 100 && run.finished === undefined) {
      run.finished = Math.min(at, row.end);
      run.started = Math.min(run.finished, row.begin);
    }
  }
  return date(Math.max(...solve(plan, runs, at).map((t) => t.end)));
}
export const describe = (job: Job, locations: Location[]) => {
  const l = locations.find((l) => l.id === job.location);
  return l
    ? [l.tower, l.block, l.floor_name, l.unit_name].filter(Boolean).join(" / ")
    : "Unassigned";
};
export const pretty = (n: number) => stamp(n).replace("T", " ");
