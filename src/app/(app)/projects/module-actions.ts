"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireSession } from "@/lib/session";
import { can } from "@/lib/permissions";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export type ModuleActionState = { ok?: boolean; error?: string; message?: string } | undefined;

const projectIdSchema = z.string().uuid("Invalid project.");

export async function addMilestone(_prev: ModuleActionState, form: FormData): Promise<ModuleActionState> {
  const s = await requireSession();
  if (s.mode === "demo") return { error: "Demo mode is read-only." };
  const parsed = z.object({
    projectId: projectIdSchema,
    name: z.string().trim().min(2).max(160),
    dueDate: z.string().optional().transform((v) => v || null),
    status: z.enum(["planned", "in_progress", "completed", "blocked"]),
  }).safeParse({ projectId: form.get("projectId"), name: form.get("name"), dueDate: form.get("dueDate"), status: form.get("status") });
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  if (!can(s.grants, "projects.manage", parsed.data.projectId)) return { error: "You cannot manage milestones for this project." };

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.from("project_milestones").insert({
    company_id: s.company.id, project_id: parsed.data.projectId, name: parsed.data.name,
    due_date: parsed.data.dueDate, status: parsed.data.status,
    completed_at: parsed.data.status === "completed" ? new Date().toISOString() : null,
    created_by: s.user.id,
  });
  if (error) {
    if (error.code === "23505") return { error: "A milestone with this name already exists." };
    return { error: "The milestone could not be created." };
  }
  await supabase.from("project_activity").insert({
    company_id: s.company.id, project_id: parsed.data.projectId, actor_id: s.user.id,
    action: "milestone_created", summary: `Created milestone ${parsed.data.name}`,
  });
  revalidatePath(`/projects/${parsed.data.projectId}`);
  return { ok: true, message: "Milestone added." };
}

export async function updateMilestoneStatus(_prev: ModuleActionState, form: FormData): Promise<ModuleActionState> {
  const s = await requireSession();
  if (s.mode === "demo") return { error: "Demo mode is read-only." };
  const parsed = z.object({
    projectId: projectIdSchema,
    milestoneId: projectIdSchema,
    status: z.enum(["planned", "in_progress", "completed", "blocked"]),
  }).safeParse({ projectId: form.get("projectId"), milestoneId: form.get("milestoneId"), status: form.get("status") });
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  if (!can(s.grants, "projects.manage", parsed.data.projectId)) return { error: "You cannot manage milestones for this project." };

  const supabase = await createSupabaseServerClient();
  const { data: milestone } = await supabase.from("project_milestones").select("name").eq("id", parsed.data.milestoneId).eq("project_id", parsed.data.projectId).maybeSingle();
  const { error } = await supabase.from("project_milestones").update({
    status: parsed.data.status,
    completed_at: parsed.data.status === "completed" ? new Date().toISOString() : null,
  }).eq("id", parsed.data.milestoneId).eq("project_id", parsed.data.projectId);
  if (error) return { error: "The milestone status could not be updated." };
  await supabase.from("project_activity").insert({
    company_id: s.company.id, project_id: parsed.data.projectId, actor_id: s.user.id,
    action: "milestone_updated", summary: `Changed milestone ${milestone?.name ?? "status"} to ${parsed.data.status}`,
  });
  revalidatePath(`/projects/${parsed.data.projectId}`);
  return { ok: true, message: "Milestone status updated." };
}

export async function addProjectDocument(_prev: ModuleActionState, form: FormData): Promise<ModuleActionState> {
  const s = await requireSession();
  if (s.mode === "demo") return { error: "Demo mode is read-only." };
  const parsed = z.object({
    projectId: projectIdSchema,
    title: z.string().trim().min(2).max(160),
    documentType: z.enum(["drawing", "contract", "permit", "report", "other"]),
    externalUrl: z.string().trim().url().refine((v) => v.startsWith("https://"), "Use a secure HTTPS document URL."),
  }).safeParse({ projectId: form.get("projectId"), title: form.get("title"), documentType: form.get("documentType"), externalUrl: form.get("externalUrl") });
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  if (!can(s.grants, "documents.manage", parsed.data.projectId)) return { error: "You cannot manage documents for this project." };

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.from("project_documents").insert({
    company_id: s.company.id, project_id: parsed.data.projectId, title: parsed.data.title,
    document_type: parsed.data.documentType, external_url: parsed.data.externalUrl,
    uploaded_by: s.user.id,
  });
  if (error) return { error: "The document reference could not be added." };
  revalidatePath(`/projects/${parsed.data.projectId}`);
  return { ok: true, message: "Document reference added." };
}

export async function assignProjectTeamMember(_prev: ModuleActionState, form: FormData): Promise<ModuleActionState> {
  const s = await requireSession();
  if (s.mode === "demo") return { error: "Demo mode is read-only." };
  const parsed = z.object({
    projectId: projectIdSchema,
    userId: projectIdSchema,
    roleKey: z.enum(["project_manager", "accountant", "site_engineer", "hr_labour_manager", "procurement_manager", "store_manager"]),
  }).safeParse({ projectId: form.get("projectId"), userId: form.get("userId"), roleKey: form.get("roleKey") });
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  if (!can(s.grants, "members.manage")) return { error: "Only a member manager can assign project teams." };

  const supabase = await createSupabaseServerClient();
  const [{ data: role }, { data: membership }] = await Promise.all([
    supabase.from("roles").select("id").eq("key", parsed.data.roleKey).is("company_id", null).maybeSingle(),
    supabase.from("memberships").select("user_id").eq("company_id", s.company.id).eq("user_id", parsed.data.userId).eq("status", "active").maybeSingle(),
  ]);
  if (!role || !membership) return { error: "The employee or role is not available." };
  const { error } = await supabase.from("project_members").upsert({
    company_id: s.company.id, project_id: parsed.data.projectId,
    user_id: parsed.data.userId, role_id: role.id,
  }, { onConflict: "project_id,user_id" });
  if (error) return { error: "The employee could not be assigned." };
  await supabase.from("project_activity").insert({
    company_id: s.company.id, project_id: parsed.data.projectId, actor_id: s.user.id,
    action: "team_assigned", summary: `Assigned an employee as ${parsed.data.roleKey}`,
  });
  revalidatePath(`/projects/${parsed.data.projectId}`);
  revalidatePath("/team");
  return { ok: true, message: "Project team assignment saved." };
}
