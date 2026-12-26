"use server";

import { revalidatePath } from "next/cache";
import { attendanceSchema } from "@/lib/attendance";
import { z } from "zod";
import { randomUUID } from "node:crypto";
import { requireSession } from "@/lib/session";
import { can } from "@/lib/permissions";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { rupeesToPaise } from "@/lib/money";

export type OperationState = { ok?: boolean; error?: string; message?: string } | undefined;
const uuid = z.string().uuid();

export async function createPurchaseRequest(_prev: OperationState, form: FormData): Promise<OperationState> {
  const s = await requireSession();
  if (s.mode === "demo") return { error: "Demo mode is read-only." };
  const parsed = z.object({
    projectId: uuid,
    title: z.string().trim().min(3).max(160),
    description: z.string().trim().max(500).optional(),
    requiredBy: z.string().optional(),
  }).safeParse(Object.fromEntries(form));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  if (!can(s.grants, "procurement.request", parsed.data.projectId) && !can(s.grants, "procurement.manage", parsed.data.projectId)) return { error: "You cannot raise purchase requests for this project." };
  const supabase = await createSupabaseServerClient();
  const { data: request, error } = await supabase.from("purchase_requests").insert({
    company_id: s.company.id, project_id: parsed.data.projectId,
    title: parsed.data.title, description: parsed.data.description || null,
    required_by: parsed.data.requiredBy || null, requested_by: s.user.id,
  }).select("request_number").single();
  if (error) return { error: "The purchase request could not be saved." };
  revalidatePath("/procurement");
  return { ok: true, message: `Purchase request ${request.request_number} submitted.` };
}

export async function decidePurchaseRequest(_prev: OperationState, form: FormData): Promise<OperationState> {
  const s = await requireSession();
  if (s.mode === "demo") return { error: "Demo mode is read-only." };
  const parsed = z.object({
    requestId: uuid, decision: z.enum(["APPROVED", "REJECTED"]),
  }).safeParse(Object.fromEntries(form));
  if (!parsed.success) return { error: "Choose a valid purchase request and decision." };
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("decide_purchase_request", {
    p_company_id: s.company.id, p_request_id: parsed.data.requestId, p_decision: parsed.data.decision,
  });
  if (error) return { error: "The request is no longer awaiting your decision or is unavailable." };
  revalidatePath("/procurement");
  return { ok: true, message: `Purchase request ${parsed.data.decision.toLowerCase()}.` };
}

export async function createPurchaseOrder(_prev: OperationState, form: FormData): Promise<OperationState> {
  const s = await requireSession();
  if (s.mode === "demo") return { error: "Demo mode is read-only." };
  const parsed = z.object({
    requestId: uuid, vendorId: uuid,
    poNumber: z.string().trim().min(3).max(40),
    amountRupees: z.coerce.number().nonnegative().finite(),
  }).safeParse(Object.fromEntries(form));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const supabase = await createSupabaseServerClient();
  const { data: request, error: requestError } = await supabase.from("purchase_requests")
    .select("project_id").eq("company_id", s.company.id).eq("id", parsed.data.requestId).maybeSingle();
  if (requestError || !request || !can(s.grants, "procurement.manage", request.project_id)) {
    return { error: "This purchase request is unavailable to you." };
  }
  const { error } = await supabase.rpc("issue_purchase_order", {
    p_company_id: s.company.id, p_project_id: request.project_id, p_request_id: parsed.data.requestId,
    p_vendor_id: parsed.data.vendorId, p_po_number: parsed.data.poNumber,
    p_amount_paise: rupeesToPaise(parsed.data.amountRupees),
  });
  if (error) return { error: error.message.includes("project budget") ? error.message : error.code === "23505" ? "This PO number already exists." : "The purchase order could not be saved. Confirm the request is still approved and the vendor is available." };
  revalidatePath("/dashboard");
  revalidatePath("/procurement");
  return { ok: true, message: "Purchase order issued." };
}

export async function addInventoryItem(_prev: OperationState, form: FormData): Promise<OperationState> {
  const s = await requireSession();
  if (s.mode === "demo") return { error: "Demo mode is read-only." };
  const parsed = z.object({
    projectId: uuid, sku: z.string().trim().min(2).max(40),
    name: z.string().trim().min(2).max(160), unit: z.string().trim().min(1).max(20),
    reorderLevel: z.coerce.number().min(0).finite(),
  }).safeParse(Object.fromEntries(form));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  if (!can(s.grants, "inventory.manage", parsed.data.projectId)) return { error: "You cannot manage inventory." };
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.from("inventory_items").insert({
    company_id: s.company.id, project_id: parsed.data.projectId, sku: parsed.data.sku,
    name: parsed.data.name, unit: parsed.data.unit, reorder_level: parsed.data.reorderLevel,
  });
  if (error) return { error: error.code === "23505" ? "This SKU already exists for the project." : "The inventory item could not be saved." };
  revalidatePath("/inventory");
  return { ok: true, message: "Inventory item added." };
}

export async function recordStockMovement(_prev: OperationState, form: FormData): Promise<OperationState> {
  const s = await requireSession();
  if (s.mode === "demo") return { error: "Demo mode is read-only." };
  const parsed = z.object({
    itemId: uuid, movementType: z.enum(["RECEIPT","ISSUE","ADJUSTMENT"]),
    quantity: z.coerce.number().finite().refine((v) => v !== 0),
    reference: z.string().trim().max(80).optional(),
    notes: z.string().trim().max(500).optional(),
  }).safeParse(Object.fromEntries(form));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  if (parsed.data.movementType === "RECEIPT" && parsed.data.quantity < 0) return { error: "Enter a positive quantity for a receipt." };
  const supabase = await createSupabaseServerClient();
  const { data: item, error: itemError } = await supabase.from("inventory_items")
    .select("project_id").eq("company_id", s.company.id).eq("id", parsed.data.itemId).maybeSingle();
  if (itemError || !item || !can(s.grants, "inventory.manage", item.project_id)) {
    return { error: "This stock item is unavailable to you." };
  }
  const quantity = parsed.data.movementType === "ISSUE" ? -Math.abs(parsed.data.quantity) : parsed.data.quantity;
  const { error } = await supabase.from("stock_movements").insert({
    company_id: s.company.id, project_id: item.project_id, item_id: parsed.data.itemId,
    movement_type: parsed.data.movementType, quantity,
    reference: parsed.data.reference || null, notes: parsed.data.notes || null, actor_id: s.user.id,
  });
  if (error?.message.includes("Insufficient stock")) return { error: "Insufficient stock. Check the available balance." };
  if (error) return { error: "The stock movement could not be saved." };
  revalidatePath("/inventory");
  return { ok: true, message: "Stock movement recorded." };
}

export async function registerWorker(_prev: OperationState, form: FormData): Promise<OperationState> {
  const s = await requireSession();
  if (s.mode === "demo") return { error: "Demo mode is read-only." };
  const parsed = z.object({
    projectId: uuid,
    name: z.string().trim().min(2).max(160),
    code: z.string().trim().toUpperCase().regex(/^[A-Z0-9][A-Z0-9_-]{0,39}$/, "Use a unique worker code of up to 40 letters, digits, underscores or hyphens."),
  }).safeParse(Object.fromEntries(form));
  if (!parsed.success) return {error: parsed.error.issues[0].message};
  const {projectId, name, code} = parsed.data;
  if (!can(s.grants,"labour.manage",projectId)) return {error:"You cannot register workers here."};
  const db = await createSupabaseServerClient();
  const {error} = await db.from("workers").insert({company_id:s.company.id,project_id:projectId,name,code});
  if (error) return {error:error.code==="23505" ? "This worker code is already registered on this project." : "Could not register worker."};
  revalidatePath("/labour");
  return {ok:true,message:"Worker registered."};
}

export async function recordAttendance(_prev: OperationState, form: FormData): Promise<OperationState> {
  const s = await requireSession();
  if (s.mode === "demo") return { error: "Demo mode is read-only." };
  const parsed = attendanceSchema.safeParse(Object.fromEntries(form));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const a = parsed.data;
  const supabase = await createSupabaseServerClient();
  const {data:worker} = await supabase.from("workers").select("project_id,name")
    .eq("company_id",s.company.id).eq("id",a.workerId).single();
  if (!worker || !can(s.grants,"labour.manage",worker.project_id)) return {error:"Worker unavailable for this project."};
  const { error } = await supabase.from("labour_attendance").upsert({
    company_id:s.company.id, project_id:worker.project_id, attendance_date:a.attendanceDate,
    worker_id:a.workerId, worker_name:worker.name, worker_type:a.workerType, present:a.present,
    overtime_hours:a.overtimeHours, overtime_paise:a.overtimeRupees, wage_rate_paise:a.wageRateRupees,
    logged_by:s.user.id,
  }, {onConflict:"project_id,attendance_date,worker_id"});
  if (error) return {error:"Could not save attendance. Check for a linked wage or another timekeeper’s entry."};
  revalidatePath("/labour");
  return { ok: true, message: "Attendance recorded." };
}

export async function addDocumentReference(_prev: OperationState, form: FormData): Promise<OperationState> {
  const s = await requireSession();
  if (s.mode === "demo") return { error: "Demo mode is read-only." };
  const parsed = z.object({
    projectId: uuid, title: z.string().trim().min(2).max(160),
    documentType: z.string().trim().min(2).max(80),
    externalUrl: z.string().trim().url().refine((v) => v.startsWith("https://"), "Use a secure HTTPS URL."),
  }).safeParse(Object.fromEntries(form));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  if (!can(s.grants, "documents.manage", parsed.data.projectId)) return { error: "You cannot manage project documents." };
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.from("project_documents").insert({
    company_id: s.company.id, project_id: parsed.data.projectId, title: parsed.data.title,
    document_type: parsed.data.documentType, external_url: parsed.data.externalUrl,
    uploaded_by: s.user.id,
  });
  if (error) return { error: "The document reference could not be saved." };
  revalidatePath(`/projects/${parsed.data.projectId}`);
  revalidatePath("/documents");
  return { ok: true, message: "Document reference added." };
}

export async function uploadProjectDocument(_prev: OperationState, form: FormData): Promise<OperationState> {
  const s = await requireSession();
  if (s.mode === "demo") return { error: "Demo mode is read-only." };
  const projectId = z.string().uuid().safeParse(form.get("projectId"));
  const title = z.string().trim().min(2).max(160).safeParse(form.get("title"));
  const documentType = z.string().trim().min(2).max(80).safeParse(form.get("documentType"));
  const file = form.get("file");
  if (!projectId.success || !title.success || !documentType.success) return { error: "Enter valid document details." };
  if (!(file instanceof File) || file.size === 0) return { error: "Choose a file to upload." };
  if (file.size > 52_428_800) return { error: "The file exceeds the 50 MB limit." };
  if (!can(s.grants, "documents.manage", projectId.data)) return { error: "You cannot manage project documents." };

  const allowed = new Set([
    "application/pdf","application/msword",
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    "application/vnd.ms-excel","application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "image/jpeg","image/png","image/webp","text/plain",
  ]);
  if (!allowed.has(file.type)) return { error: "This file type is not allowed." };

  const supabase = await createSupabaseServerClient();
  const safeName = file.name.replace(/[^a-zA-Z0-9_.-]/g, "_");
  const storagePath = `${s.company.id}/${projectId.data}/${randomUUID()}-${safeName}`;
  const { error: uploadError } = await supabase.storage.from("project-documents").upload(storagePath, file, {
    contentType: file.type, upsert: false,
  });
  if (uploadError) return { error: "The file could not be uploaded." };
  const { error: insertError } = await supabase.from("project_documents").insert({
    company_id: s.company.id, project_id: projectId.data, title: title.data,
    document_type: documentType.data, storage_path: storagePath, file_name: file.name,
    file_size_bytes: file.size, mime_type: file.type, uploaded_by: s.user.id,
  });
  if (insertError) {
    await supabase.storage.from("project-documents").remove([storagePath]);
    return { error: "The document record could not be saved." };
  }
  revalidatePath("/documents");
  revalidatePath(`/projects/${projectId.data}`);
  return { ok: true, message: "Document uploaded." };
}

export async function createContractor(_prev: OperationState, form: FormData): Promise<OperationState> {
  const s = await requireSession();
  if (s.mode === "demo") return { error: "Demo mode is read-only." };
  const parsed = z.object({
    name: z.string().trim().min(2).max(160),
    tradeCategory: z.string().trim().min(2).max(80),
    gstin: z.string().trim().toUpperCase().optional().or(z.literal("")),
    pan: z.string().trim().toUpperCase().optional().or(z.literal("")),
    contactName: z.string().trim().max(160).optional(),
    contactPhone: z.string().trim().max(30).optional(),
  }).safeParse(Object.fromEntries(form));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  if (!can(s.grants, "contractors.manage")) return { error: "You cannot manage contractors." };
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.from("contractors").insert({
    company_id: s.company.id, name: parsed.data.name, trade_category: parsed.data.tradeCategory,
    gstin: parsed.data.gstin || null, pan: parsed.data.pan || null,
    state_code: parsed.data.gstin ? parsed.data.gstin.slice(0,2) : null,
    contact_name: parsed.data.contactName || null, contact_phone: parsed.data.contactPhone || null,
  });
  if (error) return { error: error.code === "23505" ? "This contractor already exists." : "The contractor could not be saved." };
  revalidatePath("/contractors");
  return { ok: true, message: "Contractor added." };
}

export async function createWorkOrder(_prev: OperationState, form: FormData): Promise<OperationState> {
  const s = await requireSession();
  if (s.mode === "demo") return { error: "Demo mode is read-only." };
  const parsed = z.object({
    projectId: uuid, contractorId: uuid,
    workOrderNumber: z.string().trim().min(3).max(40),
    title: z.string().trim().min(3).max(160),
    description: z.string().trim().max(500).optional(),
    scopeOfWork: z.string().trim().max(1000).optional(),
    contractValueRupees: z.coerce.number().min(0).finite(),
    startDate: z.string().optional(),
    targetEndDate: z.string().optional(),
  }).safeParse(Object.fromEntries(form));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  if (!can(s.grants, "contractors.manage", parsed.data.projectId)) return { error: "You cannot manage contractors or work orders." };
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.from("work_orders").insert({
    company_id: s.company.id, project_id: parsed.data.projectId, contractor_id: parsed.data.contractorId,
    work_order_number: parsed.data.workOrderNumber, title: parsed.data.title,
    description: parsed.data.description || null, scope_of_work: parsed.data.scopeOfWork || null,
    contract_value_paise: rupeesToPaise(parsed.data.contractValueRupees),
    start_date: parsed.data.startDate || null, target_end_date: parsed.data.targetEndDate || null,
  });
  if (error) return { error: error.code === "23505" ? "This work order number already exists." : "The work order could not be saved." };
  revalidatePath("/contractors");
  revalidatePath(`/projects/${parsed.data.projectId}`);
  return { ok: true, message: "Work order created." };
}

export async function markNotificationRead(_prev: OperationState, form: FormData): Promise<OperationState> {
  const s = await requireSession();
  if (s.mode === "demo") return { error: "Demo mode is read-only." };
  const parsed = z.object({ id: uuid }).safeParse(Object.fromEntries(form));
  if (!parsed.success) return { error: "Invalid notification." };
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.from("notifications").update({ read_at: new Date().toISOString() }).eq("id", parsed.data.id).eq("user_id", s.user.id);
  if (error) return { error: "The notification could not be updated." };
  revalidatePath("/notifications");
  return { ok: true, message: "Notification marked as read." };
}
