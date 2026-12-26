"use server";

import { revalidatePath } from "next/cache";
import { allOptions } from "@/lib/pagination";
import { z } from "zod";
import { requireSession } from "@/lib/session";
import { can } from "@/lib/permissions";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { calculateScheduleProposal } from "@/lib/task-schedule";

export type TaskActionState = { ok?: boolean; error?: string; message?: string } | undefined;

const uuid = z.string().uuid("Invalid project or task.");
const date = z.iso.date();
const taskFields = z.object({
  projectId: uuid,
  title: z.string().trim().min(2).max(160),
  description: z.string().trim().max(2000),
  ownerUserId: uuid,
  startDate: date,
  endDate: date,
  parentTaskId: z.union([uuid, z.literal("")]).transform((value) => value || null),
});

function scheduleError(message: string) {
  if (/Only an owner|Reopen the project|Correct the subtasks/.test(message)) return message;
  if (message.includes("earlier tasks")) return "Finish the earlier tasks first.";
  if (message.includes("break a dependency")) return "Those dates would break a dependency on the parent task.";
  if(message.includes("dependency type"))return message;
  if (message.includes("cycle")) return "That dependency would create a loop.";
  if (message.includes("start after its predecessor")) return "The task must start after its predecessor finishes.";
  return "The task could not be saved. Check your project access and try again.";
}

export async function createProjectTask(_prev: TaskActionState, form: FormData): Promise<TaskActionState> {
  const session = await requireSession();
  if (session.mode === "demo") return { error: "Demo mode is read-only." };
  const parsed = taskFields.safeParse(Object.fromEntries(form));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const task = parsed.data;
  if (!can(session.grants, "projects.manage", task.projectId)) return { error: "You cannot manage tasks for this project." };
  if (task.endDate < task.startDate) return { error: "Finish date must be on or after the start date." };

  const db = await createSupabaseServerClient();
  const { error } = await db.from("project_tasks").insert({
    company_id: session.company.id,
    project_id: task.projectId,
    parent_task_id: task.parentTaskId,
    title: task.title,
    description: task.description || null,
    owner_user_id: task.ownerUserId,
    start_date: task.startDate,
    end_date: task.endDate,
    created_by: session.user.id,
  });
  if (error) return { error: scheduleError(error.message) };
  revalidatePath("/dashboard");
  revalidatePath(`/projects/${task.projectId}`);
  return { ok: true, message: task.parentTaskId ? "Subtask added." : "Task added." };
}

export async function updateProjectTask(_prev: TaskActionState, form: FormData): Promise<TaskActionState> {
  const session = await requireSession();
  if (session.mode === "demo") return { error: "Demo mode is read-only." };
  const parsed = z.object({
    projectId: uuid,
    taskId: uuid,
    title: z.string().trim().min(2).max(160),
    description: z.string().trim().max(2000),
    ownerUserId: uuid,
    status: z.enum(["planned", "in_progress", "completed", "blocked"]),
    progress: z.coerce.number().int().min(0).max(100),
  }).safeParse(Object.fromEntries(form));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const task = parsed.data;
  if (!can(session.grants, "tasks.manage", task.projectId)) return { error: "You cannot manage tasks for this project." };
  const progress = task.status === "planned" ? 0 : task.status === "completed" ? 100 : task.progress;
  if (["in_progress", "blocked"].includes(task.status) && progress === 100) {
    return { error: "Planned tasks must be 0%, completed tasks 100%, and other statuses below 100%." };
  }

  const db = await createSupabaseServerClient();
  const { error } = await db.rpc("update_project_task", {
    p_company_id: session.company.id,
    p_project_id: task.projectId,
    p_task_id: task.taskId,
    p_title: task.title,
    p_description: task.description || null,
    p_owner_user_id: task.ownerUserId,
    p_status: task.status,
    p_progress: progress,
  });
  if (error) return { error: scheduleError(error.message) };
  revalidatePath("/dashboard");
  revalidatePath(`/projects/${task.projectId}`);
  return { ok: true, message: "Task updated." };
}

export async function addTaskDependency(_prev: TaskActionState, form: FormData): Promise<TaskActionState> {
  const session = await requireSession();
  if (session.mode === "demo") return { error: "Demo mode is read-only." };
  const parsed = z.object({
    projectId: uuid,
    taskId: uuid,
    predecessorId: uuid,
    linkType:z.enum(["FS","SS","FF","SF"]).default("FS"), lag:z.coerce.number().int().min(0).max(365).default(0),
  }).safeParse(Object.fromEntries(form));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const { projectId, taskId, predecessorId } = parsed.data;
  if (!can(session.grants, "projects.manage", projectId)) return { error: "You cannot manage tasks for this project." };

  const db = await createSupabaseServerClient();
  const { error } = await db.from("task_dependencies").insert({
    company_id: session.company.id,
    project_id: projectId,
    task_id: taskId,
    depends_on_task_id: predecessorId,link_type:parsed.data.linkType,lag_days:parsed.data.lag,
    created_by: session.user.id,
  });
  if (error) return { error: scheduleError(error.message) };
  revalidatePath("/dashboard");
  revalidatePath(`/projects/${projectId}`);
  return { ok: true, message: "Dependency added." };
}

export async function submitScheduleProposal(_prev: TaskActionState, form: FormData): Promise<TaskActionState> {
  const session = await requireSession();
  if (session.mode === "demo") return { error: "Demo mode is read-only." };
  const parsed = z.object({
    projectId: uuid,
    taskId: uuid,
    proposedFinish: date,
    mode: z.enum(["shift", "compress"]),
    reason: z.string().trim().min(4).max(500),
  }).safeParse(Object.fromEntries(form));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const { projectId, taskId, proposedFinish, reason, mode } = parsed.data;
  const isProjectManager = session.grants.some((grant) => grant.roleKey === "project_manager"
    && (grant.projectId === null || grant.projectId === projectId));
  if (!isProjectManager || !can(session.grants, "projects.manage", projectId)) {
    return { error: "Only the project manager can submit schedule proposals." };
  }

  const db = await createSupabaseServerClient();
  const [tasks, dependencies,calendar] = await Promise.all([
    allOptions((start,end)=>db.from("project_tasks").select("id,parent_task_id,status,start_date,end_date,actual_start",{count:"exact"}).eq("company_id",session.company.id).eq("project_id",projectId).order("id").range(start,end)),
    allOptions((start,end)=>db.from("task_dependencies").select("task_id,depends_on_task_id,link_type,lag_days",{count:"exact"}).eq("company_id",session.company.id).eq("project_id",projectId).order("task_id").order("depends_on_task_id").range(start,end)),
    db.from("schedule_calendars").select("weekdays,holidays").eq("company_id",session.company.id).eq("project_id",projectId).maybeSingle(),
  ]);
  if(calendar.error)return {error:"Could not load working calendar."};
  const result=calculateScheduleProposal(tasks,dependencies,taskId,proposedFinish,mode,calendar.data??undefined);
  if (!result.ok) return { error: result.error };
  const { error } = await db.from("task_schedule_proposals").insert({
    company_id: session.company.id,
    project_id: projectId,
    submitted_by: session.user.id,
    source_task_id: taskId,
    proposed_finish: proposedFinish,
    reason,
    mode,
    changes: result.changes,
  });
  if (error) return { error: error.code === "23505"
    ? "A schedule proposal is already pending for this task."
    : "The schedule proposal could not be submitted. Refresh and try again." };
  revalidatePath("/dashboard");
  revalidatePath(`/projects/${projectId}`);
  return { ok: true, message: "Schedule proposal submitted for owner approval." };
}

export async function decideScheduleProposal(_prev: TaskActionState, form: FormData): Promise<TaskActionState> {
  const session = await requireSession();
  if (session.mode === "demo") return { error: "Demo mode is read-only." };
  const parsed = z.object({
    projectId: uuid,
    proposalId: uuid,
    decision: z.enum(["approved", "rejected"]),
    notes: z.string().trim().max(500),
  }).safeParse(Object.fromEntries(form));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  if (!session.grants.some((grant) => grant.projectId === null && grant.roleKey === "owner")) {
    return { error: "Only a company owner can decide schedule proposals." };
  }

  const db = await createSupabaseServerClient();
  const { error } = await db.rpc("decide_task_schedule_proposal", {
    p_proposal_id: parsed.data.proposalId,
    p_decision: parsed.data.decision,
    p_notes: parsed.data.notes || null,
  });
  if (error) return { error: error.message.includes("changed after") || error.message.includes("dependency")
    ? "The schedule changed or no longer satisfies its dependencies. Refresh and submit a new proposal."
    : "The schedule decision could not be saved." };
  revalidatePath("/dashboard");
  revalidatePath(`/projects/${parsed.data.projectId}`);
  return { ok: true, message: parsed.data.decision === "approved" ? "Schedule approved and updated." : "Schedule proposal rejected." };
}

async function taskRpc(form: FormData, fn: string, args: (value: Record<string, string>) => Record<string, unknown>, message: string): Promise<TaskActionState> {
  const session = await requireSession();
  if (session.mode === "demo") return { error: "Demo mode is read-only." };
  const projectId = uuid.safeParse(form.get("projectId"));
  if (!projectId.success) return { error: "Invalid project." };
  // The database functions enforce who may do this.
  const db = await createSupabaseServerClient();
  const { error } = await db.rpc(fn, args(Object.fromEntries(form) as Record<string, string>));
  if (error) return { error: scheduleError(error.message) };
  revalidatePath("/dashboard");
  revalidatePath(`/projects/${projectId.data}`);
  return { ok: true, message };
}

export async function deleteProjectTask(_prev: TaskActionState, form: FormData) {
  return taskRpc(form, "delete_project_task", (v) => ({ p_task: v.taskId }), "Task deleted.");
}

export async function correctTaskDates(_prev: TaskActionState, form: FormData) {
  return taskRpc(form, "correct_task_dates", (v) => ({ p_task: v.taskId, p_start: v.startDate, p_end: v.endDate }), "Dates corrected.");
}

export async function setTaskMilestone(_prev: TaskActionState, form: FormData) {
  return taskRpc(form, "set_task_milestone", (v) => ({ p_task: v.taskId, p_milestone: v.milestoneId || null }), "Milestone link saved.");
}

export async function removeTaskDependency(_prev: TaskActionState, form: FormData): Promise<TaskActionState> {
  const session = await requireSession();
  if (session.mode === "demo") return { error: "Demo mode is read-only." };
  const parsed = z.object({ projectId: uuid, taskId: uuid, predecessorId: uuid }).safeParse(Object.fromEntries(form));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const { projectId, taskId, predecessorId } = parsed.data;
  if (!can(session.grants, "projects.manage", projectId)) return { error: "You cannot manage tasks for this project." };
  const db = await createSupabaseServerClient();
  const { error } = await db.from("task_dependencies").delete().eq("company_id", session.company.id)
    .eq("project_id", projectId).eq("task_id", taskId).eq("depends_on_task_id", predecessorId);
  if (error) return { error: scheduleError(error.message) };
  revalidatePath("/dashboard");
  revalidatePath(`/projects/${projectId}`);
  return { ok: true, message: "Dependency removed." };
}

export async function saveMonitoring(_prev:TaskActionState,form:FormData):Promise<TaskActionState>{
 const s=await requireSession();
 const pid=form.get("projectId"), action=form.get("action");
 if(s.mode!=="live"||typeof pid!=="string"||!uuid.safeParse(pid).success)return {error:"Select a live project."};
 const db=await createSupabaseServerClient();
 const scope={pid,cid:s.company.id};
 let result;
 if(action==="baseline"){
   const title=String(form.get("label")??"").trim();
   if(!title||title.length>100)return {error:"Enter a short baseline label."};
   result=await db.rpc("freeze_schedule",{...scope,title});
 }else if(action==="calendar"){
   const days=form.getAll("day").map(Number);
   const offdays=[...new Set(String(form.get("holidays")??"").split(/[,\s]+/).filter(Boolean))];
   if(!days.length||days.some(d=>!Number.isInteger(d)||d<1||d>7)||offdays.length>366||offdays.some(d=>!date.safeParse(d).success))return {error:"Choose working days and use YYYY-MM-DD for each holiday."};
   result=await db.rpc("set_work_calendar",{...scope,days,offdays});
 }else if(action==="actual"){
   const tid=form.get("taskId"),started=form.get("start"),finished=form.get("finish")||null;
   if(!uuid.safeParse(tid).success||!date.safeParse(started).success||(finished&&!date.safeParse(finished).success))return {error:"Enter valid actual dates."};
   result=await db.rpc("record_actuals",{...scope,tid,started,finished});
 }else return {error:"Unknown monitoring action."};
 if(result.error)return {error:/^(Calendar would|Actual dates|Add tasks|Only a company|Manager required|Reopen the project)/.test(result.error.message)?result.error.message:"Could not save. Check your access and project status."};
 revalidatePath("/dashboard");revalidatePath("/projects/"+pid);
 return {ok:true,message:action==="baseline"?"Baseline locked.":"Changes saved."};
}
