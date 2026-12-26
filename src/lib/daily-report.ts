import { createSupabaseServerClient } from "./supabase/server";
import { allOptions } from "./pagination";
import { pathName } from "./site-planning";
import type { Report } from "./report-files";

export async function dailyReport(
  company_id: string,
  project_id: string,
  name: string,
  day: string,
): Promise<Report> {
  const db = await createSupabaseServerClient();
  const key = { company_id, project_id };
  const [manual, measured, input] = await Promise.all([
    allOptions((a, b) =>
      db
        .from("site_dprs")
        .select(
          "id,weather,skilled_labour_count,unskilled_labour_count,concrete_poured_cum,steel_consumed_mt,safety_incident_count,milestone_summary,site_progress_pct",
          { count: "exact" },
        )
        .match({ ...key, report_date: day })
        .order("logged_at")
        .order("id")
        .range(a, b),
    ),
    allOptions((a, b) =>
      db
        .from("site_measurements")
        .select(
          "id,note,quantity,review,photo_path,activity_scopes(uom,project_tasks(title),site_locations(tower,block,floor_name,unit_name))",
          { count: "exact" },
        )
        .match({ ...key, work_date: day, decision: "verified" })
        .order("id")
        .range(a, b),
    ),
    db.rpc("daily_inputs", {
      cid: company_id,
      pid: project_id,
      report_day: day,
    }),
  ]);
  if (input.error || !input.data)
    throw new Error("Could not load daily report");
  const data = input.data as {
    crew: number;
    workers_logged: number;
    hours: number;
    equipment: { task: string; name: string; hours: number }[];
    materials: {
      name: string;
      task: string | null;
      unit: string;
      qty: number;
    }[];
  };
  const one = <T>(x: T | T[]) => (Array.isArray(x) ? x[0] : x);
  return {
    name,
    day,
    sections: [
      {
        name: "Site summary",
        headers: [
          "Attendance",
          "Labour hours",
          "Verified entries",
          "Manual reports",
          "Coverage",
        ],
        rows: [
          [
            data.workers_logged ? data.crew : "Unreported",
            data.hours,
            measured.length,
            manual.length,
            measured.length || manual.length ? "Reported" : "No field report",
          ],
        ],
      },
      {
        name: "Verified output",
        headers: [
          "Activity",
          "Location",
          "Quantity",
          "Unit",
          "Site note",
          "Inspection",
          "Photo",
        ],
        rows: measured.map((m) => {
          const scope = one(m.activity_scopes),
            loc = one(scope?.site_locations);
          return [
            one(scope?.project_tasks)?.title ?? "",
            loc ? pathName({ ...loc, id: "" }) : "",
            m.quantity,
            scope?.uom ?? "",
            m.note,
            m.review ?? "",
            m.photo_path ? "Yes" : "No",
          ];
        }),
      },
      {
        name: "Site diary",
        headers: [
          "Weather",
          "Crew",
          "Concrete (m³)",
          "Steel (MT)",
          "Incidents",
          "Estimate (%)",
          "Summary",
        ],
        rows: manual.map((r) => [
          r.weather,
          r.skilled_labour_count + r.unskilled_labour_count,
          r.concrete_poured_cum,
          r.steel_consumed_mt,
          r.safety_incident_count,
          r.site_progress_pct ?? "—",
          r.milestone_summary,
        ]),
      },
      {
        name: "Equipment used",
        headers: ["Equipment", "Activity", "Hours"],
        rows: data.equipment.map((e) => [e.name, e.task, e.hours]),
      },
      {
        name: "Materials issued",
        headers: ["Material", "Activity", "Quantity", "Unit"],
        rows: data.materials.map((m) => [
          m.name,
          m.task ?? "Unallocated",
          m.qty,
          m.unit,
        ]),
      },
    ],
  };
}
