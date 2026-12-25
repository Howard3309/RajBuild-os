"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireSession } from "@/lib/session";
import { can } from "@/lib/permissions";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { rupees } from "@/lib/money";

export type ProjectFormState = { ok?: boolean; error?: string; message?: string } | undefined;

const schema = z.object({
  code: z.string().trim().min(2, "Project code needs at least 2 characters.").max(24),
  name: z.string().trim().min(2, "Project name needs at least 2 characters.").max(160),
  location: z.string().trim().max(160).optional(),
  status: z.enum(["planning", "active", "on_hold", "completed"]),
  progress: z.coerce.number().int().min(0).max(100).optional(),
  reraNumber: z.string().trim().max(80).optional(),
  stateCode: z.string().trim().regex(/^[0-9]{2}$/).optional().or(z.literal("")),
  stateName: z.string().trim().max(80).optional(),
  projectType: z.enum(["RESIDENTIAL_HIGHRISE","COMMERCIAL_PARK","INDUSTRIAL_LOGISTICS","VILLA_TOWNSHIP"]).optional(),
  startDate: z.string().optional().transform((v) => (v ? v : null)),
  targetEndDate: z.string().optional().transform((v) => (v ? v : null)),
  contractValueCrore: z.string().optional().transform((v) => (v ? Number(v) : null)).refine((v) => v === null || (Number.isFinite(v) && v >= 0), "Contract value must be zero or more."),
});

export async function createProject(_prev: ProjectFormState, form: FormData): Promise<ProjectFormState> {
  const s = await requireSession();
  if (!can(s.grants, "projects.create")) return { error: "Your role cannot create projects." };

  const parsed = schema.safeParse(Object.fromEntries(form));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const d = parsed.data;
  if (d.startDate && d.targetEndDate && d.targetEndDate < d.startDate) return { error: "Target end date must be after the start date." };
  if (s.mode === "demo") return { ok: true, message: `Demo only: ${d.code} was validated but not saved.` };

  if (d.contractValueCrore !== null && !can(s.grants, "budget.view")) return { error: "Budget access is required to set a contract value." };
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.from("projects").insert({
    company_id: s.company.id, code: d.code, name: d.name, location: d.location || null, status: d.status,
    progress_pct: d.progress ?? 0,
    rera_number: d.reraNumber || null, state_code: d.stateCode || null, state_name: d.stateName || null,
    project_type: d.projectType ?? "RESIDENTIAL_HIGHRISE",
    start_date: d.startDate, target_end_date: d.targetEndDate,
    contract_value_paise: d.contractValueCrore === null ? null : rupees(d.contractValueCrore * 10_000_000),
    created_by: s.user.id,
  });
  if (error) {
    if (error.code === "23505") return { error: `A project with code ${d.code} already exists.` };
    return { error: "The project could not be saved. Check your access and try again." };
  }
  revalidatePath("/projects");
  revalidatePath("/dashboard");
  revalidatePath("/budgets");
  revalidatePath("/payments");
  return { ok: true, message: `Project ${d.code} created.` };
}

export async function updateProject(_prev: ProjectFormState, form: FormData): Promise<ProjectFormState> {
  const s = await requireSession();
  if (s.mode === "demo") return { error: "Demo mode is read-only. Connect Supabase to edit projects." };

  const base = schema.extend({ id: z.string().uuid("Invalid project.") });
  const parsed = base.safeParse(Object.fromEntries(form));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const d = parsed.data;
  if (!can(s.grants, "projects.manage", d.id)) return { error: "Your role cannot edit this project." };
  if (d.startDate && d.targetEndDate && d.targetEndDate < d.startDate) return { error: "Target end date must be after the start date." };

  const supabase = await createSupabaseServerClient();
  const changePrice = form.has("contractValueCrore");
  if (changePrice && !can(s.grants, "budget.view", d.id)) return { error: "Budget access is required to set a contract value." };
  const { error } = await supabase.from("projects").update({
    code: d.code, name: d.name, location: d.location || null, status: d.status, progress_pct: d.progress ?? 0,
    rera_number: d.reraNumber || null, state_code: d.stateCode || null, state_name: d.stateName || null,
    project_type: d.projectType ?? "RESIDENTIAL_HIGHRISE",
    start_date: d.startDate, target_end_date: d.targetEndDate,
    ...(changePrice ? {
      contract_value_paise: d.contractValueCrore === null ? null : rupees(d.contractValueCrore * 10_000_000),
    } : {}),
  }).eq("id", d.id).eq("company_id", s.company.id).select("id").single();
  if (error) {
    if (error.code === "23505") return { error: `A project with code ${d.code} already exists.` };
    return { error: error.message.includes("Finish all tasks") ? error.message : "The project could not be updated." };
  }
  const { error: logError } = await supabase.from("project_activity").insert({
    company_id: s.company.id, project_id: d.id, actor_id: s.user.id,
    action: "project_updated", summary: `Updated project ${d.code}`,
  });
  revalidatePath("/projects");
  revalidatePath(`/projects/${d.id}`);
  revalidatePath("/dashboard");
  revalidatePath("/budgets");
  revalidatePath("/payments");
  return { ok: true, message: logError ? "Project updated. Activity logging failed." : `Project ${d.code} updated.` };
}
