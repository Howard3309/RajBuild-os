import Link from "next/link";
import { Panel } from "@/components/ui";
import { exactINR, financialProjects, summarize, usage } from "@/lib/dashboard";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export async function FinancialPanel({ companyId }: { companyId: string }) {
  const db = await createSupabaseServerClient();
  const { data, error } = await db.rpc("dashboard_finance", { p_company: companyId });
  const result = financialProjects.safeParse(data);
  if (error || !result.success) {
    return <Panel className="mb-6 p-5"><p role="alert">Financial totals are unavailable. Refresh to retry.</p></Panel>;
  }
  const rows = result.data;
  if (!rows.length) return null;
  const t = summarize(rows);
  const metrics = [
    ["Revised budget", t.budgetCount ? exactINR(t.budget) : "Not set", `BOQ across ${t.budgetCount} of ${rows.length} projects`],
    ["Billed before GST", exactINR(t.billed), "Approved and paid invoices"],
    ["Paid", exactINR(t.paid), "Net disbursements"],
    ["Awaiting payment", exactINR(t.due), "Approved net amount"],
    ["Pending approval", exactINR(t.pending), "Net amount under review"],
  ];
  return <Panel className="mb-6 overflow-hidden">
    <header className="flex flex-wrap items-center justify-between gap-3 bg-navy-900 px-5 py-4 text-white">
      <div>
        <h2 className="text-lg font-semibold">Project finances</h2>
        <p className="text-xs opacity-80">All time · {rows.length} {rows.length === 1 ? "project" : "projects"} with financial access</p>
      </div>
      <div className="flex gap-4 text-sm font-semibold underline underline-offset-4">
        <Link href="/budgets">Budgets</Link><Link href="/payments">Payments</Link>
      </div>
    </header>
    <dl className="grid gap-px border-b border-line bg-line sm:grid-cols-2 xl:grid-cols-5">
      {metrics.map(([label, amount, description]) => <div className="bg-white p-4" key={label}>
        <dt className="text-sm font-medium text-ink-soft">{label}</dt>
        <dd className="mt-1 break-words text-lg font-bold tabular-nums">{amount}</dd>
        <dd className="mt-1 text-xs text-ink-faint">{description}</dd>
      </div>)}
    </dl>
    {t.over > 0 && <p className="bg-crit-bg px-5 py-3 text-sm font-semibold text-crit">{t.over} {t.over === 1 ? "project exceeds" : "projects exceed"} revised budget</p>}
    <div className="overflow-x-auto">
      <table className="w-full whitespace-nowrap text-right text-sm tabular-nums">
        <caption className="sr-only">Budget use and vendor bills by project, in rupees</caption>
        <thead className="bg-surface text-xs text-ink-soft"><tr>
          <th className="px-5 py-3 text-left">Project</th>
          {["Budget used", "Revised budget", "Open commitments", "Billed before GST", "Paid", "Awaiting payment", "Pending approval"].map(h =>
            <th className="px-4 py-3" key={h}>{h}</th>)}
        </tr></thead>
        <tbody className="divide-y divide-line">{rows.map(row => {
          const pct = usage(row);
          const over = row.budget !== null && row.billed > row.budget;
          return <tr key={row.id}>
            <th scope="row" className="max-w-64 whitespace-normal break-words px-5 py-4 text-left">
              <Link className="text-navy-700 underline underline-offset-2" href={`/projects/${row.id}`}>{row.name}</Link>
              <span className="block text-xs font-normal text-ink-faint">{row.code}</span>
            </th>
            <td className="px-4 py-3">{pct === null ? "No BOQ" : <>
              <span className={over ? "font-bold text-crit" : ""}>{pct}%{over && " · Over"}</span>
              <progress aria-label={`${row.name} budget used`} className={`mt-1 block h-2 w-24 ${over ? "accent-crit" : pct >= 85 ? "accent-warn" : "accent-ok"}`} max={100} value={Math.min(100,pct)}/>
            </>}</td>
            {([row.budget,row.committed,row.billed,row.paid,row.due,row.pending]).map((value,i) =>
              <td key={i} className="px-4 py-3">{value == null ? (i===1 ? "—" : "Not set") : exactINR(value)}</td>)}
          </tr>;
        })}</tbody>
      </table>
    </div>
    <footer className="space-y-1 border-t border-line px-5 py-3 text-xs leading-relaxed text-ink-soft">
      {t.orderCount > 0 && <p><Link href="/procurement" className="font-semibold underline">Open purchase orders</Link> · {exactINR(t.orders)} across {t.orderCount} projects with order access. Orders may overlap with invoices and are shown separately.</p>}
      <p>Budget use compares approved and paid bills before GST with revised BOQ. Net amounts include GST and deduct TDS and retention. Open commitments include active purchase and work orders when both are visible. Compare them separately with the budget because invoices can overlap. Labour wages are excluded.</p>
    </footer>
  </Panel>;
}
