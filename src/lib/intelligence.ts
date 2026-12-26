import { type Activity, monitor } from "./monitoring";
import { workCalendar, type Calendar } from "./work-calendar";
import { dayOf } from "./schedule";
import type { materialPlan } from "./site-planning";

export type Scope = {
  task_id: string;
  head_id: string;
  contractor_id: string | null;
  uom: string;
  planned_qty: number;
};
export type Review = { task_id: string; decision: string; quantity: number };
export function scores(
  scopes: Scope[],
  tasks: Activity[],
  reviews: Review[],
  today: string,
) {
  const byTask = new Map(tasks.map((t) => [t.id, t]));
  const records = new Map<
    string,
    {
      delivered: number;
      due: number;
      passed: number;
      failed: number;
      tasks: number;
    }
  >();
  const contractors = new Map<string, string>();
  for (const scope of scopes) {
    const id = scope.contractor_id,
      t = byTask.get(scope.task_id);
    if (!id || !t) continue;
    contractors.set(t.id, id);
    const record = records.get(id) ?? {
      delivered: 0,
      due: 0,
      passed: 0,
      failed: 0,
      tasks: 0,
    };
    record.tasks++;
    if (t.actual_finish || (t.end_date < today && t.status !== "completed")) {
      record.due++;
      if (t.actual_finish && t.actual_finish <= t.end_date) record.delivered++;
    }
    records.set(id, record);
  }
  for (const r of reviews) {
    const record = records.get(contractors.get(r.task_id) ?? "");
    if (!record) continue;
    if (r.decision === "verified") record.passed++;
    if (r.decision === "rejected") record.failed++;
  }
  return Array.from(records, ([id, r]) => {
    const decisions = r.passed + r.failed;
    const score =
      decisions && r.due
        ? Math.round((60 * r.delivered) / r.due + (40 * r.passed) / decisions)
        : null;
    return { id, ...r, decisions, score };
  }).sort((a, b) => (a.score ?? 101) - (b.score ?? 101));
}
export type Signal = {
  title: string;
  detail: string;
  severity: "warning" | "critical";
  link: string;
};
export function detectRisks(
  summary: ReturnType<typeof monitor>,
  today: string,
  calendar: Calendar,
  target: string | null,
  progress: { report: number; reportedOn: string; official: number } | null,
  materials: ReturnType<typeof materialPlan>,
) {
  const signals: Signal[] = [];
  const cal = workCalendar(calendar);
  if (summary && target && summary.finish > target)
    signals.push({
      title: "Handover at risk",
      detail:
        "Forecast " +
        summary.finish +
        " is " +
        (dayOf(summary.finish) - dayOf(target)) +
        " calendar days after target.",
      severity: "critical",
      link: "#monitoring",
    });
  for (const t of summary?.rows ?? []) {
    if (t.status === "completed") continue;
    const late = t.end_date < today,
      blocked = t.status === "blocked";
    const expected = Math.max(
      0,
      Math.min(
        100,
        Math.floor(
          (100 * (cal.start(today) - cal.start(t.start_date))) /
            cal.span(t.start_date, t.end_date),
        ),
      ),
    );
    if (
      late ||
      blocked ||
      t.finish > t.end_date ||
      expected - t.progress_pct >= 10
    )
      signals.push({
        title:
          t.title +
          (blocked ? " · Blocked" : late ? " · Overdue" : " · Delay risk"),
        detail:
          "Due " +
          t.end_date +
          " · Forecast " +
          t.finish +
          " · " +
          t.progress_pct +
          "% complete vs " +
          expected +
          "% expected by this morning · " +
          t.total +
          "d float",
        severity: blocked || late || t.critical ? "critical" : "warning",
        link: "#monitoring",
      });
  }
  if (progress && Math.abs(progress.report - progress.official) >= 10)
    signals.push({
      title: "Progress discrepancy",
      detail:
        "DPR on " +
        progress.reportedOn +
        " reported " +
        progress.report +
        "%. Current official project progress is " +
        progress.official +
        "%. Check reporting dates and scope before correcting.",
      severity: "warning",
      link: "/site?tab=daily",
    });
  for (const m of materials) {
    if (m.shortage > 0.0005)
      signals.push({
        title: "Shortage · " + m.item?.name,
        detail:
          Number(m.shortage.toFixed(3)) +
          " " +
          m.item?.unit +
          " short for " +
          m.task?.title +
          " by " +
          m.needed_on,
        severity:
          dayOf(m.needed_on) - dayOf(today) <= 7 ? "critical" : "warning",
        link: "/site?tab=resources",
      });
  }
  return signals.sort((a, b) => a.severity.localeCompare(b.severity));
}
export function stockGaps(
  rows: ReturnType<typeof materialPlan>,
  today: string,
) {
  return rows
    .filter((m) => m.shortage > 0.0005)
    .map((m) => ({ ...m, lead: dayOf(m.needed_on) - dayOf(today) }));
}
