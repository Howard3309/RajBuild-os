import "server-only";
import { allOptions } from "./pagination";
import { cache } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { isDemoAllowed, isLiveMode } from "./env";
import { createSupabaseServerClient } from "./supabase/server";
import { DEMO_COMPANY, DEMO_MEMBERS, DEMO_PERSONAS, demoGrants, isDemoPersona } from "./demo-data";
import { ROLE_KEYS, type Grant, type RoleKey } from "./permissions";

export const DEMO_COOKIE = "rb_demo";

export type Session = {
  mode: "demo" | "live";
  user: { id: string; name: string; email: string };
  company: { id: string; name: string };
  companies: { id: string; name: string }[];
  grants: Grant[];
};

const roleKey = z.enum(ROLE_KEYS);
const one = <T>(v: T | T[] | null | undefined): T | null => (Array.isArray(v) ? (v[0] ?? null) : (v ?? null));

export const getSession = cache(async (): Promise<Session | null> => {
  if (!isLiveMode) {
    if (!isDemoAllowed) return null;
    const persona = (await cookies()).get(DEMO_COOKIE)?.value;
    if (!isDemoPersona(persona)) return null;
    const member = DEMO_MEMBERS.find((m) => m.id === DEMO_PERSONAS[persona].memberId)!;
    return { mode: "demo", user: { id: member.id, name: member.name, email: member.email }, company: DEMO_COMPANY, companies: [DEMO_COMPANY], grants: demoGrants(member.id) };
  }

  const supabase = await createSupabaseServerClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return null;

  const [{ data: profile }, memberships, projectRoles] = await Promise.all([
    supabase.from("profiles").select("full_name, email").eq("id", auth.user.id).maybeSingle(),
    allOptions((start,end) => supabase.from("memberships").select("company_id, companies(name), roles(key)", {count:"exact"})
      .eq("user_id", auth.user.id).eq("status", "active").order("created_at").order("company_id").range(start,end)),
    allOptions((start,end) => supabase.from("project_members").select("company_id, project_id, roles(key)", {count:"exact"})
      .eq("user_id", auth.user.id).order("project_id").range(start,end)),
  ]);
  if (!memberships?.length) return null;

  // Active company: the one in the rb_company cookie if the user belongs to it, otherwise the first membership.
  const wanted = (await cookies()).get("rb_company")?.value;
  const active = memberships.find((m) => m.company_id === wanted) ?? memberships[0];
  const grants: Grant[] = [];
  const companyRole = roleKey.safeParse(one(active.roles)?.key);
  if (companyRole.success) grants.push({ roleKey: companyRole.data, projectId: null });
  for (const p of projectRoles ?? []) {
    const k = roleKey.safeParse(one(p.roles)?.key);
    if (p.company_id === active.company_id && k.success) grants.push({ roleKey: k.data as RoleKey, projectId: p.project_id });
  }
  return {
    mode: "live",
    user: { id: auth.user.id, name: profile?.full_name || auth.user.email || "User", email: profile?.email ?? auth.user.email ?? "" },
    company: { id: active.company_id, name: one(active.companies)?.name ?? "Company" },
    companies: memberships.map((membership) => ({ id: membership.company_id, name: one(membership.companies)?.name ?? "Company" })),
    grants,
  };
});

export async function requireSession(): Promise<Session> {
  const s = await getSession();
  if (!s) {
    if (isLiveMode) {
      const supabase = await createSupabaseServerClient();
      const { data } = await supabase.auth.getUser();
      if (data.user) redirect("/onboarding");
    }
    redirect("/sign-in");
  }
  return s;
}
