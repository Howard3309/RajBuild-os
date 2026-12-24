import { requireSession } from "@/lib/session";
import { can } from "@/lib/permissions";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { DemoNotice, EmptyState, PageHeader, Panel, Pill } from "@/components/ui";
import { AttendanceForm } from "../operations/OperationForms";

export default async function LabourPage(){
 const s=await requireSession();let projects:{id:string;code:string;name:string}[]=[];let attendance:{id:string;attendance_date:string;worker_name:string;worker_type:string;present:boolean;overtime_hours:number}[]=[];
 if(s.mode==="live"){const sup=await createSupabaseServerClient();const [p,a]=await Promise.all([sup.from("projects").select("id,code,name").eq("company_id",s.company.id).order("code"),sup.from("labour_attendance").select("id,attendance_date,worker_name,worker_type,present,overtime_hours").eq("company_id",s.company.id).order("attendance_date",{ascending:false}).limit(200)]);if (p.error || a.error) throw new Error("Could not load labour records.");
    projects=p.data??[];attendance=a.data??[];}
 const canManage=projects.some(p=>can(s.grants,"labour.manage",p.id));
 return <><PageHeader title="Labour" subtitle="Attendance, workforce allocation and overtime."/>{s.mode==="demo"&&<DemoNotice>Labour persistence is live-database only.</DemoNotice>}
 {canManage&&s.mode==="live"&&<Panel className="mb-6"><h2 className="border-b border-line px-5 py-3 font-semibold">Record attendance</h2><AttendanceForm projects={projects}/></Panel>}
 <Panel>{attendance.length===0?<EmptyState title="No attendance records">Record the first workforce attendance entry.</EmptyState>:<div className="overflow-x-auto"><table className="w-full min-w-[720px] text-left text-sm"><thead className="border-b border-line bg-surface"><tr><th className="px-5 py-2.5">Date</th><th className="px-3 py-2.5">Worker</th><th className="px-3 py-2.5">Type</th><th className="px-3 py-2.5">Status</th><th className="px-5 py-2.5">Overtime</th></tr></thead><tbody className="divide-y divide-line">{attendance.map(a=><tr key={a.id}><td className="px-5 py-3">{a.attendance_date}</td><td className="px-3 py-3 font-semibold text-ink">{a.worker_name}</td><td className="px-3 py-3">{a.worker_type}</td><td className="px-3 py-3"><Pill kind={a.present?"ok":"neutral"}>{a.present?"Present":"Absent"}</Pill></td><td className="px-5 py-3">{a.overtime_hours} hrs</td></tr>)}</tbody></table></div>}</Panel></>;
}
