import { requireSession } from "@/lib/session";
import { can } from "@/lib/permissions";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { formatINR } from "@/lib/money";
import { DemoNotice, EmptyState, PageHeader, Panel, Pill } from "@/components/ui";
import { ContractorForm, WorkOrderForm } from "../operations/OperationForms";

export default async function ContractorsPage() {
  const s=await requireSession();
  let contractors:{id:string;name:string;trade_category:string;gstin:string|null;contact_name:string|null;contact_phone:string|null;active:boolean}[]=[];
  let projects:{id:string;code:string;name:string}[]=[];
  let workOrders:{id:string;work_order_number:string;title:string;contract_value_paise:number;status:string}[]=[];
  if(s.mode==="live"){
    const supabase=await createSupabaseServerClient();
    const [c,p,w]=await Promise.all([
      supabase.from("contractors").select("id,name,trade_category,gstin,contact_name,contact_phone,active").eq("company_id",s.company.id).order("name"),
      supabase.from("projects").select("id,code,name").eq("company_id",s.company.id).order("code"),
      supabase.from("work_orders").select("id,work_order_number,title,contract_value_paise,status").eq("company_id",s.company.id).order("created_at",{ascending:false}),
    ]);
    if (c.error || p.error || w.error) throw new Error("Could not load contractors records.");
    contractors=c.data??[];projects=p.data??[];workOrders=w.data??[];
  }
  const canManage=projects.length>0 && projects.some((p)=>can(s.grants,"contractors.manage",p.id));
  return (
    <>
      <PageHeader title="Contractors" subtitle="Contractor masters and project work orders."/>
      {s.mode==="demo"&&<DemoNotice>Contractor and work-order persistence is live-database only.</DemoNotice>}
      {canManage&&s.mode==="live"&&(
        <div className="grid gap-6 lg:grid-cols-2 mb-6">
          <Panel><h2 className="border-b border-line px-5 py-3 font-semibold">Add contractor</h2><ContractorForm/></Panel>
          <Panel><h2 className="border-b border-line px-5 py-3 font-semibold">Create work order</h2><WorkOrderForm projects={projects} contractors={contractors}/></Panel>
        </div>
      )}
      <div className="grid gap-6 lg:grid-cols-2">
        <Panel><h2 className="border-b border-line px-5 py-3 font-semibold">Contractors</h2>{contractors.length===0?<EmptyState title="No contractors">Add the first contractor.</EmptyState>:<ul className="divide-y divide-line">{contractors.map((c)=><li key={c.id} className="px-5 py-3"><p className="font-semibold text-ink">{c.name}</p><p className="text-xs text-ink-faint">{c.trade_category}{c.gstin?" · "+c.gstin:""}</p>{c.contact_name&&<p className="mt-1 text-sm text-ink-soft">{c.contact_name}{c.contact_phone?" · "+c.contact_phone:""}</p>}</li>)}</ul>}</Panel>
        <Panel><h2 className="border-b border-line px-5 py-3 font-semibold">Work orders</h2>{workOrders.length===0?<EmptyState title="No work orders">Created work orders appear here.</EmptyState>:<ul className="divide-y divide-line">{workOrders.map((w)=><li key={w.id} className="flex items-center justify-between gap-3 px-5 py-3"><div><p className="font-semibold text-ink">{w.work_order_number} - {w.title}</p><p className="text-sm text-ink-soft">{formatINR(w.contract_value_paise)}</p></div><Pill kind="neutral">{w.status}</Pill></li>)}</ul>}</Panel>
      </div>
    </>
  );
}
