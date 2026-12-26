import { allOptions, registerPage, type PageQuery } from "@/lib/pagination";
import { RegisterPager } from "@/components/RegisterPager";
import { requireSession } from "@/lib/session";
import { can } from "@/lib/permissions";
import { listProjects } from "@/lib/projects";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { formatPaymentINR } from "@/lib/money";
import { DemoNotice, EmptyState, PageHeader, Panel, Pill } from "@/components/ui";
import { PurchaseRequestForm, PurchaseRequestDecisionForm, PurchaseOrderForm } from "../operations/OperationForms";

export default async function ProcurementPage({ searchParams }: {searchParams: Promise<PageQuery>}) {
  const query = await searchParams;
  const session = await requireSession();
  const header = <PageHeader title="Procurement" subtitle="Submit requests, review approvals and issue purchase orders." />;
  if (session.mode === "demo") return <>{header}<DemoNotice>Connect Supabase to manage purchase requests and orders.</DemoNotice></>;

  const supabase = await createSupabaseServerClient();
  const [projects, requests, orders, eligible, vendors] = await Promise.all([
    listProjects(session),
    registerPage(query.requests, (start,end) => supabase.from("purchase_requests").select("id,project_id,request_number,title,status,required_by", {count:"exact"}).eq("company_id", session.company.id).order("created_at", { ascending: false }).order("id").range(start,end)),
    registerPage(query.orders, (start,end) => supabase.from("purchase_orders").select("id,project_id,po_number,amount_paise,status", {count:"exact"}).eq("company_id", session.company.id).order("issued_at", { ascending: false }).order("id").range(start,end)),
    allOptions((start,end) => supabase.from("purchase_requests").select("id,project_id,request_number,title", {count:"exact"}).eq("company_id", session.company.id).eq("status","APPROVED").order("created_at", { ascending: false }).order("id").range(start,end)),
    allOptions((start,end) => supabase.from("vendors").select("id,name", {count:"exact"}).eq("company_id", session.company.id).order("name").order("id").range(start,end)),
  ]);

  const canManage = (projectId: string) => can(session.grants, "procurement.manage", projectId);
  const requestProjects = projects.filter((project) => canManage(project.id) || can(session.grants, "procurement.request", project.id));
  const projectCodes = new Map(projects.map((project) => [project.id, project.code]));
  const approved = eligible.filter((request) => canManage(request.project_id))
    .map((request) => ({ id: request.id, label: `${projectCodes.get(request.project_id) ?? ""} · ${request.request_number} · ${request.title}` }));

  return (
    <>
      {header}
      <div className="mb-6 grid gap-6 lg:grid-cols-2">
        {requestProjects.length > 0 && <Panel><h2 className="border-b border-line px-5 py-3 font-semibold">New purchase request</h2><PurchaseRequestForm projects={requestProjects} /></Panel>}
        {projects.some((project) => canManage(project.id)) && <Panel>
          <h2 className="border-b border-line px-5 py-3 font-semibold">Issue purchase order</h2>
          {approved.length === 0 ? <EmptyState title="No approved requests">Approve a request to issue its purchase order.</EmptyState>
            : vendors.length === 0 ? <EmptyState title="No vendors">Add a vendor before issuing an order.</EmptyState>
              : <PurchaseOrderForm requests={approved} vendors={vendors} />}
        </Panel>}
      </div>
      <div className="grid gap-6 lg:grid-cols-2">
        <Panel>
          <h2 id="requests" className="border-b border-line px-5 py-3 font-semibold">Purchase requests</h2>
          {requests.rows.length === 0 ? <EmptyState title="No requests">Requests for your projects will appear here.</EmptyState> : <ul className="divide-y divide-line">
            {requests.rows.map((request) => <li key={request.id} className="px-5 py-3">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <p className="font-semibold text-ink">{request.title}</p>
                  <p className="text-xs text-ink-faint">{projectCodes.get(request.project_id)} · {request.request_number}{request.required_by && ` · Required by ${request.required_by}`}</p>
                </div>
                <Pill kind={request.status === "REJECTED" ? "crit" : request.status === "SUBMITTED" ? "warn" : "neutral"}>{request.status.replaceAll("_", " ")}</Pill>
              </div>
              {request.status === "SUBMITTED" && canManage(request.project_id) && <PurchaseRequestDecisionForm id={request.id} />}
            </li>)}
          </ul>}
          <RegisterPager path="/procurement" label="Requests" field="requests" page={requests.page} total={requests.total} other={{orders: orders.page}} />
        </Panel>
        <Panel>
          <h2 id="orders" className="border-b border-line px-5 py-3 font-semibold">Purchase orders</h2>
          {orders.rows.length === 0 ? <EmptyState title="No purchase orders">Issued orders for your projects will appear here.</EmptyState> : <ul className="divide-y divide-line">
            {orders.rows.map((order) => <li key={order.id} className="flex justify-between gap-3 px-5 py-3">
              <div><p className="font-semibold text-ink">{order.po_number}</p><p className="text-xs text-ink-faint">{projectCodes.get(order.project_id)} · {order.status}</p></div>
              <p className="text-sm font-medium">{formatPaymentINR(order.amount_paise)}</p>
            </li>)}
          </ul>}
          <RegisterPager path="/procurement" label="Orders" field="orders" page={orders.page} total={orders.total} other={{requests: requests.page}} />
        </Panel>
      </div>
    </>
  );
}
