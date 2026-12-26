import {MissingReports} from "@/components/MissingReports";
import Link from "next/link";
import { requireSession } from "@/lib/session";
import { can } from "@/lib/permissions";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { listProjects } from "@/lib/projects";
import { indiaToday } from "@/lib/schedule";
import { registerPage, type PageQuery } from "@/lib/pagination";
import { RegisterPager } from "@/components/RegisterPager";
import { DemoNotice, EmptyState, PageHeader, Panel, Pill } from "@/components/ui";
import { SiteActivity } from "@/components/SiteActivity";
import { DprForm } from "../construction/ConstructionForms";

export default async function DprsPage({searchParams}:{searchParams:Promise<PageQuery>}) {
  const s = await requireSession();
  const header = <PageHeader title="Site progress" subtitle="Daily progress reports for labour, concrete, steel and safety."
    action={s.mode === "live" ? <a className="rounded-md bg-navy-900 px-4 py-2 text-sm font-semibold text-white" href="/offline-dpr/entry.html">Mobile & offline DPR →</a> : undefined} />;
  if (s.mode==="demo") return <>{header}<DemoNotice>Site reports require a live workspace.</DemoNotice></>;
  const projects = (await listProjects(s)).filter(p => can(s.grants,"sitereports.submit",p.id));
  if (!projects.length) return <>{header}<Panel><EmptyState title="No sites available">Ask a manager for site reporting access.</EmptyState></Panel></>;

  const query = await searchParams;
  const selected = projects.find(p => p.id === query.project);
  const db = await createSupabaseServerClient();
  const reports = await registerPage(query.page,(start,end) => {
    const q = db.from("site_dprs").select(
      "id,project_id,report_date,site_progress_pct,weather,skilled_labour_count,unskilled_labour_count,concrete_poured_cum,steel_consumed_mt,safety_incident_count,milestone_summary",
      {count:"exact"}).eq("company_id",s.company.id);
    if (selected) q.eq("project_id",selected.id);
    return q.order("report_date",{ascending:false}).order("logged_at",{ascending:false}).order("id",{ascending:false}).range(start,end);
  });
  const names = new Map(projects.map(p => [p.id,p.name]));
  return <>
    {header}
    <MissingReports company={s.company.id} project={selected?.id}/>
    <form className="mb-5 flex flex-wrap items-center gap-3 text-sm" action="/dprs">
      <label htmlFor="site" className="font-semibold">Site</label>
      <select id="site" name="project" defaultValue={selected?.id ?? ""} className="max-w-full rounded-md border border-line bg-white p-2">
        <option value="">All sites</option>
        {projects.map(p => <option value={p.id} key={p.id}>{p.code} · {p.name}</option>)}
      </select>
      <button className="rounded-md bg-navy-900 px-4 py-2 text-white">View reports</button>
      {selected ? <Link href={`/projects/${selected.id}#schedule`} className="font-semibold underline">Milestone Gantt</Link>
        : <span className="text-ink-soft">Choose a site to see its progress charts.</span>}
    </form>
    {selected && <Link className="mb-4 block font-semibold underline" href={`/projects/${selected.id}/site?tab=daily`}>Generated daily report · PDF & Excel</Link>}
    {selected && <SiteActivity showLink={false} companyId={s.company.id} projectId={selected.id} official={selected.progressPct} />}
    <Panel className="mb-6">
      <h2 className="border-b border-line px-5 py-3 font-semibold">Log daily progress report</h2>
      <DprForm key={selected?.id ?? "all"} today={indiaToday()}
        projects={(selected ? [selected] : projects).map(({id,code,name}) => ({id,code,name}))} />
    </Panel>
    <div id="page"><Panel>
      {!reports.total ? <EmptyState title="No DPRs recorded">Daily progress reports will appear here.</EmptyState> :
        <div className="overflow-x-auto">
          <table className="w-full min-w-[960px] text-left text-sm">
            <thead className="border-b border-line bg-surface"><tr>
              {["Site / date","Completion","Weather","Labour","Concrete","Steel","Incidents","Summary"].map(h =>
                <th className="px-3 py-2.5" key={h}>{h}</th>)}
            </tr></thead>
            <tbody className="divide-y divide-line">{reports.rows.map(d => <tr key={d.id}>
              <td className="px-3 py-3"><Link className="font-semibold underline" href={`/dprs?project=${d.project_id}`}>{names.get(d.project_id)}</Link><br/>{d.report_date}</td>
              <td className="px-3 py-3">{d.site_progress_pct === null ? "—" : d.site_progress_pct+"%"}</td>
              <td className="px-3 py-3"><Pill kind="neutral">{d.weather.replace("_"," ")}</Pill></td>
              <td className="px-3 py-3">{d.skilled_labour_count} skilled · {d.unskilled_labour_count} unskilled</td>
              <td className="px-3 py-3">{d.concrete_poured_cum} m³</td>
              <td className="px-3 py-3">{d.steel_consumed_mt} MT</td>
              <td className="px-3 py-3">{d.safety_incident_count}</td>
              <td className="px-3 py-3 text-ink-soft">{d.milestone_summary}</td>
            </tr>)}</tbody>
          </table>
        </div>}
      <RegisterPager path="/dprs" label="Daily reports" field="page" page={reports.page} total={reports.total}
        other={selected ? {project:selected.id} : {}} />
    </Panel></div>
  </>;
}
