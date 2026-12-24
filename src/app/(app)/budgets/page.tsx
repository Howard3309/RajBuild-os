import { requireSession } from "@/lib/session";
import { can } from "@/lib/permissions";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { formatPaymentINR } from "@/lib/money";
import { headOptions, projectOptions } from "@/lib/finance-options";
import { registerPage, type PageQuery } from "@/lib/pagination";
import { RegisterPager } from "@/components/RegisterPager";
import { DemoNotice, EmptyState, PageHeader, Panel, Pill } from "@/components/ui";
import { BudgetRevisionForm, BudgetDecisionForm } from "../construction/ConstructionForms";

type Head = {
  id: string; project_id: string; cost_code: string; title: string;
  original_budget_paise: number | null; approved_amendments_paise: number | null; revised_budget_paise: number | null;
};

export default async function BudgetsPage({ searchParams }: { searchParams: Promise<PageQuery> }) {
  const s = await requireSession();
  const header = <PageHeader title="BOQ & budgets" subtitle="Cost heads and authorised budget revisions." />;
  if (s.mode === "demo") return <>{header}<DemoNotice>Budget records are live-database only in this module.</DemoNotice></>;

  const query = await searchParams;
  const db = await createSupabaseServerClient();
  const companyId = s.company.id;
  const [projects, heads, revisions, options] = await Promise.all([
    projectOptions(db, companyId),
    registerPage<Head>(query.heads, (start, end) => db.rpc("boq_register", {p_company:companyId}, {count:"exact"})
      .order("cost_code").order("id").range(start, end)),
    registerPage(query.revisions, (start, end) => db.from("budget_revisions")
      .select("id,revision_number,delta_paise,justification,status,project_id", {count:"exact"})
      .eq("company_id", companyId).order("submitted_at", {ascending:false}).order("id", {ascending:false})
      .range(start, end)),
    headOptions(db, companyId),
  ]);
  const eligible = projects.filter(p => can(s.grants,"budget.propose",p.id) || can(s.grants,"budget.manage",p.id));
  const projectCodes = new Map(projects.map(p => [p.id,p.code]));
  return <>
    {header}
    {eligible.length > 0 && <Panel className="mb-6">
      <h2 className="border-b border-line px-5 py-3 font-semibold">Propose budget revision</h2>
      <BudgetRevisionForm projects={eligible} heads={options} />
    </Panel>}
    <div className="grid items-start gap-6 lg:grid-cols-2">
      <Panel>
        <h2 id="heads" className="scroll-mt-6 border-b border-line px-5 py-3 font-semibold">BOQ cost heads</h2>
        {heads.total === 0 ? <EmptyState title="No cost heads">Enter a contract value on the project to create its first BOQ.</EmptyState> :
          <ul className="divide-y divide-line">{heads.rows.map(h => <li key={h.id} className="px-5 py-3">
            <p className="font-semibold text-ink">{projectCodes.get(h.project_id)} · {h.cost_code} - {h.title}</p>
            {can(s.grants, "budget.view", h.project_id) && h.original_budget_paise !== null &&
              h.revised_budget_paise !== null && h.approved_amendments_paise !== null && <>
              <p className="mt-1 text-sm text-ink-soft">Original {formatPaymentINR(h.original_budget_paise)} · Revised {formatPaymentINR(h.revised_budget_paise)}</p>
              <p className="text-xs text-ink-faint">Approved amendments {formatPaymentINR(h.approved_amendments_paise)}</p>
            </>}
          </li>)}</ul>}
        <RegisterPager label="BOQ cost heads" path="/budgets" field="heads" page={heads.page} total={heads.total} other={{revisions:revisions.page}} />
      </Panel>
      <Panel>
        <h2 id="revisions" className="scroll-mt-6 border-b border-line px-5 py-3 font-semibold">Revision queue</h2>
        {revisions.total === 0 ? <EmptyState title="No budget revisions">Proposals and decisions will appear here.</EmptyState> :
          <ul className="divide-y divide-line">{revisions.rows.map(r => <li key={r.id} className="px-5 py-3">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <p className="font-semibold text-ink">{projectCodes.get(r.project_id)} · {r.revision_number}</p>
                <p className="text-sm text-ink-soft">{r.delta_paise>=0?"+":""}{formatPaymentINR(r.delta_paise)}</p>
                <p className="mt-1 text-xs text-ink-faint">{r.justification}</p>
              </div>
              <Pill kind={r.status==="APPROVED"?"ok":r.status==="REJECTED"?"crit":"warn"}>{r.status.replace("_"," ")}</Pill>
            </div>
            {r.status==="PENDING_APPROVAL" && can(s.grants,"budget.manage",r.project_id) &&
              <div className="mt-3"><BudgetDecisionForm id={r.id} /></div>}
          </li>)}</ul>}
        <RegisterPager label="Budget revisions" path="/budgets" field="revisions" page={revisions.page} total={revisions.total} other={{heads:heads.page}} />
      </Panel>
    </div>
  </>;
}
