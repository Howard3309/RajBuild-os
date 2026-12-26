"use server";

import { paise } from "@/lib/amount-input";
import { indiaToday } from "@/lib/schedule";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireSession } from "@/lib/session";
import { can } from "@/lib/permissions";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { rupeesToPaise } from "@/lib/money";
import { ALLOWED_GST_RATES, calculateConstructionBillTax, type GstRatePercent, type TdsSection } from "@/lib/finance";

export type ActionState = { ok?: boolean; error?: string; message?: string } | undefined;
const uuid = z.string().uuid();

export async function createVendor(_prev: ActionState, form: FormData): Promise<ActionState> {
  const s = await requireSession();
  if (s.mode === "demo") return { error: "Demo mode is read-only. Connect Supabase to add vendors." };
  if (!can(s.grants, "procurement.manage")) return { error: "Your role cannot manage vendors." };
  const parsed = z.object({
    name: z.string().trim().min(2).max(160),
    tradeCategory: z.string().trim().min(2).max(80),
    gstin: z.string().trim().toUpperCase().regex(/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/, "Invalid GSTIN."),
    pan: z.string().trim().toUpperCase().regex(/^[A-Z]{5}[0-9]{4}[A-Z]$/).optional().or(z.literal("")),
    stateName: z.string().trim().min(2).max(80),
    contractorType: z.enum(["INDIVIDUAL_HUF","COMPANY_FIRM","PROFESSIONAL"]),
    tdsSection: z.enum(["NONE","194C_INDIVIDUAL","194C_COMPANY","194J_PROFESSIONAL"]),
  }).safeParse(Object.fromEntries(form));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const d = parsed.data;
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.from("vendors").insert({
    company_id: s.company.id, name: d.name, trade_category: d.tradeCategory,
    gstin: d.gstin, pan: d.pan || null, state_code: d.gstin.slice(0,2),
    state_name: d.stateName, contractor_type: d.contractorType, default_tds_section: d.tdsSection,
  });
  if (error) return { error: error.code === "23505" ? "A vendor with this GSTIN already exists." : "The vendor could not be saved." };
  revalidatePath("/vendors");
  revalidatePath("/payments");
  return { ok: true, message: "Vendor added." };
}

export async function submitPayment(_prev: ActionState, form: FormData): Promise<ActionState> {
  const s = await requireSession();
  if (s.mode === "demo") return { error: "Demo mode is read-only." };
  const parsed = z.object({
    projectId: uuid, costHeadId: uuid, vendorId: uuid,
    invoiceDate: z.iso.date(),
    billNumber: z.string().trim().min(3).max(40),
    workDescription: z.string().trim().min(5).max(300),
    taxableRupees: z.coerce.number().min(0.01).max(1000000000000).multipleOf(0.01),
    gstRate: z.coerce.number().refine((v) => ALLOWED_GST_RATES.includes(v as GstRatePercent)),
    tdsSection: z.enum(["NONE","194C_INDIVIDUAL","194C_COMPANY","194J_PROFESSIONAL"]),
    retentionPercent: z.coerce.number().min(0).max(25).multipleOf(0.5),
  }).safeParse(Object.fromEntries(form));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const d = parsed.data;
  if (!can(s.grants, "payments.submit", d.projectId) && !can(s.grants, "expenses.create", d.projectId)) return { error: "You cannot submit payment requests for this project." };
  const supabase = await createSupabaseServerClient();
  const [{ data: vendor, error: vErr }, { data: head, error: hErr }, { data: company, error: cErr }] = await Promise.all([
    supabase.from("vendors").select("state_code").eq("id", d.vendorId).eq("company_id", s.company.id).maybeSingle(),
    supabase.from("boq_cost_heads").select("id").eq("id", d.costHeadId).eq("project_id", d.projectId).eq("company_id", s.company.id).maybeSingle(),
    supabase.from("companies").select("state_code").eq("id", s.company.id).maybeSingle(),
  ]);
  if (vErr || hErr || cErr || !vendor || !head || !company) return { error: "Project, BOQ head or vendor is not available." };
  if (!company.state_code) return { error: "Ask a company manager to set the GST state code on Payments." };
  const tax = calculateConstructionBillTax({
    taxablePaise: rupeesToPaise(d.taxableRupees), gstRatePercent: d.gstRate as GstRatePercent,
    companyStateCode: company.state_code, vendorStateCode: vendor.state_code,
    tdsSection: d.tdsSection as TdsSection, retentionPercent: d.retentionPercent,
  });
  const { error } = await supabase.from("payment_requests").insert({
    company_id: s.company.id, project_id: d.projectId, cost_head_id: d.costHeadId, vendor_id: d.vendorId,
    invoice_date: d.invoiceDate, bill_number: d.billNumber, work_description: d.workDescription,
    taxable_paise: tax.taxablePaise, gst_rate_percent: tax.gstRatePercent, supply_type: tax.supplyType,
    cgst_paise: tax.cgstPaise, sgst_paise: tax.sgstPaise, igst_paise: tax.igstPaise,
    total_gst_paise: tax.totalGstPaise, gross_invoice_paise: tax.grossInvoicePaise,
    tds_section: tax.tdsSection, tds_rate_percent: tax.tdsRatePercent, tds_paise: tax.tdsPaise,
    retention_percent: tax.retentionPercent, retention_paise: tax.retentionPaise,
    net_payable_paise: tax.netPayablePaise, submitted_by_user_id: s.user.id,
  });
  if (error) return { error: error.code === "23505" ? "This vendor already has this bill number in that financial year." : "The payment request could not be saved." };
  revalidatePath("/payments");
  revalidatePath("/dashboard");
  return { ok: true, message: "RA bill submitted for approval." };
}

export async function decidePayment(_prev: ActionState, form: FormData): Promise<ActionState> {
  const s = await requireSession();
  if (s.mode === "demo") return { error: "Demo mode is read-only." };
  const parsed = z.object({ id: uuid, decision: z.enum(["APPROVED","REJECTED"]), notes: z.string().trim().min(4).max(500) }).safeParse(Object.fromEntries(form));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("decide_payment_request", { p_payment_id: parsed.data.id, p_decision: parsed.data.decision, p_review_notes: parsed.data.notes });
  if (error) return { error: error.message.includes("budget line") ? error.message : error.message.includes("maker-checker") ? "You cannot approve a request you submitted." : "The payment decision could not be saved." };
  revalidatePath("/payments");
  revalidatePath("/dashboard");
  return { ok: true, message: `Payment request ${parsed.data.decision.toLowerCase()}.` };
}

export async function markPaymentPaid(_prev: ActionState, form: FormData): Promise<ActionState> {
  const s = await requireSession();
  if (s.mode === "demo") return { error: "Demo mode is read-only." };
  const parsed = z.object({ id: uuid, amount: paise, utr: z.string().trim().regex(/^[A-Za-z0-9-]{6,80}$/,"Enter a valid UTR/NEFT/RTGS reference.") }).safeParse(Object.fromEntries(form));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("mark_payment_paid", { p_payment_id: parsed.data.id, p_utr: parsed.data.utr, p_amount_paise: parsed.data.amount });
  if (error) return { error: error.code === "23505" ? "This bank reference was already recorded for this company." : error.message.includes("differs from invoice") ? "Transfer amount must match the invoice net." : "The payment could not be marked paid." };
  revalidatePath("/dashboard");
  revalidatePath("/payments");
  return { ok: true, message: "Payment disbursement recorded." };
}

export async function proposeBudgetRevision(_prev: ActionState, form: FormData): Promise<ActionState> {
  const s = await requireSession();
  if (s.mode === "demo") return { error: "Demo mode is read-only." };
  const parsed = z.object({
    projectId: uuid, costHeadId: uuid, deltaLakhs: z.coerce.number().finite().refine((v) => v !== 0),
    justification: z.string().trim().min(10).max(500),
  }).safeParse(Object.fromEntries(form));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const d = parsed.data;
  if (!can(s.grants, "budget.propose", d.projectId) && !can(s.grants, "budget.manage", d.projectId)) return { error: "You cannot propose budget revisions for this project." };
  const supabase = await createSupabaseServerClient();
  const { data: head, error: headError } = await supabase.from("boq_cost_heads")
    .select("id").eq("id", d.costHeadId).eq("project_id", d.projectId).eq("company_id", s.company.id).maybeSingle();
  if (headError || !head) return { error: "The BOQ cost head is not available." };
  const { error } = await supabase.from("budget_revisions").insert({
    company_id: s.company.id, project_id: d.projectId, cost_head_id: d.costHeadId,
    delta_paise: rupeesToPaise(d.deltaLakhs * 100_000), justification: d.justification,
    submitted_by_user_id: s.user.id,
  });
  if (error) return { error: "The budget revision could not be saved." };
  revalidatePath("/budgets");
  revalidatePath("/dashboard");
  return { ok: true, message: "Budget revision proposed for approval." };
}

export async function decideBudgetRevision(_prev: ActionState, form: FormData): Promise<ActionState> {
  const s = await requireSession();
  if (s.mode === "demo") return { error: "Demo mode is read-only." };
  const parsed = z.object({ id: uuid, decision: z.enum(["APPROVED","REJECTED"]), notes: z.string().trim().min(4).max(500) }).safeParse(Object.fromEntries(form));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("decide_budget_revision", { p_revision_id: parsed.data.id, p_decision: parsed.data.decision, p_review_notes: parsed.data.notes });
  if (error) return { error: error.message.includes("already billed") ? error.message : error.message.includes("maker-checker") ? "You cannot approve a revision you submitted." : "The budget decision could not be saved." };
  revalidatePath("/budgets");
  revalidatePath("/dashboard");
  return { ok: true, message: `Budget revision ${parsed.data.decision.toLowerCase()}.` };
}

export async function logDpr(_prev: ActionState, form: FormData): Promise<ActionState> {
  const s = await requireSession();
  if (s.mode === "demo") return { error: "Demo mode is read-only." };
  const parsed = z.object({
    projectId: uuid, reportDate: z.iso.date().refine(d => d <= indiaToday(), "Report dates cannot be in the future."),
    siteProgress: z.union([z.literal("").transform(() => null),z.coerce.number().int().min(0).max(100)]).optional(),
    weather: z.enum(["CLEAR","HUMID","LIGHT_RAIN","HEAVY_RAIN"]),
    skilled: z.coerce.number().int().min(0), unskilled: z.coerce.number().int().min(0),
    concrete: z.coerce.number().min(0), steel: z.coerce.number().min(0),
    incidents: z.coerce.number().int().min(0),
    summary: z.string().trim().min(8).max(500),
  }).safeParse(Object.fromEntries(form));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  if (!can(s.grants, "sitereports.submit", parsed.data.projectId)) return { error: "You cannot submit DPRs for this project." };
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.from("site_dprs").insert({
    company_id: s.company.id, project_id: parsed.data.projectId, report_date: parsed.data.reportDate,
    site_progress_pct: parsed.data.siteProgress ?? null,
    weather: parsed.data.weather, skilled_labour_count: parsed.data.skilled,
    unskilled_labour_count: parsed.data.unskilled, concrete_poured_cum: parsed.data.concrete,
    steel_consumed_mt: parsed.data.steel, safety_incident_count: parsed.data.incidents,
    milestone_summary: parsed.data.summary, logged_by_user_id: s.user.id,
  });
  if (error) return { error: "The DPR could not be saved." };
  revalidatePath("/dprs");
  revalidatePath(`/projects/${parsed.data.projectId}`);
  revalidatePath("/dashboard");
  return { ok: true, message: "Daily progress report logged." };
}

export async function setCompanyState(_prev: ActionState, form: FormData): Promise<ActionState> {
  const s = await requireSession();
  if (s.mode !== "live" || form.get("companyId") !== s.company.id || !can(s.grants, "company.manage")) {
    return { error: "You cannot change this company's settings." };
  }
  const code = z.string().trim().regex(/^\d{2}$/).safeParse(form.get("stateCode"));
  if (!code.success) return { error: "Enter a two-digit GST state code." };
  const client = await createSupabaseServerClient();
  const { data, error } = await client.from("companies").select("gstin").eq("id", s.company.id).single();
  if (error) return { error: "Could not load company settings." };
  if (data.gstin && !data.gstin.startsWith(code.data)) return { error: "State code must match the GSTIN prefix." };
  const result = await client.from("companies").update({state_code: code.data})
    .eq("id", s.company.id).is("state_code", null).select("id").single();
  if (result.error) return { error: "Could not save state code. Refresh and retry." };
  revalidatePath("/payments");
  return { ok: true, message: "State code saved." };
}
