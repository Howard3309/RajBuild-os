import { describe, it, expect } from "vitest";
import {
  buckets,
  countdown,
  delayImpact,
  monthly,
  productivity,
  progressAt,
  projectBounds,
} from "@/lib/control/visuals";
import {
  blank,
  DAY,
  minute,
  newJob,
  range,
  solve,
  date,
} from "@/lib/control/schedule";
import {
  liveRuns,
  type BoardData,
  type Entry,
  type Snapshot,
} from "@/lib/control/metrics";

const day = "2026-12-14",
  base = minute(day),
  at = base + 480;
const a = { ...newJob(day + "T08:00", "Formwork"), duration: 60, target: 50 };
const b = {
  ...newJob(day + "T08:00", "Pour"),
  duration: 60,
  links: [{ from: a.id, type: "FS" as const, lag: 0 }],
};
const plan = { ...blank(), nodes: [a, b] };
const event = (
  kind: Entry["kind"],
  time: number,
  qty: number | null = null,
): Entry => ({
  kind,
  recorded_at: new Date((at + time - 330) * 60000).toISOString(),
  activity: a.id,
  qty,
  day,
  id: crypto.randomUUID(),
  resource: null,
  sequence_no: time,
  note: "",
  reason: "",
  responsible: "",
  due: null,
  related: null,
  windows: null,
});
const close = (
  day: string,
  progress: number,
  frozen: number,
  delivered: number,
): Snapshot => ({
  day,
  progress,
  frozen,
  delivered,
  official: { [a.id]: progress },
  completed: 0,
  total: 2,
  revision: 1,
});
describe("visual project monitoring", () => {
  it("aligns time buckets, including the last partial bucket and year changes", () => {
    const hour = buckets([at, at + 60], "Hour");
    expect(hour).toHaveLength(6);
    expect(hour[1].label).toBe("08:10");
    expect(buckets([base, base + DAY], "Day")).toHaveLength(24);
    const full = buckets([base, base + 65 * DAY], "Project");
    expect(full.at(-1)?.end).toBe(base + 65 * DAY);
    expect(full[0].label).toContain("2026");
  });
  it("uses a stable project-wide range including earlier closes and later milestones", () => {
    const data = {
      history: [close("2026-11-01", 15, 1, 1)],
      events: [],
      versions: [],
      target: day,
      milestones: [{ due_date: "2027-01-31" }],
    } as unknown as BoardData;
    expect(projectBounds(data, solve(plan), solve(plan), at).map(date)).toEqual(
      ["2026-11-01", "2027-01-31"],
    );
  });
  it("preserves slack and never mutates the programme during a delay simulation", () => {
    const later = { ...b, start: day + "T10:00" };
    const p = { ...plan, nodes: [a, later] },
      runs = liveRuns(p, [], []),
      rows = solve(p, runs, at);
    expect(delayImpact(p, runs, rows, at, a.id, 30)).toMatchObject({
      shifted: [],
      delta: 0,
    });
    const hit = delayImpact(p, runs, rows, at, a.id, 90);
    expect(hit?.shifted.map((r) => r.job.id)).toEqual([b.id]);
    expect(hit?.delta).toBe(30);
    expect(a.remaining).toBeNull();
    expect(rows[1].end).toBe(at + 180);
  });
  it("reports a downstream change separately from the handover change", () => {
    const p = {
        ...plan,
        nodes: [a, b, newJob(day + "T08:00", "Parallel work")],
      },
      runs = liveRuns(p, [], []);
    const hit = delayImpact(p, runs, solve(p, runs, at), at, a.id, 60);
    expect(hit?.delta).toBe(0);
    expect(hit?.shifted).toHaveLength(1);
  });
  it("replays a prior revision without today's verified progress or completion", () => {
    const prior = { ...plan, nodes: [{ ...a, source: a.id }] };
    const data = {
      events: [
        event("start", 0),
        event("output", 45, 10),
        event("complete", 75),
      ],
      history: [close("2026-12-13", 25, 1, 1), close(day, 100, 1, 1)],
      tasks: [{ id: a.id, progress_pct: 100, actual_finish: day }],
      revision: 2,
      plan,
    } as unknown as BoardData;
    const then = progressAt(data, at + 60, prior);
    expect(then.rows).toHaveLength(1);
    expect(then.forecast[0].progress).toBe(25);
    expect(then.runs.get(a.id)?.finished).toBeUndefined();
    expect(progressAt(data, at + 90, prior).forecast[0].progress).toBe(100);
  });
  it("clips productivity to actual working time and keeps unrateable output visible", () => {
    const logs = [
      event("start", 30),
      event("output", 55, 10),
      event("output", 65, 8),
      event("output", 265, 12),
      event("complete", 320),
    ];
    const results = productivity(
      plan,
      a,
      logs,
      buckets([base, base + DAY], "Day"),
      at + 400,
    );
    expect(results[0]).toMatchObject({
      value: 20,
      label: "08:00",
      minutes: 30,
    });
    expect(results[1].value).toBe(8);
    expect(results.find((p) => p.label === "12:00")).toMatchObject({
      qty: 12,
      value: null,
    });
    expect(results.find((p) => p.label === "14:00")).toBeUndefined();
  });
  it("uses weighted monthly PPC and never includes a later close", () => {
    const history = [
      close("2026-12-11", 15, 3, 2),
      close("2026-12-31", 100, 15, 11),
      close("2026-11-30", 8, 0, 0),
      close("2026-12-01", 10, 1, 1),
    ];
    const list = monthly(history, range("Week", day, base, base + DAY));
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({
      ppc: "75%",
      last: { progress: 15 },
      count: 2,
    });
    expect(monthly(history, [base - 30 * DAY, base])[1].ppc).toBe("—");
  });
  it("counts calendar days through year rollover", () => {
    expect(countdown(day, day)).toBe("Today");
    expect(countdown("2026-12-13", day)).toBe("1d overdue");
    expect(countdown("2027-01-01", "2026-12-31")).toBe("1d left");
  });
});
