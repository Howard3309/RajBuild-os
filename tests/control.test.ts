import { describe, it, expect } from "vitest";
import {
  blank,
  newJob,
  solve,
  workClock,
  stamp,
  date,
  minute,
  DAY,
  downstream,
  repeat,
  range,
  monday,
  wall,
  type Job,
  type Link,
} from "@/lib/control/schedule";
import {
  achievement,
  commitments,
  hourly,
  liveRuns,
  resourceTime,
  solveHistory,
  weekStats,
  workWindows,
  initialProgramme,
  type Entry,
} from "@/lib/control/metrics";
import { importRows, readExcel } from "@/lib/control/import";
const day = "2026-12-14",
  morning = day + "T08:00",
  base = minute(morning);
const job = (title: string, props: Partial<Job> = {}) => ({
  ...newJob(morning, title),
  ...props,
});
const plan = (...nodes: Job[]) => ({ ...blank(), nodes });
const link = (j: Job, type: Link["type"] = "FS", lag = 0) => [
  { from: j.id, type, lag },
];
describe("minute schedule", () => {
  it("excludes holidays, breaks and Sundays when moving in either direction", () => {
    const t = job("Pour");
    const c = workClock(blank(undefined, ["2026-12-15"]));
    expect(stamp(c.move(t, base, 241))).toBe(day + "T13:01");
    expect(stamp(c.move(t, base, 481))).toBe("2026-12-16T08:01");
    expect(stamp(c.move(t, base, -1))).toBe("2026-12-12T16:59");
    expect(c.between(t, base, c.move(t, base, 1400))).toBe(1400);
  });
  it("intersects overnight shifts with an individual worker's time off", () => {
    const id = crypto.randomUUID(),
      t = job("Crane", { shift: "Night", resources: [id] }),
      p = plan(t);
    p.shifts.push({ name: "Night", days: [1, 2], windows: [[1320, 1800]] });
    p.calendars.push({
      resource: id,
      shift: "Night",
      days: [1, 2, 3],
      off: ["2026-12-15"],
    });
    expect(workWindows(p, t, day)).toEqual([[1320, 1440]]);
    expect(workWindows(p, t, "2026-12-15")).toEqual([]);
    expect(stamp(solve(p)[0].end)).toBe("2026-12-16T06:00");
  });
  it("rolls up nested activities and identifies group and dependency cycles", () => {
    const a = job("Area", { group: true }),
      b = job("Floor", { group: true, parent: a.id }),
      c = job("Unit", { group: true, parent: b.id }),
      d = job("Pour", { parent: c.id });
    const rows = solve(plan(d, c, a, b));
    expect(rows[3].code).toBe("1.1.1.1");
    expect(rows[0].end).toBe(rows[3].end);
    expect(() => solve(plan({ ...a, parent: c.id }, b, c, d))).toThrow(
      /descendants/,
    );
    expect(() => solve(plan({ ...d, parent: null, links: link(d) }))).toThrow(
      /loop/,
    );
  });
  it.each([
    ["FS", -30, 90],
    ["SS", 15, 15],
    ["FF", 15, 105],
    ["SF", 60, 30],
  ] as const)("schedules %s with signed lag %i", (type, lag, start) => {
    const a = job("a", { duration: 120 }),
      b = job("b", { duration: 30, links: link(a, type, lag) });
    expect(solve(plan(b, a))[0].begin).toBe(base + start);
  });
  it("adjusts successor chains and reports hard constraints and resource overlap", () => {
    const id = crypto.randomUUID(),
      a = job("a", { duration: 60, resources: [id], remaining: 20 });
    const b = job("b", {
      links: link(a),
      duration: 30,
      rule: "Finish no later",
      boundary: day + "T09:30",
    });
    const c = job("c", { links: link(b) }),
      x = job("x", { resources: [id] });
    const p = plan(a, b, c, x),
      normal = solve(p),
      live = solve(
        p,
        new Map([[a.id, { started: base, progress: 10 }]]),
        base + 90,
      );
    expect(normal[0].issues).toContain("Resource overlap");
    expect(live[1].issues).toContain("Constraint conflict");
    expect(live[2].begin).toBe(base + 140);
    expect([...downstream(normal, a.id)]).toEqual([a.id, b.id, c.id]);
  });
  it("honours exact start and finish times", () => {
    const a = job("Lift", {
      duration: 30,
      rule: "Must finish",
      boundary: day + "T14:30",
    });
    const b = job("Inspect", { rule: "Must start", boundary: day + "T09:07" });
    expect(solve(plan(a, b)).map((r) => stamp(r.begin))).toEqual([
      day + "T14:00",
      day + "T09:07",
    ]);
  });
  it("materialises independent occurrences and clamps month ends", () => {
    const a = job("Check", { start: "2026-01-31T10:05" });
    expect(repeat(a, "month", 1, 3).map((x) => x.start)).toEqual([
      a.start,
      "2026-02-28T10:05",
      "2026-03-31T10:05",
    ]);
    for (const [unit, span] of [
      ["hour", 60],
      ["day", DAY],
      ["week", 7 * DAY],
    ] as const) {
      const all = repeat(a, unit, 2, 4);
      expect(new Set(all.map((j) => j.id)).size).toBe(4);
      expect(minute(all[3].start) - minute(a.start)).toBe(6 * span);
    }
  });
  it("aligns period boundaries to IST and Monday", () => {
    expect(wall("2026-12-14T02:30Z")).toBe(base);
    expect(monday("2026-12-20")).toBe(day);
    for (const [period, len] of [
      ["Hour", 60],
      ["Day", DAY],
      ["Week", 7 * DAY],
      ["Month", 31 * DAY],
      ["Quarter", 92 * DAY],
      ["Project", DAY],
    ] as const) {
      const [a, b] = range(period, morning, base, base + 20);
      expect(b - a).toBe(len);
    }
  });
  it("seeds dated activities, preserving physical scope and working lag", () => {
    const a = job("Form"),
      b = job("Pour");
    const p = initialProgramme(
      [a, b].map((j) => ({
        id: j.id,
        title: j.title,
        start_date: day,
        end_date: day,
        progress_pct: 0,
        planned_qty: 4,
        uom: "m3",
      })),
      [
        {
          task_id: b.id,
          depends_on_task_id: a.id,
          link_type: "FS",
          lag_days: 1,
        },
      ],
      blank().shifts.map((s) => ({ weekdays: s.days, holidays: [] }))[0],
    );
    expect(p.nodes[1]).toMatchObject({
      duration: 480,
      source: b.id,
      target: 4,
      unit: "m3",
    });
    expect(date(solve(p)[1].begin)).toBe("2026-12-16");
  });
});
describe("production and review", () => {
  const a = job("Pour", { target: 80 }),
    p = plan(a);
  const event = (
    kind: Entry["kind"],
    offset: number,
    props: Partial<Entry> = {},
  ): Entry => ({
    id: crypto.randomUUID(),
    activity: a.id,
    kind,
    day,
    resource: null,
    qty: null,
    responsible: "",
    reason: "",
    note: "",
    due: null,
    related: null,
    windows: null,
    sequence_no: offset,
    recorded_at: new Date((base - 330 + offset) * 60000).toISOString(),
    ...props,
  });
  const target = event("plan", 0, { qty: 80, windows: workWindows(p, a, day) });
  it("uses shift minutes for hourly output, break-adjusted pace, alerts and EOD forecast", () => {
    const [c] = commitments(
      [target, event("output", 30, { qty: 20 })],
      base + 270,
    );
    expect(c).toMatchObject({
      used: 240,
      expected: 40,
      rate: 5,
      required: 15,
      delayed: true,
      forecast: 40,
    });
    expect(hourly(c, base + 270)).toHaveLength(8);
    expect(hourly(c, base + 270)[0]).toMatchObject({
      expected: 10,
      actual: 20,
    });
  });
  it("separates frozen PPC from partial achievement and previous weeks", () => {
    const events = [
      target,
      { ...target, qty: 40 },
      event("output", 90, { qty: 20 }),
      { ...target, day: "2026-12-15" },
      event("output", DAY + 5, { day: "2026-12-15", qty: 90 }),
    ];
    const at = base + 2 * DAY;
    expect(weekStats(commitments(events, at), day, at).ppc).toBe("—");
    const c = commitments([...events, event("freeze", 1)], at);
    expect(weekStats(c, day, at)).toMatchObject({
      count: 2,
      met: 1,
      ppc: "50%",
      toDate: "50%",
    });
    expect(weekStats(c, "2026-12-07", at).count).toBe(0);
    expect(achievement(c)).toBe("75%");
  });
  it("clips active and idle periods at report boundaries", () => {
    const res = crypto.randomUUID();
    const entries = (["on", "idle", "run", "off"] as const).map((k, i) =>
      event(k, 30 * i, { resource: res }),
    );
    expect(
      resourceTime(entries, res, base + 10, base + 80, base + 100),
    ).toMatchObject({ active: 40, idle: 30, state: "off" });
  });
  it("records actuals and excludes future completions when replaying a daily close", () => {
    const entries = [
      event("start", 7),
      event("output", 15, { qty: 20 }),
      event("pause", 30),
      event("resume", 90),
      event("complete", 2 * DAY),
    ];
    const r = liveRuns(p, entries, []).get(a.id)!;
    expect(r).toMatchObject({
      started: base + 7,
      finished: base + 2 * DAY,
      progress: 100,
    });
    expect(
      solveHistory(
        p,
        {
          day,
          revision: 1,
          progress: 0,
          frozen: 0,
          delivered: 0,
          completed: 0,
          total: 1,
          official: {},
        },
        entries,
      ),
    ).toBe("2026-12-15");
  });
});
it("loads actual XLSX cells and rejects unresolved import links", async () => {
  const { default: Excel } = await import("exceljs");
  const book = new Excel.Workbook(),
    sheet = book.addWorksheet();
  sheet.addRow(["ID", "Task", "Parent", "Start", "Minutes", "Predecessors"]);
  sheet.addRow(["A", "Tower", "", morning, 1]);
  sheet.addRow(["B", "Pour", "A", new Date(morning + "Z"), 120]);
  sheet.addRow(["C", "Check", "A", morning, 30, "B:FS:-15"]);
  const p = await readExcel(await book.xlsx.writeBuffer(), blank());
  expect(solve(p)[2]).toMatchObject({ code: "1.2", begin: base + 105 });
  expect(() =>
    importRows([
      {
        key: "X",
        title: "Missing",
        parent: "",
        minutes: 1,
        start: morning,
        pre: "Z",
      },
    ]),
  ).toThrow(/Missing/);
});
