import type { Metadata } from "next";
import { requireSession } from "@/lib/session";
import { can } from "@/lib/permissions";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { DEMO_AUDIT } from "@/lib/demo-data";
import { DemoNotice, EmptyState, Forbidden, PageHeader, Panel, Pill } from "@/components/ui";

export const metadata: Metadata = { title: "Audit log" };

type Row = { id: number; at: string; actor: string; action: string; table: string; summary: string };

const fmt = (iso: string) => new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kolkata" }).format(new Date(iso));

export default async function AuditPage() {
  const s = await requireSession();
  if (!can(s.grants, "audit.view")) return <Forbidden what="view the audit log" />;

  let rows: Row[];
  if (s.mode === "demo") {
    rows = DEMO_AUDIT;
  } else {
    const supabase = await createSupabaseServerClient();
    const { data, error } = await supabase.rpc("audit_register", { p_company: s.company.id })
      .select("id, created_at, actor_id, action, table_name")
      .order("created_at", { ascending: false }).order("id", { ascending: false });
    if (error) throw new Error(`Failed to load audit log: ${error.message}`);
    if (!Array.isArray(data)) throw new Error("Invalid audit response");
    const actorIds = [...new Set(data.map((r) => r.actor_id).filter((x): x is string => Boolean(x)))];
    const { data: profiles } = actorIds.length ? await supabase.from("profiles").select("id, full_name, email").in("id", actorIds) : { data: [] };
    rows = data.map((r) => {
      const p = profiles?.find((x) => x.id === r.actor_id);
      return { id: r.id, at: r.created_at, actor: p?.full_name || p?.email || "System", action: r.action, table: r.table_name, summary: `${r.action.toLowerCase()} on ${r.table_name.replaceAll("_", " ")}` };
    });
  }

  return (
    <>
      <PageHeader title="Audit log" subtitle="Who changed what, newest first. Entries cannot be edited or deleted." />
      {s.mode === "demo" && <DemoNotice>Sample entries.</DemoNotice>}
      <Panel>
        {rows.length === 0 ? <EmptyState title="Nothing recorded yet">Changes to projects, roles and access will appear here.</EmptyState> : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] text-left text-sm">
              <thead className="border-b border-line bg-surface text-xs text-ink-soft"><tr><th className="px-5 py-2.5 font-semibold">When</th><th className="px-3 py-2.5 font-semibold">Who</th><th className="px-3 py-2.5 font-semibold">Action</th><th className="px-5 py-2.5 font-semibold">Detail</th></tr></thead>
              <tbody className="divide-y divide-line">
                {rows.map((r) => (
                  <tr key={r.id}>
                    <td className="whitespace-nowrap px-5 py-3 text-ink-soft">{fmt(r.at)}</td>
                    <td className="px-3 py-3 font-medium text-ink">{r.actor}</td>
                    <td className="px-3 py-3"><Pill kind={r.action === "DELETE" ? "crit" : r.action === "UPDATE" ? "warn" : "ok"}>{r.action === "INSERT" ? "Created" : r.action === "UPDATE" ? "Changed" : "Deleted"}</Pill></td>
                    <td className="px-5 py-3 text-ink-soft">{r.summary}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
    </>
  );
}
