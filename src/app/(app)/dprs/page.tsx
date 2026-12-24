import { requireSession } from "@/lib/session";
import { can } from "@/lib/permissions";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { DemoNotice, EmptyState, PageHeader, Panel, Pill } from "@/components/ui";
import { DprForm } from "../construction/ConstructionForms";

export default async function DprsPage(){
 const s=await requireSession();
 type Project={id:string;code:string;name:string};
 type Dpr={id:string;report_date:string;weather:string;skilled_labour_count:number;unskilled_labour_count:number;concrete_poured_cum:number;steel_consumed_mt:number;safety_incident_count:number;milestone_summary:string};
 let projects:Project[]=[];let dprs:Dpr[]=[];
 if(s.mode==="live"){const supabase=await createSupabaseServerClient();const [p,d]=await Promise.all([supabase.from("projects").select("id,code,name").eq("company_id",s.company.id).order("code"),supabase.from("site_dprs").select("*").eq("company_id",s.company.id).order("report_date",{ascending:false})]);if (p.error || d.error) throw new Error("Could not load dprs records.");
    projects=p.data??[];dprs=d.data??[];}
 const canLog=projects.some(p=>can(s.grants,"sitereports.submit",p.id));
 return <><PageHeader title="Site progress" subtitle="Daily progress reports for labour, concrete, steel and HSE."/>
 {s.mode==="demo"&&<DemoNotice>Site DPR entry is live-database only in this module.</DemoNotice>}
 {canLog&&s.mode==="live"&&<Panel className="mb-6"><h2 className="border-b border-line px-5 py-3 font-semibold">Log daily progress report</h2><DprForm projects={projects}/></Panel>}
 <Panel>{dprs.length===0?<EmptyState title="No DPRs recorded">Daily progress reports will appear here.</EmptyState>:<div className="overflow-x-auto"><table className="w-full min-w-[840px] text-left text-sm"><thead className="border-b border-line bg-surface"><tr><th className="px-5 py-2.5">Date</th><th className="px-3 py-2.5">Weather</th><th className="px-3 py-2.5">Labour</th><th className="px-3 py-2.5">Concrete</th><th className="px-3 py-2.5">Steel</th><th className="px-3 py-2.5">Incidents</th><th className="px-5 py-2.5">Summary</th></tr></thead><tbody className="divide-y divide-line">{dprs.map(d=><tr key={d.id}><td className="px-5 py-3 font-medium">{d.report_date}</td><td className="px-3 py-3"><Pill kind="neutral">{d.weather.replace("_"," ")}</Pill></td><td className="px-3 py-3">{d.skilled_labour_count} skilled · {d.unskilled_labour_count} unskilled</td><td className="px-3 py-3">{d.concrete_poured_cum} m³</td><td className="px-3 py-3">{d.steel_consumed_mt} MT</td><td className="px-3 py-3">{d.safety_incident_count}</td><td className="px-5 py-3 text-ink-soft">{d.milestone_summary}</td></tr>)}</tbody></table></div>}</Panel></>;
}
