import "server-only";
import { createSupabaseServerClient } from "./supabase/server";
import type { Session } from "./session";
import { DEMO_MEMBERS, DEMO_PROJECTS } from "./demo-data";
import { ROLE_KEYS, ROLE_TEMPLATES, type RoleKey } from "./permissions";
import { z } from "zod";

export type TeamMember = { id: string; name: string; email: string; companyRole: RoleKey; projects: { code: string; name: string; role: RoleKey }[]; status: "active" | "suspended" | "invited" };

const roleKey = z.enum(ROLE_KEYS);
const one = <T>(v: T | T[] | null | undefined): T | null => (Array.isArray(v) ? (v[0] ?? null) : (v ?? null));

export async function loadTeam(s: Session): Promise<{ members: TeamMember[]; projects: { id: string; code: string; name: string }[] }> {
  if (s.mode === "demo") {
    return {
      projects: DEMO_PROJECTS.map((p) => ({ id: p.id, code: p.code, name: p.name })),
      members: DEMO_MEMBERS.map((m) => ({
        id: m.id, name: m.name, email: m.email, companyRole: m.companyRole, status: m.status,
        projects: m.projectRoles.map((pr) => { const p = DEMO_PROJECTS.find((x) => x.id === pr.projectId)!; return { code: p.code, name: p.name, role: pr.roleKey }; }),
      })),
    };
  }
  const supabase = await createSupabaseServerClient();
  const cid = s.company.id;
  const [m, pm, pr] = await Promise.all([
    supabase.from("memberships").select("user_id, status, roles(key)").eq("company_id", cid),
    supabase.from("project_members").select("user_id, project_id, roles(key)").eq("company_id", cid),
    supabase.from("projects").select("id, code, name").eq("company_id", cid).order("code"),
  ]);
  const err = m.error ?? pm.error ?? pr.error;
  if (err) throw new Error(`Failed to load team: ${err.message}`);
  const memberRows = m.data ?? [];
  const projectMemberRows = pm.data ?? [];
  const projectRows = pr.data ?? [];
  const ids = memberRows.map((x) => x.user_id);
  const { data: profileRows, error: pErr } = await supabase.from("profiles").select("id, full_name, email").in("id", ids);
  if (pErr) throw new Error(`Failed to load profiles: ${pErr.message}`);

  const profiles = profileRows ?? [];
  return {
    projects: projectRows,
    members: memberRows.map((row) => {
      const prof = profiles.find((p) => p.id === row.user_id);
      const role = roleKey.safeParse(one(row.roles)?.key);
      return {
        id: row.user_id, name: prof?.full_name || prof?.email || "Unknown", email: prof?.email ?? "", status: row.status as "active" | "suspended",
        companyRole: role.success ? role.data : "project_member",
        projects: projectMemberRows.filter((x) => x.user_id === row.user_id).flatMap((x) => {
          const p = projectRows.find((y) => y.id === x.project_id); const k = roleKey.safeParse(one(x.roles)?.key);
          return p && k.success ? [{ code: p.code, name: p.name, role: k.data }] : [];
        }),
      };
    }),
  };
}

export const roleName = (k: RoleKey) => ROLE_TEMPLATES[k].name;
