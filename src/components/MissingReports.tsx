import Link from "next/link";
import { allOptions } from "@/lib/pagination";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export async function MissingReports({
  company,
  project,
}: {
  company: string;
  project?: string;
}) {
  const db = await createSupabaseServerClient();
  const rows = await allOptions((a, b) => {
    const q = db
      .from("missing_site_reports")
      .select("project_id,name,report_date", { count: "exact" })
      .eq("company_id", company);
    if (project) q.eq("project_id", project);
    return q
      .order("report_date", { ascending: false })
      .order("project_id")
      .range(a, b);
  });
  if (!rows.length) return null;
  return (
    <details className="mb-5 rounded-lg border border-line bg-warn-bg p-4 text-sm text-warn">
      <summary className="cursor-pointer font-semibold">
        {rows.length} missing daily site report{rows.length === 1 ? "" : "s"} ·
        past 7 days
      </summary>
      <p className="py-2">
        Active sites with no manual report or verified quantity on a working
        day.
      </p>
      <div className="flex flex-wrap gap-3">
        {rows.map((r) => (
          <Link
            key={r.project_id + r.report_date}
            className="font-semibold underline"
            href={`/projects/${r.project_id}/site?tab=daily&date=${r.report_date}`}
          >
            {r.name} · {r.report_date}
          </Link>
        ))}
      </div>
    </details>
  );
}
