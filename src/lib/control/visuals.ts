import {
  DAY,
  date,
  minute,
  stamp,
  solve,
  workClock,
  wall,
  type Plan,
  type Period,
  type Span,
  type Job,
  type Row,
} from "./schedule";
import {
  type BoardData,
  type Snapshot,
  type Entry,
  liveRuns,
  initialProgramme,
  num,
  pp,
} from "./metrics";

export function buckets([a, b]: Span, period: Period) {
  const step =
    period === "Hour"
      ? 10
      : period === "Day"
        ? 60
        : Math.max(1, Math.ceil((b - a) / (31 * DAY))) * DAY;
  const withYear = date(a).slice(0, 4) !== date(b - 1).slice(0, 4);
  const label = (t: number) => date(t).slice(withYear ? 0 : 5);
  return Array.from({ length: Math.ceil((b - a) / step) }, (_, i) => {
    const start = a + i * step,
      end = Math.min(start + step, b);
    return {
      start,
      end,
      label:
        step < DAY
          ? stamp(start).slice(11)
          : label(start) + (step > DAY ? " – " + label(end - 1) : ""),
    };
  });
}
export function monthly(history: Snapshot[], span: Span) {
  const months = new Map<
    string,
    { last: Snapshot; count: number; frozen: number; delivered: number }
  >();
  for (const s of history) {
    const key = s.day.slice(0, 7);
    // A monthly snapshot always describes the whole month containing a selected day.
    if (
      minute(s.day) + DAY > span[1] ||
      key < date(span[0]).slice(0, 7) ||
      key > date(span[1] - 1).slice(0, 7)
    )
      continue;
    const prev = months.get(key);
    months.set(key, {
      last: prev && prev.last.day > s.day ? prev.last : s,
      count: (prev?.count ?? 0) + 1,
      frozen: (prev?.frozen ?? 0) + s.frozen,
      delivered: (prev?.delivered ?? 0) + s.delivered,
    });
  }
  return Array.from(months, ([month, s]) => ({
    month,
    ...s,
    ppc: pp(s.delivered, s.frozen),
  })).sort((a, b) => b.month.localeCompare(a.month));
}
export function projectBounds(
  data: BoardData,
  rows: Row[],
  forecast: Row[],
  now: number,
): Span {
  const dates = [
    data.history[0]?.day,
    data.history.at(-1)?.day,
    data.target,
    ...data.milestones.map((m) => m.due_date),
  ]
    .filter((s): s is string => !!s)
    .map(minute);
  const instants = [
    now,
    ...dates,
    ...(data.versions.length ? [wall(data.versions[0].published_at)] : []),
    ...(data.events.length ? [wall(data.events[0].recorded_at)] : []),
  ];
  return [
    Math.min(
      ...instants,
      ...rows.map((r) => r.begin),
      ...forecast.map((r) => r.begin),
    ),
    Math.max(
      ...instants,
      ...rows.map((r) => r.end),
      ...forecast.map((r) => r.end),
    ),
  ];
}

export function progressAt(data: BoardData, cutoff: number, archived?: Plan) {
  const plan =
    archived ??
    (data.revision
      ? data.plan
      : initialProgramme(data.tasks, data.links, data.calendar));
  const rows = solve(plan);
  const snap = data.history.findLast((s) => minute(s.day) + DAY <= cutoff);
  const events = data.events.filter((e) => wall(e.recorded_at) < cutoff);
  const sources = data.tasks.map((t) => ({
    ...t,
    actual_start: null,
    actual_finish: null,
    progress_pct: snap?.official[t.id] ?? 0,
  }));
  const runs = liveRuns(plan, events, sources);
  for (const row of rows) {
    const run = runs.get(row.job.id)!;
    if (run.progress >= 100 && run.finished === undefined) {
      // The last close confirms completion. Do not use a later actual date.
      run.finished = Math.min(row.end, cutoff);
      run.started = Math.min(run.finished, row.begin);
    }
  }
  return {
    rows,
    runs,
    forecast: solve(plan, runs, cutoff),
    plan,
    snap,
    events,
  };
}
export function productivity(
  plan: Plan,
  job: Job,
  events: Entry[],
  slots: ReturnType<typeof buckets>,
  now: number,
) {
  const clock = workClock(plan);
  const logs = events.filter((e) => e.activity === job.id);
  const start = logs.find((e) => e.kind === "start"),
    complete = logs.find((e) => e.kind === "complete");
  const begin = start ? wall(start.recorded_at) : minute(job.start);
  const finish = complete ? wall(complete.recorded_at) + 1 : now;
  const outputs = logs
    .filter((e) => e.kind === "output")
    .map((e) => ({ at: wall(e.recorded_at), qty: Number(e.qty) }));
  return slots.flatMap(({ start: a, end: b, label }) => {
    if (a > now) return [];
    const minutes = clock.between(
      job,
      Math.max(a, begin),
      Math.min(b, finish, now),
    );
    const qty = num(
      outputs.reduce(
        (n, e) => n + (e.at >= a && e.at < b && e.at <= now ? e.qty : 0),
        0,
      ),
    );
    if (!minutes && !qty) return [];
    return [
      {
        at: a,
        label,
        qty,
        minutes,
        value: minutes ? num((qty * 60) / minutes) : null,
      },
    ];
  });
}

export function delayImpact(
  plan: Plan,
  runs: ReturnType<typeof liveRuns>,
  forecast: Row[],
  now: number,
  id: string,
  delay: number,
) {
  const activity = plan.nodes.find((j) => j.id === id);
  const run = runs.get(id);
  if (!activity || activity.group || run?.finished !== undefined || delay <= 0)
    return null;
  const remaining =
    activity.remaining ??
    Math.max(
      1,
      Math.ceil((activity.duration * (100 - (run?.progress ?? 0))) / 100),
    );
  const nodes = plan.nodes.map((j) =>
    j.id === id ? { ...j, remaining: remaining + delay } : j,
  );
  const result = solve({ ...plan, nodes }, runs, now);
  const original = new Map(forecast.map((r) => [r.job.id, r.end]));
  const finish = (rows: Row[]) =>
    Math.max(...rows.filter((r) => !r.job.group).map((r) => r.end));
  return {
    result,
    finish: finish(result),
    delta: finish(result) - finish(forecast),
    shifted: result.filter(
      (r) => !r.job.group && r.job.id !== id && r.end > original.get(r.job.id)!,
    ),
  };
}
export function countdown(due: string, day: string) {
  const days = (minute(due) - minute(day)) / DAY;
  return days === 0
    ? "Today"
    : days < 0
      ? -days + "d overdue"
      : days + "d left";
}
