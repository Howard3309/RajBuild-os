import type { Metadata } from "next";
import { Check } from "lucide-react";
import { requireSession } from "@/lib/session";
import { can, PERMISSION_DEFS, ROLE_KEYS, ROLE_TEMPLATES } from "@/lib/permissions";
import { Forbidden, PageHeader, Panel, Pill } from "@/components/ui";

export const metadata: Metadata = { title: "Roles" };

export default async function RolesPage() {
  const s = await requireSession();
  if (!can(s.grants, "roles.manage") && !can(s.grants, "members.manage")) return <Forbidden what="view roles" />;
  const roles = ROLE_KEYS.filter((k) => k !== "project_member");

  return (
    <>
      <PageHeader title="Roles and permissions" subtitle="Role templates available to every company. Company-wide permissions only apply when a role is held company-wide; on a single project a role grants project permissions only." />
      <Panel>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[980px] border-collapse text-left text-sm">
            <thead className="border-b border-line bg-surface text-xs text-ink-soft">
              <tr>
                <th className="sticky left-0 bg-surface px-5 py-3 font-semibold">Permission</th>
                {roles.map((k) => <th key={k} className="px-2 py-3 text-center font-semibold">{ROLE_TEMPLATES[k].name.replace("Developer / ", "")}</th>)}
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {PERMISSION_DEFS.map((p) => (
                <tr key={p.key}>
                  <th scope="row" className="sticky left-0 bg-white px-5 py-2.5 text-left font-normal">
                    <span className="text-ink">{p.label}</span> <Pill kind="neutral">{p.scope === "company" ? "Company" : "Project"}</Pill>
                  </th>
                  {roles.map((k) => (
                    <td key={k} className="px-2 py-2.5 text-center">
                      {(ROLE_TEMPLATES[k].permissions as readonly string[]).includes(p.key)
                        ? <Check size={16} className="mx-auto text-ok" aria-label="Allowed" /> : <span className="text-ink-faint/50" aria-label="Not allowed">–</span>}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="border-t border-line px-5 py-3 text-xs text-ink-faint">Templates are read-only for now. Custom company roles are enforced by the database policies already; the editor arrives in a later sprint. Payment approval and budget revision stay with the owner by default.</p>
      </Panel>
    </>
  );
}
