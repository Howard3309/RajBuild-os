"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireSession } from "@/lib/session";
import { can } from "@/lib/permissions";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export type ModuleActionState = { ok?: boolean; error?: string; message?: string } | undefined;

const projectIdSchema = z.string().uuid("Invalid project.");

const optionalDate = z.union([z.iso.date(),z.literal("")]).transform(value => value || null);
const milestoneInput = z.object({
  projectId: projectIdSchema,
  milestoneId: projectIdSchema.optional(),
  name: z.string().trim().min(2).max(160),
  startDate: optionalDate,
  dueDate: optionalDate,
  status: z.enum(["planned", "in_progress", "completed", "blocked"]),
  progress: z.union([z.literal("").transform(() => null), z.coerce.number().int().min(0).max(100)]),
});

export async function saveMilestone(_prev: ModuleActionState, form: FormData): Promise<ModuleActionState> {
  const s = await requireSession();
  if (s.mode === "demo") return { error: "Demo mode is read-only." };
  const parsed = milestoneInput.safeParse(Object.fromEntries(form));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const d = parsed.data;
  if (!can(s.grants, "projects.manage", d.projectId)) return { error: "You cannot manage milestones for this project." };
  if (d.startDate && (!d.dueDate || d.dueDate < d.startDate)) return { error: "Set a due date on or after the start date." };
  if (d.progress === 100 && d.status !== "completed") return { error: "Select Completed or lower progress below 100%." };
  if (d.progress && d.status === "planned") return { error: "Select In progress or Blocked to report work started." };
  const db = await createSupabaseServerClient();
  const fields = {
    name:d.name, start_date:d.startDate, due_date:d.dueDate, status:d.status,
    progress_pct:d.status==="completed" ? 100 : d.progress,
  };
  const result = d.milestoneId
    ? await db.from("project_milestones").update(fields).eq("company_id",s.company.id)
        .eq("project_id",d.projectId).eq("id",d.milestoneId).select("id").single()
    : await db.from("project_milestones").insert({...fields, company_id:s.company.id, project_id:d.projectId, created_by:s.user.id});
  if (result.error) return { error: result.error.message.includes("Reopen") ? result.error.message : result.error.code === "23505" ? "This name is already used." : "The milestone could not be saved." };
  const { error } = await db.from("project_activity").insert({
    company_id:s.company.id, project_id:d.projectId, actor_id:s.user.id,
    action:d.milestoneId ? "milestone_updated" : "milestone_created",
    summary:`${d.name} · ${d.status.replace("_"," ")}${fields.progress_pct === null ? "" : " · "+fields.progress_pct+"%"}`,
  });
  revalidatePath(`/projects/${d.projectId}`);
  return { ok: true, message: error ? "Milestone saved. Activity logging failed." : "Milestone saved." };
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
