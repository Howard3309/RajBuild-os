import { expect, it, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { monitor, tracking } from "@/lib/monitoring";
import { daily, workCalendar, type LinkType } from "@/lib/work-calendar";
import { calculateScheduleProposal } from "@/lib/task-schedule";
import { Monitoring } from "@/app/(app)/projects/Monitoring";
vi.mock("@/app/(app)/projects/task-actions", () => ({
  saveMonitoring: vi.fn(),
}));
const day = (n: number) => "2027-01-" + String(n).padStart(2, "0");
const task = (id: string, a: number, b: number) => ({
  id,
  title: id,
  start_date: day(a),
  end_date: day(b),
  status: "planned",
  progress_pct: 0,
});
const link = (link_type: LinkType = "FS", lag_days = 0) => ({
  task_id: "b",
  depends_on_task_id: "a",
  link_type,
  lag_days,
});
const calendar = { weekdays: [1, 2, 3, 4, 5], holidays: [day(11)] };
const tasks = [task("a", 4, 8), task("b", 9, 10)];
const base = {
  version: 1,
  label: "Approved",
  calendar: daily,
  captured_at: day(4) + "T00:00Z",
  tasks,
  target_date: day(10),
};
it("skips weekends and holidays in forecasts and proposal previews", () => {
  const c = workCalendar(calendar);
  expect(c.date(c.start(day(9)))).toBe(day(12));
  expect(c.span(day(4), day(12))).toBe(6);
  expect(
    monitor([tasks[0], task("b", 12, 13)], [link()], day(4), calendar)?.finish,
  ).toBe(day(13));
  expect(
    calculateScheduleProposal(
      [tasks[0], task("b", 12, 13)],
      [link()],
      "a",
      day(12),
      "shift",
      calendar,
    ),
  ).toMatchObject({ ok: true, finishAfter: day(14) });
});
it.each([
  ["FS", 10],
  ["SS", 5],
  ["FF", 8],
  ["SF", 4],
] as const)("honours %s links with lag", (type, n) => {
  const m = monitor([tasks[0], task("b", 1, 2)], [link(type, 1)], day(1));
  expect(m?.rows[1].start).toBe(day(n));
});
it("finds the controlling chain, free and total float and rejects loops", () => {
  const m = monitor(
    [...tasks, task("c", 4, 5), task("d", 7, 7)],
    [link(), { task_id: "d", depends_on_task_id: "c" }],
    day(3),
  );
  expect(m?.critical).toBe(2);
  expect(m?.rows[2]).toMatchObject({ total: 4, free: 1 });
  expect(
    monitor(tasks, [link(), { task_id: "a", depends_on_task_id: "b" }], day(3)),
  ).toBeNull();
});
it("retains original duration weights through rescheduling and shows history from capture only", () => {
  const b = { ...base, captured_at: day(5) + "T00:00Z" };
  const curve = tracking(
    b,
    [{ ...task("a", 4, 20), progress_pct: 100 }, tasks[1], task("new", 2, 25)],
    [{ task_id: "a", observed_at: day(6) + "T12:00Z", progress_pct: 50 }],
    day(7),
  );
  expect(curve.current).toMatchObject({ planned: 57, actual: 71 });
  expect(curve.added).toBe(1);
  expect(curve.points[0].actual).toBeNull();
  expect(
    curve.points.find((p) => p.day === curve.current.day - 1)?.actual,
  ).toBe(36);
});
it("renders both tracking layers, links and the S-curve without manager controls", () => {
  const html = renderToStaticMarkup(
    createElement(Monitoring, {
      projectId: "id",
      tasks,
      links: [link()],
      calendar: daily,
      today: day(5),
      target: day(12),
      manager: false,
      owner: false,
      baselines: [base],
      events: [],
    }),
  );
  expect(html).toContain("marker-end");
  expect(html).toContain("S-curve");
  expect(html).toContain("Forecast handover");
  expect(html).not.toContain("Lock baseline");
});

it("extends a started finish-linked activity without moving its actual start", () => {
  const a = task("a", 4, 8);
  const b = {
    ...task("b", 4, 5),
    status: "in_progress",
    progress_pct: 50,
    actual_start: day(4),
  };
  const m = monitor(
    [a, b, task("c", 6, 6)],
    [link("FF", 1), { task_id: "c", depends_on_task_id: "b" }],
    day(4),
  );
  expect(m?.conflicts).toBe(0);
  expect(m?.rows[1]).toMatchObject({
    start: day(4),
    finish: day(9),
    critical: true,
  });
  expect(m?.finish).toBe(day(10));
});
