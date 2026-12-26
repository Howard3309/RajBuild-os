import { requireSession } from "@/lib/session";
import { can } from "@/lib/permissions";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { formatPaymentINR } from "@/lib/money";
import { headOptions, projectOptions } from "@/lib/finance-options";
import { allOptions, registerPage, type PageQuery } from "@/lib/pagination";
import { RegisterPager } from "@/components/RegisterPager";
import { DemoNotice, EmptyState, PageHeader, Panel, Pill } from "@/components/ui";
import { StateCodeForm, PaymentForm, PaymentDecisionForm, MarkPaidForm } from "../construction/ConstructionForms";

export default async function PaymentsPage({ searchParams }: { searchParams: Promise<PageQuery> }) {
  const s = await requireSession();
  const header = <PageHeader title="Payments & GST" subtitle="RA bills, GST, TDS, retention and bank disbursement." />;
  if (s.mode === "demo") return <>{header}<DemoNotice>Live RA bills are not available in demo mode.</DemoNotice></>;

  const query = await searchParams;
  const db = await createSupabaseServerClient();
  const companyId = s.company.id;
  const [company, projects, payments, vendors, heads] = await Promise.all([
    db.from("companies").select("state_code").eq("id", companyId).single(),
    projectOptions(db, companyId),
    registerPage(query.page, (start, end) => db.from("payment_requests")
      .select("id,bill_number,invoice_date,vendor_id,work_description,taxable_paise,total_gst_paise,tds_paise,retention_paise,net_payable_paise,status,project_id,utr_reference,transferred_paise", { count: "exact" })
      .eq("company_id", companyId).order("submitted_at", { ascending: false }).order("id", { ascending: false })
      .range(start, end)),
    allOptions((start, end) => db.from("vendors")
      .select("id,name,default_tds_section", { count: "exact" }).eq("company_id", companyId)
      .order("name").order("id").range(start, end)),
    headOptions(db, companyId),
  ]);
  if (company.error) throw new Error("Could not load payment information");
  const eligible = projects.filter(p => can(s.grants, "payments.submit", p.id) || can(s.grants, "expenses.create", p.id));
  const projectCodes = new Map(projects.map(p => [p.id, p.code]));
  const vendorNames = new Map(vendors.map(v => [v.id, v.name]));

  return <>
    {header}
    {!company.data.state_code ? <Panel className="mb-6">
      {can(s.grants, "company.manage") ? <StateCodeForm companyId={companyId} />
        : <p className="p-5">Ask a company manager to set the GST state code before submitting bills.</p>}
    </Panel> : eligible.length > 0 && <Panel className="mb-6">
      <h2 className="border-b border-line px-5 py-3 font-semibold">Submit RA bill</h2>
      <PaymentForm projects={eligible} vendors={vendors} heads={heads} />
    </Panel>}
    <div id="page" className="scroll-mt-6">
      <Panel>
        {payments.total === 0 ? <EmptyState title="No payment requests">Submitted RA bills will appear here.</EmptyState> :
          <div className="overflow-x-auto">
            <table className="w-full min-w-[980px] text-left text-sm">
              <thead className="border-b border-line bg-surface"><tr>
                {["Bill","Taxable","GST","TDS","Retention","Net payable","Status","Actions"].map(label =>
                  <th className="px-3 py-2.5" key={label}>{label}</th>)}
              </tr></thead>
              <tbody className="divide-y divide-line">{payments.rows.map(p => <tr key={p.id}>
                <td className="px-3 py-3">
                  <p className="font-semibold text-ink">{p.bill_number} · {projectCodes.get(p.project_id)}</p>
                  <p className="text-xs">{vendorNames.get(p.vendor_id)} · {p.invoice_date}</p>
                  <p className="text-xs text-ink-faint">{p.work_description}</p>
                </td>
                <td className="px-3 py-3">{formatPaymentINR(p.taxable_paise)}</td>
                <td className="px-3 py-3">{formatPaymentINR(p.total_gst_paise)}</td>
                <td className="px-3 py-3">{formatPaymentINR(p.tds_paise)}</td>
                <td className="px-3 py-3">{formatPaymentINR(p.retention_paise)}</td>
                <td className="px-3 py-3 font-semibold">{formatPaymentINR(p.net_payable_paise)}</td>
                <td className="px-3 py-3"><Pill kind={p.status==="PAID"?"ok":p.status==="REJECTED"?"crit":p.status==="APPROVED"?"ok":"warn"}>{p.status.replace("_"," ")}</Pill>{p.status==="PAID" && <p>{p.utr_reference} · {p.transferred_paise===p.net_payable_paise?"Matched":"Review transfer"}</p>}</td>
                <td className="px-5 py-3">
                  {p.status==="PENDING_APPROVAL" && can(s.grants,"payments.approve",p.project_id) && <PaymentDecisionForm id={p.id} />}
                  {p.status==="APPROVED" && can(s.grants,"payments.approve",p.project_id) && <MarkPaidForm id={p.id} />}
                </td>
              </tr>)}</tbody>
            </table>
          </div>}
        <RegisterPager path="/payments" label="Payment requests" field="page" page={payments.page} total={payments.total} />
      </Panel>
    </div>
  </>;
}
