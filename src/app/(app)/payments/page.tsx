import { requireSession } from "@/lib/session";
import { can } from "@/lib/permissions";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { formatPaymentINR } from "@/lib/money";
import { DemoNotice, EmptyState, PageHeader, Panel, Pill } from "@/components/ui";
import { StateCodeForm, PaymentForm, PaymentDecisionForm, MarkPaidForm } from "../construction/ConstructionForms";

export default async function PaymentsPage(){
 const s=await requireSession();
 type Project={id:string;code:string;name:string};
 type Payment={id:string;bill_number:string;invoice_date:string;vendor_id:string;work_description:string;taxable_paise:number;total_gst_paise:number;tds_paise:number;retention_paise:number;net_payable_paise:number;status:string;project_id:string};
 type Vendor={id:string;name:string;default_tds_section:string};
 type Head={id:string;project_id:string;cost_code:string;title:string};
 const projects= await (async()=>{if(s.mode==="demo")return [] as Project[];const supabase=await createSupabaseServerClient();const {data,error}=await supabase.from("projects").select("id,code,name").eq("company_id",s.company.id).order("code");if(error) throw new Error("Could not load projects");return (data??[]) as Project[]})();
 let needsState=false;
 let payments:Payment[]=[];let vendors:Vendor[]=[];let heads:Head[]=[];
 if(s.mode==="live"){const supabase=await createSupabaseServerClient(); const [company,p,v,h]=await Promise.all([supabase.from("companies").select("state_code").eq("id",s.company.id).single(),supabase.from("payment_requests").select("*").eq("company_id",s.company.id).order("submitted_at",{ascending:false}),supabase.from("vendors").select("id,name,default_tds_section").eq("company_id",s.company.id).order("name"),supabase.from("boq_cost_heads").select("id,project_id,cost_code,title").eq("company_id",s.company.id).order("cost_code")]);
 if(company.error || p.error || v.error || h.error) throw new Error("Could not load payment information");
 needsState=!company.data.state_code;
 payments=p.data??[];vendors=v.data??[];heads=h.data??[];}
 const eligible=projects.filter(p=>can(s.grants,"payments.submit",p.id)||can(s.grants,"expenses.create",p.id));
 return <><PageHeader title="Payments & GST" subtitle="RA bills, GST, TDS, retention and bank disbursement."/>
 {s.mode==="demo"&&<DemoNotice>Live RA bills are not available in demo mode.</DemoNotice>}
 {needsState && <Panel className="mb-6">{can(s.grants,"company.manage") ? <StateCodeForm companyId={s.company.id}/> : <p className="p-5">Ask a company manager to set the GST state code before submitting bills.</p>}</Panel>}
 {!needsState&&eligible.length>0&&s.mode==="live"&&<Panel className="mb-6"><h2 className="border-b border-line px-5 py-3 font-semibold">Submit RA bill</h2><PaymentForm projects={eligible} vendors={vendors} heads={heads}/></Panel>}
 <Panel>{payments.length===0?<EmptyState title="No payment requests">Submitted RA bills will appear here.</EmptyState>:<div className="overflow-x-auto"><table className="w-full min-w-[980px] text-left text-sm"><thead className="border-b border-line bg-surface"><tr><th className="px-5 py-2.5">Bill</th><th className="px-3 py-2.5">Taxable</th><th className="px-3 py-2.5">GST</th><th className="px-3 py-2.5">TDS</th><th className="px-3 py-2.5">Retention</th><th className="px-3 py-2.5">Net payable</th><th className="px-3 py-2.5">Status</th><th className="px-5 py-2.5">Actions</th></tr></thead><tbody className="divide-y divide-line">{payments.map(p=><tr key={p.id}><td className="px-5 py-3"><p className="font-semibold text-ink">{p.bill_number}</p><p className="text-xs">{vendors.find(v=>v.id===p.vendor_id)?.name} · {p.invoice_date}</p><p className="text-xs text-ink-faint">{p.work_description}</p></td><td className="px-3 py-3">{formatPaymentINR(p.taxable_paise)}</td><td className="px-3 py-3">{formatPaymentINR(p.total_gst_paise)}</td><td className="px-3 py-3">{formatPaymentINR(p.tds_paise)}</td><td className="px-3 py-3">{formatPaymentINR(p.retention_paise)}</td><td className="px-3 py-3 font-semibold">{formatPaymentINR(p.net_payable_paise)}</td><td className="px-3 py-3"><Pill kind={p.status==="PAID"?"ok":p.status==="REJECTED"?"crit":p.status==="APPROVED"?"ok":"warn"}>{p.status.replace("_"," ")}</Pill></td><td className="px-5 py-3">{p.status==="PENDING_APPROVAL"&&can(s.grants,"payments.approve",p.project_id)&&<PaymentDecisionForm id={p.id}/>} {p.status==="APPROVED"&&can(s.grants,"payments.approve",p.project_id)&&<MarkPaidForm id={p.id}/>}</td></tr>)}</tbody></table></div>}</Panel></>;
}
