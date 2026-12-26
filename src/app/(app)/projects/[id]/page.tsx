import Link from "next/link";
import {Monitoring} from "../Monitoring";
import {daily,type Calendar} from "@/lib/work-calendar";
import type {Baseline,Observation} from "@/lib/monitoring";
import { Gantt } from "@/components/Gantt";
import { indiaToday } from "@/lib/schedule";
import { allOptions } from "@/lib/pagination";
import { SiteActivity } from "@/components/SiteActivity";
import { notFound } from "next/navigation";
import { requireSession } from "@/lib/session";
import { can } from "@/lib/permissions";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { listProjects } from "@/lib/projects";
import { formatINRCompact } from "@/lib/money";
import { DEMO_PROJECTS } from "@/lib/demo-data";
import { DemoNotice, EmptyState, PageHeader, Panel, StatusPill } from "@/components/ui";
import { ProjectEditForm } from "../ProjectEditForm";
import { DocumentForm, MilestoneForm, type Milestone, TeamAssignmentForm } from "../ModuleForms";
import { TaskPlanning, type ProjectTask, type TaskProposal } from "../TaskPlanning";
import { parseScheduleChanges, type TaskDependency } from "@/lib/task-schedule";

export default async function ProjectDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const s = await requireSession();
  if (!can(s.grants, "projects.view", id)) notFound();
  const projects = await listProjects(s);
  const project = projects.find((p) => p.id === id);
  if (!project) notFound();

  const showContract = can(s.grants, "budget.view", id);
  const canManage = can(s.grants, "projects.manage", id);
  const canManageTeam = can(s.grants, "members.manage");
  const canManageDocuments = can(s.grants, "documents.manage", id);
  let milestones: Milestone[] = [];
  let documents: { id: string; title: string; document_type: string; external_url: string | null; storage_path: string | null }[] = [];
  let activity: { id: number; action: string; summary: string; created_at: string }[] = [];
  let team: { user_id: string; roles: { key: string } | { key: string }[] | null }[] = [];
  let members: { id: string; name: string; email: string }[] = [];
  let tasks: ProjectTask[] = [];
  let dependencies: TaskDependency[] = [];
  let calendar: Calendar=daily;
  let baselines: Baseline[]=[];
  let events: Observation[]=[];
  let proposals: TaskProposal[] = [];

  if (s.mode === "live") {
    const supabase = await createSupabaseServerClient();
    const [m, d, a, tm, ms, ts, td, sp,cal,versions,history,measured] = await Promise.all([
      allOptions((start,end) => supabase.from("project_milestones")
        .select("id,name,start_date,due_date,status,progress_pct", {count:"exact"}).eq("project_id",id)
        .eq("company_id",s.company.id).order("sort_order").order("start_date").order("due_date").order("id").range(start,end)),
      supabase.from("project_documents").select("id, title, document_type, external_url, storage_path").eq("project_id", id).eq("company_id", s.company.id).order("created_at", { ascending: false }),
      supabase.from("project_activity").select("id, action, summary, created_at").eq("project_id", id).eq("company_id", s.company.id).order("created_at", { ascending: false }).limit(50),
      allOptions((start,end) => supabase.from("project_members").select("user_id, roles(key)", {count:"exact"}).eq("project_id", id).eq("company_id", s.company.id).order("user_id").range(start,end)),
      allOptions((start,end) => supabase.from("memberships").select("user_id", {count:"exact"}).eq("company_id", s.company.id).eq("status", "active").order("user_id").range(start,end)),
      allOptions((start,end) => supabase.from("project_tasks").select("id,parent_task_id,title,description,owner_user_id,milestone_id,start_date,end_date,status,progress_pct,actual_start,actual_finish", {count:"exact"})
        .eq("project_id", id).eq("company_id", s.company.id).order("start_date").order("id").range(start,end)),
      allOptions((start,end) => supabase.from("task_dependencies").select("task_id,depends_on_task_id,link_type,lag_days", {count:"exact"})
        .eq("project_id", id).eq("company_id", s.company.id).order("task_id").order("depends_on_task_id").range(start,end)),
      allOptions((start,end) => supabase.from("task_schedule_proposals")
        .select("id,source_task_id,submitted_by,proposed_finish,reason,mode,changes,status,decision_notes", {count:"exact"})
        .eq("project_id", id).eq("company_id", s.company.id).order("created_at", { ascending: false }).order("id").range(start,end)),
      allOptions((start,end)=>supabase.from("schedule_calendars").select("weekdays,holidays",{count:"exact"}).eq("company_id",s.company.id).eq("project_id",id).order("project_id").range(start,end)),
      allOptions((start,end)=>supabase.from("schedule_baselines").select("version,label,captured_at,tasks,calendar,target_date",{count:"exact"}).eq("company_id",s.company.id).eq("project_id",id).order("version").range(start,end)),
      allOptions((start,end)=>supabase.from("task_observations").select("task_id,progress_pct,observed_at",{count:"exact"}).eq("company_id",s.company.id).eq("project_id",id).order("id").range(start,end)),
      allOptions((start,end)=>supabase.from("activity_scopes").select("task_id",{count:"exact"}).eq("company_id",s.company.id).eq("project_id",id).order("task_id").range(start,end)),
    ]);
    calendar=cal[0]??daily;
    baselines=versions;
    events=history;
    if (d.error || a.error) {
      throw new Error("Project details could not be loaded.");
    }
    milestones = m;
    documents = d.data ?? [];
    activity = a.data ?? [];
    team = tm.map((row) => ({
      user_id: row.user_id,
      roles: row.roles as { key: string } | { key: string }[] | null,
    }));
    const profiles: {id:string;full_name:string|null;email:string|null}[] = [];
    for (let i = 0; i < ms.length; i += 80) {
      const ids = ms.slice(i,i+80).map(row => row.user_id);
      profiles.push(...await allOptions((start,end) => supabase.from("profiles")
        .select("id, full_name, email", {count:"exact"}).in("id",ids).order("id").range(start,end)));
    }
    members = ms.map((row) => {
      const profile = profiles.find((p) => p.id === row.user_id);
      return { id: row.user_id, name: profile?.full_name ?? "", email: profile?.email ?? "" };
    });
    const measuredIds=new Set(measured.map(m=>m.task_id));
    tasks = ts.map(task=>({...task,measured:measuredIds.has(task.id)}));
    dependencies = td;
    proposals = sp.map((proposal) => ({
      ...proposal,
      changes: parseScheduleChanges(proposal.changes),
    }));
  }

  const demo = s.mode === "demo" ? DEMO_PROJECTS.find((p) => p.id === id) : null;

  return (
    <>
      <PageHeader title={project.name} action={s.mode==="live"?<Link className="rounded-md bg-navy-900 px-4 py-2 text-sm font-semibold text-white" href={`/projects/${id}/site`}>Site execution & resources →</Link>:undefined} subtitle={`${project.code} · ${project.location ?? "Location not set"}`} />
      {s.mode === "live" && <Link href={`/projects/${id}/control`} className="mb-5 mr-3 inline-block rounded-md bg-navy-900 px-4 py-2 text-sm font-semibold text-white">Schedule & live site →</Link>}
      {s.mode === "live" && <Link href={`/projects/${id}/control?tab=visuals`} className="mb-5 mr-3 inline-block rounded-md bg-emerald-800 px-4 py-2 text-sm font-semibold text-white">Visual monitoring →</Link>}
      {s.mode === "live" && <Link href={`/projects/${id}/forecast`} className="mb-5 inline-block rounded-md border border-navy-300 bg-white px-4 py-2 text-sm font-semibold text-navy-700 hover:underline">Forecast & alerts →</Link>}
      {s.mode === "demo" && <DemoNotice>This sample project is for design review. Editing and assignment actions are read-only in demo mode.</DemoNotice>}
      <div className="grid gap-6 lg:grid-cols-3">
        <Panel className="lg:col-span-2">
          <h2 className="border-b border-line px-5 py-3 text-base font-semibold text-ink">Overview</h2>
          <dl className={`grid grid-cols-2 gap-px bg-line ${showContract ? "sm:grid-cols-4" : "sm:grid-cols-3"}`}>
            <div className="bg-white px-5 py-4"><dt className="text-xs text-ink-faint">Status</dt><dd className="mt-2"><StatusPill status={project.status} /></dd></div>
            <div className="bg-white px-5 py-4"><dt className="text-xs text-ink-faint">Progress</dt><dd className="mt-1 text-xl font-bold text-ink">{project.progressPct}%</dd></div>
            <div className="bg-white px-5 py-4"><dt className="text-xs text-ink-faint">Target end</dt><dd className="mt-1 text-sm font-semibold text-ink">{project.targetEndDate ?? "Not set"}</dd></div>
            {showContract && <div className="bg-white px-5 py-4"><dt className="text-xs text-ink-faint">Contract value</dt><dd className="mt-1 text-sm font-semibold text-ink">{project.contractValuePaise === null ? "Not set" : formatINRCompact(project.contractValuePaise)}</dd></div>}
          </dl>
          {demo && <p className="border-t border-line px-5 py-3 text-xs text-ink-faint">Manager: {demo.manager}. Timeline and financial figures are sample values.</p>}
        </Panel>
        {canManage && (
          <Panel>
            <h2 className="border-b border-line px-5 py-3 text-base font-semibold text-ink">Edit project</h2>
            <ProjectEditForm project={project} showContract={showContract} />
          </Panel>
        )}
      </div>

      <div className="mt-6">
        <Gantt title="Milestone schedule" today={indiaToday()} rows={milestones.map(m => ({
          id:m.id, name:m.name, start:m.start_date, end:m.due_date, progress:m.progress_pct, status:m.status,
        }))} />
        {s.mode==="live" && can(s.grants,"sitereports.submit",id) &&
          <SiteActivity companyId={s.company.id} projectId={id} official={project.progressPct} />}
      </div>
      {s.mode==="live" && <Monitoring projectId={id} tasks={tasks} links={dependencies} calendar={calendar} baselines={baselines} events={events} manager={canManage} owner={s.grants.some(g=>g.roleKey==="owner"&&g.projectId===null)} target={project.targetEndDate} today={indiaToday()}/>}
      {s.mode === "live" && <TaskPlanning calendar={calendar}
        projectId={id}
        tasks={tasks}
        dependencies={dependencies}
        proposals={proposals}
        members={members}
        today={indiaToday()}
        canManage={canManage}
        canUpdate={can(s.grants, "tasks.manage", id)}
        milestones={milestones}
        canPropose={s.grants.some((grant) => grant.roleKey === "project_manager"
          && (grant.projectId === null || grant.projectId === id))
          && can(s.grants, "projects.manage", id)}
        isOwner={s.grants.some((grant) => grant.projectId === null && grant.roleKey === "owner")}
      />}
      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        {canManage && <Panel>
          <h2 className="border-b border-line px-5 py-3 text-base font-semibold text-ink">Manage milestones</h2>
          {milestones.map(m => <details key={m.id} className="border-b border-line">
            <summary className="cursor-pointer px-5 py-3 text-sm font-medium">{m.name} · {m.status.replace("_"," ")} · Edit</summary>
            <MilestoneForm projectId={id} milestone={m} />
          </details>)}
          <MilestoneForm projectId={id} />
        </Panel>}
        <Panel>
          <h2 className="border-b border-line px-5 py-3 text-base font-semibold text-ink">Team</h2>
          {team.length === 0 ? <EmptyState title="No team assignments">{canManageTeam ? "Assign an employee below." : "No employees are assigned to this project."}</EmptyState> : (
            <ul className="divide-y divide-line">
              {team.map((m) => {
                const member = members.find((x) => x.id === m.user_id);
                const role = Array.isArray(m.roles) ? m.roles[0]?.key : m.roles?.key;
                return <li key={m.user_id} className="px-5 py-3"><p className="font-medium text-ink">{member?.name || member?.email || m.user_id}</p><p className="text-xs text-ink-faint">{role ?? "Assigned role"}</p></li>;
              })}
            </ul>
          )}
          {canManageTeam && <div className="border-t border-line"><TeamAssignmentForm projectId={id} members={members} /></div>}
        </Panel>
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <Panel>
          <h2 className="border-b border-line px-5 py-3 text-base font-semibold text-ink">Documents</h2>
          {documents.length === 0 ? <EmptyState title="No document references">{canManageDocuments ? "Add an approved document URL below." : "No documents are linked."}</EmptyState> : (
            <ul className="divide-y divide-line">
              {documents.map((d) => <li key={d.id} className="px-5 py-3">{d.external_url?.startsWith("https://") ? <a href={d.external_url} target="_blank" rel="noreferrer" className="font-medium text-navy-700 underline">{d.title}</a> : d.storage_path ? <a download href={`/documents/${d.id}/download`} className="font-medium text-navy-700 underline">{d.title}</a> : <span>{d.title}</span>}<p className="text-xs text-ink-faint">{d.document_type}</p></li>)}
            </ul>
          )}
          {canManageDocuments && <div className="border-t border-line"><DocumentForm projectId={id} /></div>}
        </Panel>
        <Panel>
          <h2 className="border-b border-line px-5 py-3 text-base font-semibold text-ink">Activity history</h2>
          {activity.length === 0 ? <EmptyState title="No project activity">Important project changes will appear here.</EmptyState> : (
            <ul className="divide-y divide-line">
              {activity.map((a) => <li key={a.id} className="px-5 py-3"><p className="text-sm text-ink">{a.summary}</p><time className="text-xs text-ink-faint">{new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kolkata" }).format(new Date(a.created_at))}</time></li>)}
            </ul>
          )}
        </Panel>
      </div>
    </>
  );
}
