import type { Metadata } from "next";
import { requireSession } from "@/lib/session";
import { can } from "@/lib/permissions";
import { loadTeam, roleName } from "@/lib/team";
import { DemoNotice, Forbidden, PageHeader, Panel, Pill } from "@/components/ui";
import { InviteForm } from "./InviteForm";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Team" };

export default async function TeamPage() {
  const s = await requireSession();
  if (!can(s.grants, "members.invite") && !can(s.grants, "members.manage")) return <Forbidden what="view or invite employees" />;
  const { members, projects } = await loadTeam(s);
  let pendingInvitations: { id: string; email: string; status: string; expires_at: string }[] = [];
  if (s.mode === "live") {
    const supabase = await createSupabaseServerClient();
    const { data, error } = await supabase.from("invitations").select("id,email,status,expires_at").eq("company_id", s.company.id).eq("status","pending").order("created_at",{ascending:false});
    if (error) throw new Error("Pending invitations could not be loaded.");
    pendingInvitations = data ?? [];
  }

  return (
    <>
      <PageHeader title="Team" subtitle="Each employee has their own login and their own roles. Access can cover the whole company or only chosen projects." />
      {s.mode === "demo" && <DemoNotice>Sample team. Invitations are validated but not stored in demo mode.</DemoNotice>}
      {pendingInvitations.length > 0 && (
        <Panel className="mb-6">
          <h2 className="border-b border-line px-5 py-3 text-base font-semibold text-ink">Pending invitations</h2>
          <ul className="divide-y divide-line">
            {pendingInvitations.map((invitation) => (
              <li key={invitation.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3">
                <span className="text-sm font-medium text-ink">{invitation.email}</span>
                <Pill kind="warn">Expires {new Date(invitation.expires_at).toLocaleDateString("en-IN")}</Pill>
              </li>
            ))}
          </ul>
        </Panel>
      )}
      <Panel className="mb-6">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] text-left text-sm">
            <thead className="border-b border-line bg-surface text-xs text-ink-soft">
              <tr><th className="px-5 py-2.5 font-semibold">Employee</th><th className="px-3 py-2.5 font-semibold">Company role</th><th className="px-3 py-2.5 font-semibold">Project access</th><th className="px-5 py-2.5 font-semibold">Status</th></tr>
            </thead>
            <tbody className="divide-y divide-line">
              {members.map((m) => (
                <tr key={m.id}>
                  <td className="px-5 py-3"><div className="font-semibold text-ink">{m.name}</div><div className="text-xs text-ink-faint">{m.email}</div></td>
                  <td className="px-3 py-3 text-ink-soft">{m.companyRole === "project_member" ? "No company-wide access" : roleName(m.companyRole)}</td>
                  <td className="px-3 py-3 text-ink-soft">
                    {m.projects.length === 0 ? (m.companyRole === "project_member" ? "None yet" : "All projects") :
                      <ul className="space-y-0.5">{m.projects.map((p) => <li key={p.code}>{p.name}: <span className="text-ink">{roleName(p.role)}</span></li>)}</ul>}
                  </td>
                  <td className="px-5 py-3"><Pill kind={m.status === "active" ? "ok" : "warn"}>{m.status === "active" ? "Active" : m.status === "invited" ? "Invited" : "Suspended"}</Pill></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>
      {can(s.grants, "members.invite") && (
        <Panel>
          <h2 className="border-b border-line px-5 py-3 text-base font-semibold text-ink">Invite an employee</h2>
          <InviteForm projects={projects} canInviteOwner={can(s.grants, "company.manage")} />
        </Panel>
      )}
    </>
  );
}
