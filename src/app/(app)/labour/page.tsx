import { requireSession } from "@/lib/session";
import { can } from "@/lib/permissions";
import { listProjects } from "@/lib/projects";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { DemoNotice, EmptyState, PageHeader, Panel } from "@/components/ui";
import { AttendanceForm, WorkerForm } from "../operations/OperationForms";
import { allOptions, registerPage, type PageQuery } from "@/lib/pagination";
import { RegisterPager } from "@/components/RegisterPager";
import { formatPaymentINR } from "@/lib/money";

export default async function LabourPage({
  searchParams,
}: {
  searchParams: Promise<PageQuery>;
}) {
  const s = await requireSession();
  const header = (
    <PageHeader
      title="Labour"
      subtitle="Register workers, record daily attendance and compare earned wages with payroll."
    />
  );
  if (s.mode === "demo")
    return (
      <>
        {header}
        <DemoNotice>Labour persistence is live-database only.</DemoNotice>
      </>
    );
  const db = await createSupabaseServerClient();
  const query = await searchParams;
  const [projects, workers, attendance] = await Promise.all([
    listProjects(s),
    allOptions((start, end) =>
      db
        .from("workers")
        .select("id,code,name,project_id", { count: "exact" })
        .eq("company_id", s.company.id)
        .order("name")
        .order("id")
        .range(start, end),
    ),
    registerPage(query.page, (start, end) =>
      db
        .from("labour_costs")
        .select(
          "id,project_id,attendance_date,worker_name,worker_type,code,present,overtime_hours,wage_rate_paise,earned_paise,reconciliation,net_paise,wage_status",
          { count: "exact" },
        )
        .eq("company_id", s.company.id)
        .order("attendance_date", { ascending: false })
        .order("id")
        .range(start, end),
    ),
  ]);
  const allowed = projects.filter((p) => can(s.grants, "labour.manage", p.id));
  const codes = new Map(allowed.map((p) => [p.id, p.code]));
  const options = workers
    .filter((w) => codes.has(w.project_id))
    .map((w) => ({
      id: w.id,
      label: codes.get(w.project_id) + " · " + w.code + " · " + w.name,
    }));
  return (
    <>
      {header}
      {allowed.length > 0 && (
        <Panel>
          <WorkerForm projects={allowed} />
        </Panel>
      )}
      {options.length > 0 && (
        <div className="my-6">
          <Panel>
            <AttendanceForm workers={options} />
          </Panel>
        </div>
      )}
      <Panel>
        <h2 id="page" className="px-5 py-3 font-semibold">
          Attendance and wage reconciliation
        </h2>
        {!attendance.rows.length ? (
          <EmptyState title="No attendance">
            Recorded attendance will appear here.
          </EmptyState>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full whitespace-nowrap text-left text-sm">
              <thead>
                <tr>
                  {[
                    "Date",
                    "Project",
                    "Worker",
                    "Type",
                    "Attendance",
                    "Overtime",
                    "Daily rate",
                    "Earned",
                    "Payroll net",
                    "Reconciliation",
                  ].map((h) => (
                    <th key={h} className="px-4 py-3">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {attendance.rows.map((a) => (
                  <tr key={a.id} className="border-t border-line">
                    {[
                      a.attendance_date,
                      codes.get(a.project_id),
                      a.code + " · " + a.worker_name,
                      a.worker_type,
                      a.present ? "Present" : "Absent",
                      a.overtime_hours + " hrs",
                      formatPaymentINR(a.wage_rate_paise),
                      a.earned_paise == null
                        ? "Review"
                        : formatPaymentINR(a.earned_paise),
                      a.net_paise == null ? "—" : formatPaymentINR(a.net_paise),
                      [a.reconciliation, a.wage_status]
                        .filter(Boolean)
                        .join(" · "),
                    ].map((value, i) => (
                      <td key={i} className="px-4 py-3">
                        {value}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <RegisterPager
          path="/labour"
          field="page"
          label="Attendance"
          page={attendance.page}
          total={attendance.total}
        />
      </Panel>
    </>
  );
}
