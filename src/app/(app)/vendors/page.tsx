import { requireSession } from "@/lib/session";
import { can } from "@/lib/permissions";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { DemoNotice, EmptyState, Forbidden, PageHeader, Panel, Pill } from "@/components/ui";
import { VendorForm } from "../construction/ConstructionForms";

export default async function VendorsPage() {
  const s=await requireSession();
  if(!can(s.grants,"procurement.manage")) return <Forbidden what="manage vendors"/>;
  let vendors:{id:string;name:string;trade_category:string;gstin:string;contractor_type:string;default_tds_section:string}[]=[];
  if(s.mode==="live"){const supabase=await createSupabaseServerClient(); const {data,error}=await supabase.from("vendors").select("id,name,trade_category,gstin,contractor_type,default_tds_section").eq("company_id",s.company.id).order("name"); if(error)throw new Error("Vendors could not be loaded."); vendors=data??[];}
  return <><PageHeader title="Vendors" subtitle="Contractors, suppliers and professional consultants."/>
  {s.mode==="demo"&&<DemoNotice>Vendor persistence is live-database only. Demo mode remains read-only.</DemoNotice>}
  <Panel className="mb-6">{vendors.length===0?<EmptyState title="No vendors yet">Add the first vendor to enable RA bills.</EmptyState>:<div className="overflow-x-auto"><table className="w-full min-w-[720px] text-left text-sm"><thead className="border-b border-line bg-surface"><tr><th className="px-5 py-2.5">Vendor</th><th className="px-3 py-2.5">GSTIN</th><th className="px-3 py-2.5">Type</th><th className="px-5 py-2.5">Default TDS</th></tr></thead><tbody className="divide-y divide-line">{vendors.map(v=><tr key={v.id}><td className="px-5 py-3"><p className="font-semibold text-ink">{v.name}</p><p className="text-xs text-ink-faint">{v.trade_category}</p></td><td className="px-3 py-3 font-mono text-xs">{v.gstin}</td><td className="px-3 py-3"><Pill kind="neutral">{v.contractor_type.replace("_"," ")}</Pill></td><td className="px-5 py-3">{v.default_tds_section}</td></tr>)}</tbody></table></div>}</Panel>
  {s.mode==="live"&&<Panel><h2 className="border-b border-line px-5 py-3 font-semibold">Add vendor</h2><VendorForm/></Panel>}</>;
}
