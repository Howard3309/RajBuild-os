import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { requireSession } from "@/lib/session";
import { can, type PermissionKey } from "@/lib/permissions";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { allOptions } from "@/lib/pagination";
import { indiaToday } from "@/lib/schedule";
import { dailyReport } from "@/lib/daily-report";
import { MissingReports } from "@/components/MissingReports";
import { Box, Grid } from "./Boxes";
import { Field } from "./Field";
import { Resources } from "./Resources";

export default async function Site({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ tab?: string; date?: string }>;
}) {
  const { id } = await params,
    s = await requireSession();
  const allowed = (p: PermissionKey) => can(s.grants, p, id);
  if (s.mode !== "live" || !allowed("projects.view")) notFound();
  const db = await createSupabaseServerClient(),
    company = s.company.id;
  const { data: project, error } = await db
    .from("projects")
    .select("name,code")
    .match({ company_id: company, id })
    .maybeSingle();
  if (error) throw Error("Project unavailable");
  if (!project) notFound();
  const query = await searchParams;
  const today = indiaToday(),
    day =
      query.date && z.iso.date().safeParse(query.date).success
        ? query.date
        : today;
  const manager = allowed("projects.manage"),
    site = allowed("sitereports.submit"),
    inspect = allowed("quality.manage"),
    stock = allowed("inventory.manage"),
    hr = allowed("labour.manage");
  const tabs = [
    ["floors", "Floors & activities"],
    ...(site || inspect ? [["measure", "Evidence & inspections"]] : []),
    ...(site ? [["daily", "Daily reports"]] : []),
    ...(hr || manager || site || allowed("contractors.manage") || stock
      ? [["resources", "Resources & look-ahead"]]
      : []),
  ];
  const tab = tabs.find((t) => t[0] === query.tab)?.[0] ?? "floors";
  const base = "/projects/" + id + "/site";
  const report =
    tab === "daily" ? await dailyReport(company, id, project.name, day) : null;
  const tasks = report
    ? []
    : await allOptions((a, b) =>
        db
          .from("project_tasks")
          .select(
            "id,title,status,progress_pct,start_date,end_date,parent_task_id",
            { count: "exact" },
          )
          .match({ project_id: id, company_id: company })
          .order("start_date")
          .order("id")
          .range(a, b),
      );
  const parents = new Set(tasks.map((t) => t.parent_task_id));
  const props = {
    tasks: tasks.filter((t) => !parents.has(t.id)),
    company,
    id,
    today,
    manager,
    site,
    inspect,
    stock,
    hr,
    boq: allowed("boq.view"),
    contracts: allowed("contractors.manage"),
    user: s.user.id,
  };
  return (
    <div className="site-work text-sm">
      <header className="mb-5 rounded-xl bg-navy-900 px-6 py-5 text-white">
        <Link
          className="text-sm text-navy-300 hover:underline"
          href={"/projects/" + id}
        >
          ← {project.code} · Project overview
        </Link>
        <h1 className="mt-2 text-2xl font-bold">{project.name}</h1>
        <nav className="mt-5 flex flex-wrap gap-2" aria-label="Site execution">
          {tabs.map(([key, title]) => (
            <Link
              key={key}
              aria-current={tab === key ? "page" : undefined}
              className={
                "rounded-md px-3 py-2 font-semibold " +
                (tab === key
                  ? "bg-white text-navy-900"
                  : "bg-navy-800 hover:bg-navy-700")
              }
              href={base + "?tab=" + key}
            >
              {title}
            </Link>
          ))}
        </nav>
      </header>
      {site && <MissingReports company={company} project={id} />}
      {report ? (
        <>
          <Box
            title="Daily progress report"
            hint="Generated from live records by work date (IST). Only inspected, accepted measurements contribute to output."
          >
            <div className="flex flex-wrap items-end gap-4">
              <form className="flex items-end gap-3">
                <input type="hidden" name="tab" value="daily" />
                <label>
                  Report date
                  <input
                    name="date"
                    type="date"
                    required
                    defaultValue={day}
                    max={today}
                  />
                </label>
                <button className="rounded-md bg-navy-900 px-4 py-2 text-white">
                  View day
                </button>
              </form>
              {["pdf", "xlsx"].map((f) => (
                <a
                  className="rounded-md border border-line px-4 py-2 font-semibold"
                  key={f}
                  download
                  href={base + "/report?date=" + day + "&format=" + f}
                >
                  Download {f === "pdf" ? "PDF" : "Excel"}
                </a>
              ))}
              <Link className="py-2 underline" href={"/dprs?project=" + id}>
                Add manual DPR
              </Link>
            </div>
          </Box>
          {report.sections.map((section) => (
            <Box key={section.name} title={section.name}>
              <Grid headers={section.headers} rows={section.rows} />
            </Box>
          ))}
        </>
      ) : tab === "resources" ? (
        <Resources {...props} start={day} />
      ) : (
        <Field {...props} evidence={tab === "measure"} />
      )}
    </div>
  );
}
