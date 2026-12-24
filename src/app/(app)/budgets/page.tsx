import { requireSession } from "@/lib/session";
import { can } from "@/lib/permissions";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { formatPaymentINR } from "@/lib/money";
import { DemoNotice, EmptyState, PageHeader, Panel, Pill } from "@/components/ui";
import { BudgetRevisionForm, BudgetDecisionForm } from "../construction/ConstructionForms";

export default async function BudgetsPage(){
 const s=await requireSession();
 type Project={id:string;code:string;name:string};
 type Head={id:string;project_id:string;cost_code:string;title:string;original_budget_paise:number;approved_amendments_paise:number;revised_budget_paise:number};
 type Revision={id:string;revision_number:string;delta_paise:number;justification:string;status:string;project_id:string};
 let projects:Project[]=[];let heads:Head[]=[];let revisions:Revision[]=[];
 if(s.mode==="live"){const supabase=await createSupabaseServerClient();const [p,h,r]=await Promise.all([supabase.from("projects").select("id,code,name").eq("company_id",s.company.id).order("code"),supabase.from("boq_cost_heads").select("id,project_id,cost_code,title,original_budget_paise,approved_amendments_paise,revised_budget_paise").eq("company_id",s.company.id).order("cost_code"),supabase.from("budget_revisions").select("*").eq("company_id",s.company.id).order("submitted_at",{ascending:false})]);if(p.error||h.error||r.error) throw new Error("Could not load budgets");projects=p.data??[];heads=h.data??[];revisions=r.data??[];}
 const eligible=projects.filter(p=>can(s.grants,"budget.propose",p.id)||can(s.grants,"budget.manage",p.id));
 return <><PageHeader title="BOQ & budgets" subtitle="Cost heads and authorised budget revisions."/>
 {s.mode==="demo"&&<DemoNotice>Budget records are live-database only in this module.</DemoNotice>}
 {eligible.length>0&&s.mode==="live"&&<Panel className="mb-6"><h2 className="border-b border-line px-5 py-3 font-semibold">Propose budget revision</h2><BudgetRevisionForm projects={eligible} heads={heads}/></Panel>}
 <div className="grid gap-6 lg:grid-cols-2"><Panel><h2 className="border-b border-line px-5 py-3 font-semibold">BOQ cost heads</h2>{heads.length===0?<EmptyState title="No cost heads">Cost heads are created with a project.</EmptyState>:<ul className="divide-y divide-line">{heads.map(h=><li key={h.id} className="px-5 py-3"><p className="font-semibold text-ink">{h.cost_code} - {h.title}</p><p className="mt-1 text-sm text-ink-soft">Original {formatPaymentINR(h.original_budget_paise)} · Revised {formatPaymentINR(h.revised_budget_paise)}</p><p className="text-xs text-ink-faint">Approved amendments {formatPaymentINR(h.approved_amendments_paise)}</p></li>)}</ul>}</Panel>
 <Panel><h2 className="border-b border-line px-5 py-3 font-semibold">Revision queue</h2>{revisions.length===0?<EmptyState title="No budget revisions">Proposals and decisions will appear here.</EmptyState>:<ul className="divide-y divide-line">{revisions.map(r=><li key={r.id} className="px-5 py-3"><div className="flex flex-wrap items-start justify-between gap-3"><div><p className="font-semibold text-ink">{r.revision_number}</p><p className="text-sm text-ink-soft">{r.delta_paise>=0?"+" : ""}{formatPaymentINR(r.delta_paise)}</p><p className="mt-1 text-xs text-ink-faint">{r.justification}</p></div><Pill kind={r.status==="APPROVED"?"ok":r.status==="REJECTED"?"crit":"warn"}>{r.status.replace("_"," ")}</Pill></div>{r.status==="PENDING_APPROVAL"&&can(s.grants,"budget.manage",r.project_id)&&<div className="mt-3"><BudgetDecisionForm id={r.id}/></div>}</li>)}</ul>}</Panel></div></>;
}
