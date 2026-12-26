import Link from "next/link";
import { ExecutionPortfolio } from "./ExecutionPortfolio";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { allOptions } from "@/lib/pagination";
import { monitor } from "@/lib/monitoring";
import { dayOf } from "@/lib/schedule";

function grouped<T extends { project_id: string }>(all: T[]) {
  const result = new Map<string, T[]>();
  for (const row of all) {
    const group = result.get(row.project_id) ?? [];
    group.push(row);
    result.set(row.project_id, group);
  }
  return result;
}
export async function ScheduleHealth({
  projects,
  company,
  today,
}: {
  company: string;
  today: string;
  projects: { id: string; name: string; targetEndDate: string | null }[];
}) {
  const db = await createSupabaseServerClient();
  const [tasks, links, calendars] = await Promise.all([
    allOptions((a, b) =>
      db
        .from("project_tasks")
        .select(
          "project_id,id,title,parent_task_id,start_date,end_date,status,progress_pct,actual_start,actual_finish",
          { count: "exact" },
        )
        .eq("company_id", company)
        .order("id")
        .range(a, b),
    ),
    allOptions((a, b) =>
      db
        .from("task_dependencies")
        .select("project_id,task_id,depends_on_task_id,link_type,lag_days", {
          count: "exact",
        })
        .eq("company_id", company)
        .order("task_id")
        .order("depends_on_task_id")
        .range(a, b),
    ),
    allOptions((a, b) =>
      db
        .from("schedule_calendars")
        .select("project_id,weekdays,holidays", { count: "exact" })
        .eq("company_id", company)
        .order("project_id")
        .range(a, b),
    ),
  ]);
  const byTask = grouped(tasks),
    byLink = grouped(links),
    byCal = grouped(calendars);
  const rows = projects
    .map((p) => {
      const data = byTask.get(p.id) ?? [];
      const m = monitor(
        data,
        byLink.get(p.id) ?? [],
        today,
        byCal.get(p.id)?.[0],
      );
      const delta =
        m && p.targetEndDate ? dayOf(m.finish) - dayOf(p.targetEndDate) : null;
      const risk = !m
        ? data.length
          ? "Check links"
          : "No tasks"
        : m.conflicts || m.unknown
          ? "Check dates"
          : delta !== null && delta > 0
            ? "Late"
            : m.blocked || m.overdue
              ? "At risk"
              : delta === null
                ? "No target"
                : m.rows.every((r) => r.status === "completed")
                  ? "Complete"
                  : "On track";
      return { p, m, delta, risk };
    })
    .sort((a, b) => (b.delta ?? -Infinity) - (a.delta ?? -Infinity));
  return (
    <>
      <ExecutionPortfolio projects={rows.map(({p,m,risk})=>({...p,forecast:m?.finish??null,risk}))} company={company} />
    <section className="mb-6 overflow-hidden rounded-lg border border-line bg-white">
      <h2 className="px-5 pt-4 text-lg font-semibold">Schedule health</h2>
      <p className="px-5 pb-3 text-xs text-ink-soft">
        Forecast assumes blocked work can resume. Variance uses calendar days
        from the current target.
      </p>
      <div className="overflow-auto">
        <table className="w-full whitespace-nowrap text-left text-sm">
          <thead className="bg-surface">
            <tr>
              {[
                "Project",
                "Health",
                "Target",
                "Forecast",
                "Variance",
                "Critical",
                "Blocked",
                "Overdue",
              ].map((h) => (
                <th className="px-4 py-3" key={h}>
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map(({ p, m, delta, risk }) => (
              <tr key={p.id} className="border-t border-line">
                <td className="px-4 py-3">
                  <Link
                    className="font-semibold underline"
                    href={"/projects/" + p.id + "#monitoring"}
                  >
                    {p.name}
                  </Link>
                </td>
                <td
                  className={
                    "px-4 py-3 font-semibold " +
                    (risk === "Late"
                      ? "text-crit"
                      : ["On track", "Complete"].includes(risk)
                        ? "text-ok"
                        : "text-warn")
                  }
                >
                  {risk}
                </td>
                {[
                  p.targetEndDate,
                  m?.finish,
                  delta === null ? null : (delta > 0 ? "+" : "") + delta + "d",
                  m?.critical,
                  m?.blocked,
                  m?.overdue,
                ].map((v, i) => (
                  <td className="px-4 py-3" key={i}>
                    {v ?? "—"}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
    </>
  );
}
