import { dayOf, isoDay } from "./schedule";
import {
  workCalendar,
  separation,
  daily,
  type Calendar,
  type Edge,
} from "./work-calendar";
export type Activity = {
  id: string;
  title: string;
  parent_task_id?: string | null;
  start_date: string;
  end_date: string;
  progress_pct: number;
  status?: string;
  actual_start?: string | null;
  actual_finish?: string | null;
};
export type Baseline = {
  version: number;
  label: string;
  captured_at: string;
  tasks: Activity[];
  calendar: Calendar;
  target_date: string | null;
};
export type Observation = {
  task_id: string;
  progress_pct: number;
  observed_at: string;
};
function children(tasks: Activity[]) {
  const map = new Map<string, string[]>();
  for (const t of tasks)
    if (t.parent_task_id) {
      const group = map.get(t.parent_task_id) ?? [];
      group.push(t.id);
      map.set(t.parent_task_id, group);
    }
  return map;
}
export function monitor(
  tasks: Activity[],
  links: Edge[],
  today: string,
  calendar: Calendar = daily,
) {
  const cal = workCalendar(calendar),
    kids = children(tasks);
  const leaves = tasks.filter((t) => !kids.has(t.id));
  const now = cal.start(today);
  const nodes = new Map(
    leaves.map((t) => {
      const done = t.status === "completed";
      const duration = cal.span(t.start_date, t.end_date);
      const remaining = done
        ? 0
        : Math.max(1, Math.ceil((duration * (100 - t.progress_pct)) / 100));
      const start = t.actual_start
        ? cal.start(t.actual_start)
        : done
          ? cal.start(t.start_date)
          : Math.max(now, cal.start(t.start_date));
      const finish = done
        ? cal.end(t.actual_finish || t.end_date)
        : Math.max(now, start) + remaining - 1;
      return [
        t.id,
        {
          t,
          done,
          start,
          duration: Math.max(1, finish - start + 1),
          latest: 0,
          free: 0,
          incoming: 0,
          out: [] as { to: string; edge: Edge; kind: string }[],
        },
      ];
    }),
  );
  let conflicts = 0;
  for (const e of links) {
    for (const from of kids.get(e.depends_on_task_id) ?? [
      e.depends_on_task_id,
    ]) {
      for (const to of kids.get(e.task_id) ?? [e.task_id]) {
        const a = nodes.get(from),
          b = nodes.get(to);
        if (!a || !b) return null;
        a.out.push({
          to,
          edge: e,
          kind: e.link_type ?? "FS",
        });
        b.incoming++;
      }
    }
  }
  const queue = [...nodes.values()].filter((n) => !n.incoming);
  let last = -Infinity;
  for (const a of queue) {
    last = Math.max(last, a.start + a.duration - 1);
    for (const edge of a.out) {
      const b = nodes.get(edge.to)!;
      // A recorded start is fixed. Finish constraints can still extend
      // the remaining interval. Recompute offsets on the backward pass.
      const required = a.start + separation(edge.edge, a.duration, b.duration);
      if (b.start < required) {
        if (b.done) conflicts++;
        else if (!b.t.actual_start) b.start = required;
        else if (edge.kind.endsWith("F")) b.duration += required - b.start;
        else conflicts++;
      }
      if (!--b.incoming) queue.push(b);
    }
  }
  if (!queue.length || queue.length !== nodes.size) return null;
  for (let i = queue.length - 1; i >= 0; i--) {
    const a = queue[i];
    a.latest = last - a.duration + 1;
    a.free = a.latest - a.start;
    for (const { to, edge } of a.out) {
      const b = nodes.get(to)!;
      const gap = separation(edge, a.duration, b.duration);
      a.latest = Math.min(a.latest, b.latest - gap);
      a.free = Math.min(a.free, b.start - gap - a.start);
    }
  }
  const rows = [...nodes.values()].map((a) => ({
    ...a.t,
    start: a.t.actual_start || cal.date(a.start),
    finish: a.done
      ? a.t.actual_finish || a.t.end_date
      : cal.date(a.start + a.duration - 1),
    total: a.latest - a.start,
    free: a.free,
    critical: !a.done && a.latest === a.start,
    edges: a.out,
  }));
  const finish = rows.reduce((max, t) => (t.finish > max ? t.finish : max), "");
  const critical = rows.filter((t) => t.critical).length;
  const blocked = rows.filter((t) => t.status === "blocked").length;
  const overdue = rows.filter(
    (t) => t.status !== "completed" && t.end_date < today,
  ).length;
  const unknown = rows.filter(
    (t) => t.status === "completed" && !t.actual_finish,
  ).length;
  return { rows, finish, critical, blocked, overdue, unknown, conflicts };
}

export function tracking(
  b: Baseline,
  tasks: Activity[],
  events: Observation[],
  today: string,
  costWeights?: ReadonlyMap<string, number>,
) {
  const cal = workCalendar(b.calendar),
    parents = children(b.tasks),
    currentParents = children(tasks);
  const leaves = b.tasks.filter((t) => !parents.has(t.id));
  const weights = new Map(
    leaves.map((t) => [t.id, cal.span(t.start_date, t.end_date)]),
  );
  const current = new Map(tasks.map((t) => [t.id, t]));
  const added = tasks.filter(
    (t) => !currentParents.has(t.id) && !weights.has(t.id),
  ).length;
  const missing = leaves.filter(
    (t) => !current.has(t.id) || currentParents.has(t.id),
  ).length;
  const saved = Date.parse(b.captured_at);
  const first = dayOf(new Date(saved + 19800000).toISOString().slice(0, 10));
  const history = events
    .filter((e) => weights.has(e.task_id) && Date.parse(e.observed_at) > saved)
    .map((e) => ({
      ...e,
      day: Math.floor((Date.parse(e.observed_at) + 19800000) / 86400000),
    }))
    .sort((x, y) => x.day - y.day);
  const values = new Map(leaves.map((t) => [t.id, t.progress_pct]));
  let i = 0;
  const now = dayOf(today);
  const from = Math.min(first, now, ...leaves.map((t) => dayOf(t.start_date)));
  const to = Math.max(now, from + 1, ...leaves.map((t) => dayOf(t.end_date)));
  const samples = new Set([first, now, to, from]);
  for (let d = from; d <= to; d += Math.max(1, Math.ceil((to - from) / 120)))
    samples.add(d);
  const points = [...samples]
    .sort((a, b) => a - b)
    .map((day) => {
      while (i < history.length && history[i].day <= day) {
        const e = history[i++];
        values.set(e.task_id, e.progress_pct);
      }
      let weight = 0,
        planned = 0,
        actual = 0;
      const cutoff = cal.end(isoDay(day));
      for (const t of leaves) {
        const duration = weights.get(t.id)!;
        const w = costWeights?.get(t.id) ?? duration;
        weight += w;
        planned +=
          (Math.min(
            duration,
            Math.max(0, cutoff - cal.start(t.start_date) + 1),
          ) /
            duration) *
          100 *
          w;
        actual +=
          w *
          ((day === now ? current.get(t.id)?.progress_pct : undefined) ??
            values.get(t.id)!);
      }
      return {
        day,
        plannedValue: Math.round(planned / 100),
        earnedValue: day < first || day > now ? null : Math.round(actual / 100),
        planned: Math.round(planned / weight),
        actual: day < first || day > now ? null : Math.round(actual / weight),
      };
    });
  return {
    points,
    added,
    missing,
    current: points.find((p) => p.day === now)!,
  };
}
