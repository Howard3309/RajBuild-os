import type { Metadata } from "next";
import { requireSession } from "@/lib/session";
import { can } from "@/lib/permissions";
import { listProjects } from "@/lib/projects";
import { formatINRCompact } from "@/lib/money";
import { DemoNotice, EmptyState, PageHeader, Panel, StatusPill } from "@/components/ui";
import { NewProjectForm } from "./NewProjectForm";
import Link from "next/link";

export const metadata: Metadata = { title: "Projects" };

export default async function ProjectsPage() {
  const s = await requireSession();
  const projects = await listProjects(s);
  const showContracts = projects.some(p => can(s.grants, "budget.view", p.id));
  const canCreate = can(s.grants, "projects.create");

  return (
    <>
      <PageHeader title="Projects" subtitle="Every project your company runs. You only see projects you have been given access to." />
      {s.mode === "demo" && <DemoNotice>Sample projects. Creating a project validates the form but does not save in demo mode.</DemoNotice>}
      <Panel className="mb-6">
        {projects.length === 0 ? <EmptyState title="No projects to show">{canCreate ? "Create the first project below." : "Ask an administrator to add you to a project."}</EmptyState> : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] text-left text-sm">
              <thead className="border-b border-line bg-surface text-xs text-ink-soft">
                <tr><th className="px-5 py-2.5 font-semibold">Project</th><th className="px-3 py-2.5 font-semibold">Location</th><th className="px-3 py-2.5 font-semibold">Status</th><th className="px-3 py-2.5 font-semibold">Progress</th><th className="px-3 py-2.5 font-semibold">Target end</th>{showContracts && <th className="px-5 py-2.5 text-right font-semibold">Contract value</th>}</tr>
              </thead>
              <tbody className="divide-y divide-line">
                {projects.map((p) => (
                  <tr key={p.id}>
                    <td className="px-5 py-3"><Link href={`/projects/${p.id}`} className="font-semibold text-navy-700 underline decoration-navy-700/30 underline-offset-2">{p.name}</Link><div className="text-xs text-ink-faint">{p.code}</div></td>
                    <td className="px-3 py-3 text-ink-soft">{p.location ?? "Not set"}</td>
                    <td className="px-3 py-3"><StatusPill status={p.status} /></td>
                    <td className="px-3 py-3 text-ink-soft">{p.progressPct}%</td>
                    <td className="px-3 py-3 text-ink-soft">{p.targetEndDate ?? "Not set"}</td>
                    {showContracts && <td className="px-5 py-3 text-right">{!can(s.grants, "budget.view", p.id) ? "Restricted" : p.contractValuePaise === null ? "Not set" : formatINRCompact(p.contractValuePaise)}</td>}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
      {canCreate && (
        <Panel>
          <h2 className="border-b border-line px-5 py-3 text-base font-semibold text-ink">New project</h2>
          <NewProjectForm showContract={can(s.grants, "budget.view")} />
        </Panel>
      )}
    </>
  );
}
