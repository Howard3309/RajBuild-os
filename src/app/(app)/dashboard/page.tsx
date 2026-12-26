import {MissingReports} from "@/components/MissingReports";
import {ScheduleHealth} from "./ScheduleHealth";
import { Gantt } from "@/components/Gantt";
import { indiaToday } from "@/lib/schedule";
import { FinancialPanel } from "./FinancialPanel";
import type { Metadata } from "next";
import { requireSession } from "@/lib/session";
import { can } from "@/lib/permissions";
import { budgetHealth, outstandingLiability } from "@/lib/finance";
import { formatINRCompact } from "@/lib/money";
import { listDemoProjects, listProjects } from "@/lib/projects";
import { DemoNotice, EmptyState, HealthPill, PageHeader, Panel, StatusPill } from "@/components/ui";
import type { DemoProject } from "@/lib/demo-data";
import Link from "next/link";

export const metadata: Metadata = { title: "Dashboard" };

const sum = (ps: DemoProject[], f: (p: DemoProject) => number) => ps.reduce((a, p) => a + f(p), 0);

function Measure({ label, value, note, tone }: { label: string; value: string; note: string; tone?: "warn" }) {
  return (
    <div className="px-5 py-4">
      <dt className="text-sm font-semibold text-ink-soft">{label}</dt>
      <dd className={`mt-1 text-2xl font-bold tracking-tight ${tone === "warn" ? "text-warn" : "text-ink"}`}>{value}</dd>
      <p className="mt-1 text-xs leading-snug text-ink-faint">{note}</p>
    </div>
  );
}

function ProgressBar({ actual, planned }: { actual: number; planned: number }) {
  const behind = planned - actual >= 10;
  return (
    <div className="w-36">
      <div className="relative h-2 rounded-full bg-surface ring-1 ring-inset ring-line" role="img" aria-label={`${actual}% complete, ${planned}% planned`}>
        <div className={`h-full rounded-full ${behind ? "bg-warn" : "bg-ok"}`} style={{ width: `${actual}%` }} />
        <div className="absolute -top-0.5 h-3 w-0.5 bg-ink" style={{ left: `${planned}%` }} />
      </div>
      <p className="mt-1 text-xs text-ink-faint">{actual}% done, {planned}% planned</p>
    </div>
  );
}

export default async function DashboardPage() {
  const s = await requireSession();

  if (s.mode === "live") {
    const projects = await listProjects(s);
    const today = indiaToday();
    const overdue = projects.filter((project) => project.status !== "completed" && project.targetEndDate && project.targetEndDate < today);
    const overdueIds = new Set(overdue.map((project) => project.id));
    const active = projects.filter((project) => project.status === "active").length;
    const completed = projects.filter((project) => project.status === "completed").length;
    const portfolio = [...overdue, ...projects.filter((project) => !overdueIds.has(project.id))];
    return (
      <>
        <PageHeader title="Dashboard" subtitle={`${s.company.name} portfolio`} />
        {projects.length === 0 ? <Panel>
          <EmptyState title="No projects yet">
            {can(s.grants, "projects.create") ? <Link href="/projects" className="font-semibold text-navy-700 underline">Create your first project</Link>
              : "An administrator can assign you to a project."}
          </EmptyState>
        </Panel> : <>
          <FinancialPanel companyId={s.company.id} />
          <dl className="mb-6 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {[
              { label: "Visible projects", value: projects.length },
              { label: "Active", value: active },
              { label: "Past target date", value: overdue.length, attention: overdue.length > 0 },
              { label: "Completed", value: completed },
            ].map(({ label, value, attention }) => <div key={label} className="rounded-lg border border-line bg-white px-5 py-4">
              <dt className="text-sm font-medium text-ink-soft">{label}</dt>
              <dd className={`mt-2 text-3xl font-bold tracking-tight ${attention ? "text-warn" : "text-ink"}`}>{value}</dd>
            </div>)}
          </dl>
          <MissingReports company={s.company.id}/>
          <ScheduleHealth company={s.company.id} projects={portfolio} today={today}/>
          <Gantt title="Project schedule" today={today} rows={portfolio.map(p => ({
            id: p.id, name: p.name, status: p.status, progress: p.progressPct,
            start: p.startDate, end: p.targetEndDate, href: `/projects/${p.id}#schedule`,
          }))} />
          <Panel>
            <header className="flex items-center justify-between gap-4 border-b border-line px-5 py-4">
              <h2 className="font-semibold">Project progress</h2>
              <Link href="/projects" className="text-sm font-medium text-navy-700 underline">Project register</Link>
            </header>
            <ul className="divide-y divide-line">
              {portfolio.map((project) => <li key={project.id} className="grid gap-3 px-5 py-4 sm:grid-cols-[minmax(0,1fr)_minmax(8rem,1fr)_minmax(8rem,auto)] sm:items-center">
                <div>
                  <Link href={`/projects/${project.id}`} className="font-semibold text-navy-700 underline decoration-navy-700/30 underline-offset-2">{project.name}</Link>
                  <p className="text-xs text-ink-faint">{project.code}{project.location && ` · ${project.location}`}</p>
                </div>
                <div>
                  <div className="mb-1 flex items-center justify-between gap-2 text-xs"><span>Progress</span><span className="font-semibold">{project.progressPct}%</span></div>
                  <progress aria-label={`${project.name} progress`} value={project.progressPct} max={100} className="block h-2 w-full accent-ok" />
                </div>
                <div className="sm:text-right">
                  <StatusPill status={project.status} />
                  <p className={`mt-1 text-xs ${overdueIds.has(project.id) ? "font-semibold text-warn" : "text-ink-faint"}`}>{project.targetEndDate ? `Target ${project.targetEndDate}` : "Target date pending"}</p>
                </div>
              </li>)}
            </ul>
          </Panel>
        </>}
      </>
    );
  }

  const visible = listDemoProjects(s);
  const financial = visible.filter((p) => can(s.grants, "budget.view", p.id));
  const hasFinance = financial.length > 0;
  const attention = visible.filter((p) => (hasFinance && can(s.grants, "budget.view", p.id) && budgetHealth(p) !== "healthy") || p.plannedPct - p.progressPct >= 10);

  return (
    <>
      <PageHeader title="Dashboard" subtitle={`${visible.length} project${visible.length === 1 ? "" : "s"} you can access at ${s.company.name}`} />
      <DemoNotice>Figures are sample data for design review.</DemoNotice>

      {hasFinance ? (
        <Panel className="mb-6">
          <div className="border-b border-line px-5 py-3">
            <h2 className="text-base font-semibold text-ink">Cost position</h2>
            <p className="text-xs text-ink-faint">Across {financial.length} project{financial.length === 1 ? "" : "s"} with budget access. These measures are kept separate and are never added together.</p>
          </div>
          <dl className="grid divide-y divide-line sm:grid-cols-2 sm:divide-y-0 lg:grid-cols-5 lg:divide-x">
            <Measure label="Budget" value={formatINRCompact(sum(financial, (p) => p.budget))} note="Approved cost budget" />
            <Measure label="Incurred" value={formatINRCompact(sum(financial, (p) => p.incurred))} note="Work done or goods received" />
            <Measure label="Paid" value={formatINRCompact(sum(financial, (p) => p.paid))} note="Cash actually paid out" />
            <Measure label="Owed" value={formatINRCompact(sum(financial, outstandingLiability))} note="Incurred but not yet paid" tone="warn" />
            <Measure label="Committed" value={formatINRCompact(sum(financial, (p) => p.committed))} note="Open orders not yet incurred" />
          </dl>
        </Panel>
      ) : (
        <p className="mb-6 rounded-md bg-white px-4 py-3 text-sm text-ink-soft ring-1 ring-line">Cost figures are hidden because your role does not include budget access.</p>
      )}

      {attention.length > 0 && (
        <Panel className="mb-6">
          <h2 className="border-b border-line px-5 py-3 text-base font-semibold text-ink">Needs attention</h2>
          <ul className="divide-y divide-line">
            {attention.map((p) => {
              const reasons: string[] = [];
              if (can(s.grants, "budget.view", p.id) && budgetHealth(p) === "critical") reasons.push(`Forecast ${formatINRCompact(p.forecastAtCompletion)} against a ${formatINRCompact(p.budget)} budget`);
              if (can(s.grants, "budget.view", p.id) && budgetHealth(p) === "watch") reasons.push("Incurred plus committed has reached 85% of budget");
              if (p.plannedPct - p.progressPct >= 10) reasons.push(`${p.plannedPct - p.progressPct} points behind planned progress`);
              return (
                <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 px-5 py-3 text-sm">
                  <span><span className="font-semibold text-ink">{p.name}</span> <span className="text-ink-faint">{p.code}</span></span>
                  <span className="text-ink-soft">{reasons.join(". ")}</span>
                </li>
              );
            })}
          </ul>
        </Panel>
      )}

      <Panel>
        <h2 className="border-b border-line px-5 py-3 text-base font-semibold text-ink">Project portfolio</h2>
        {visible.length === 0 ? <EmptyState title="No projects assigned">An administrator can add you to a project from the Team page.</EmptyState> : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[920px] text-left text-sm">
              <thead className="border-b border-line bg-surface text-xs text-ink-soft">
                <tr>
                  <th className="px-5 py-2.5 font-semibold">Project</th><th className="px-3 py-2.5 font-semibold">Status</th><th className="px-3 py-2.5 font-semibold">Progress</th>
                  {hasFinance && <><th className="px-3 py-2.5 text-right font-semibold">Budget</th><th className="px-3 py-2.5 text-right font-semibold">Incurred</th><th className="px-3 py-2.5 text-right font-semibold">Paid</th><th className="px-3 py-2.5 text-right font-semibold">Committed</th><th className="px-3 py-2.5 text-right font-semibold">Forecast</th><th className="px-5 py-2.5 font-semibold">Health</th></>}
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {visible.map((p) => {
                  const fin = can(s.grants, "budget.view", p.id);
                  return (
                    <tr key={p.id}>
                      <td className="px-5 py-3"><div className="font-semibold text-ink">{p.name}</div><div className="text-xs text-ink-faint">{p.code}, {p.location}</div></td>
                      <td className="px-3 py-3"><StatusPill status={p.status} /></td>
                      <td className="px-3 py-3"><ProgressBar actual={p.progressPct} planned={p.plannedPct} /></td>
                      {hasFinance && (fin ? <>
                        <td className="px-3 py-3 text-right">{formatINRCompact(p.budget)}</td>
                        <td className="px-3 py-3 text-right">{formatINRCompact(p.incurred)}</td>
                        <td className="px-3 py-3 text-right">{formatINRCompact(p.paid)}</td>
                        <td className="px-3 py-3 text-right">{formatINRCompact(p.committed)}</td>
                        <td className="px-3 py-3 text-right text-ink-soft">{formatINRCompact(p.forecastAtCompletion)}</td>
                        <td className="px-5 py-3"><HealthPill health={budgetHealth(p)} /></td>
                      </> : <td colSpan={6} className="px-3 py-3 text-xs text-ink-faint">No budget access on this project</td>)}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        <p className="border-t border-line px-5 py-2.5 text-xs text-ink-faint">Forecast is an estimate at completion, not a recorded cost. The tick on each progress bar marks planned progress.</p>
      </Panel>
    </>
  );
}
