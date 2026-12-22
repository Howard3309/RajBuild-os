"use server";

import { createHash, randomBytes } from "node:crypto";
import { headers } from "next/headers";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireSession } from "@/lib/session";
import { can, ROLE_KEYS, type RoleKey } from "@/lib/permissions";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export type InviteState = { ok?: boolean; error?: string; message?: string; link?: string } | undefined;

const schema = z.object({
  email: z.string().trim().toLowerCase().email("Enter a valid email address."),
  access: z.enum(["company", "projects"]),
  companyRole: z.enum(ROLE_KEYS),
  projectRole: z.enum(ROLE_KEYS),
  projectIds: z.array(z.string().min(1)).default([]),
});

export async function inviteEmployee(_prev: InviteState, form: FormData): Promise<InviteState> {
  const s = await requireSession();
  if (!can(s.grants, "members.invite")) return { error: "Your role cannot invite employees." };

  const parsed = schema.safeParse({
    email: form.get("email"), access: form.get("access"), companyRole: form.get("companyRole"),
    projectRole: form.get("projectRole"), projectIds: form.getAll("projectIds"),
  });
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const d = parsed.data;

  // Company-wide invitations carry the chosen role; project-limited ones carry a baseline role plus per-project roles.
  const companyRole: RoleKey = d.access === "company" ? d.companyRole : "project_member";
  if (companyRole === "owner" && !can(s.grants, "company.manage")) return { error: "Only an owner can invite someone as owner." };
  if (d.access === "projects") {
    if (d.projectIds.length === 0) return { error: "Choose at least one project." };
    if (d.projectRole === "owner") return { error: "The owner role cannot be limited to a project." };
  }

  if (s.mode === "demo") return { ok: true, message: `Demo only: invitation for ${d.email} was validated but nothing was stored or sent.` };

  const supabase = await createSupabaseServerClient();
  const wanted = [...new Set([companyRole, d.projectRole])];
  const { data: roles, error: rErr } = await supabase.from("roles").select("id, key").is("company_id", null).in("key", wanted);
  if (rErr || !roles) return { error: "Roles could not be loaded. Try again." };
  const roleId = (k: RoleKey) => roles.find((r) => r.key === k)?.id;

  let projectGrants: { project_id: string; role_id: string }[] = [];
  if (d.access === "projects") {
    const { data: visible, error: pErr } = await supabase.from("projects").select("id").eq("company_id", s.company.id).in("id", d.projectIds);
    if (pErr || !visible || visible.length !== new Set(d.projectIds).size) return { error: "One or more selected projects are not available to you." };
    const pr = roleId(d.projectRole);
    if (!pr) return { error: "Role not found." };
    projectGrants = visible.map((p) => ({ project_id: p.id, role_id: pr }));
  }
  const cr = roleId(companyRole);
  if (!cr) return { error: "Role not found." };

  // The token is shown once and stored only as a SHA-256 hash.
  const token = randomBytes(32).toString("base64url");
  const { error } = await supabase.from("invitations").insert({
    company_id: s.company.id, email: d.email, role_id: cr, project_grants: projectGrants,
    token_hash: createHash("sha256").update(token).digest("hex"), invited_by: s.user.id,
  });
  if (error) {
    if (error.code === "23505") return { error: `${d.email} already has a pending invitation. Revoke it first to send a new one.` };
    return { error: "The invitation could not be created. Check your access and try again." };
  }

  const h = await headers();
  const origin = `${h.get("x-forwarded-proto") ?? "https"}://${h.get("host")}`;
  revalidatePath("/team");
  return { ok: true, message: `Invitation created for ${d.email}. Email delivery is not configured yet, so send them this link yourself. It works once, for that email address only, for 7 days.`, link: `${origin}/accept-invite?token=${token}` };
}
