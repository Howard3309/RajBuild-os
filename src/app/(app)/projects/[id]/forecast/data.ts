import "server-only";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { can, type PermissionKey } from "@/lib/permissions";
import type { Session } from "@/lib/session";
import { allOptions } from "@/lib/pagination";
import { daily, type Calendar, type Edge } from "@/lib/work-calendar";
import type { Baseline, Observation } from "@/lib/monitoring";
import {
  type Head,
  type Posting,
  type Bill,
  type Receipt,
  type Evidence,
  type Order,
  type Line,
  type MatchData,
} from "@/lib/forecast";
import {
  type Item,
  type Movement,
  type Requirement,
  type Task,
  materialPlan,
} from "@/lib/site-planning";
import type { Scope, Review } from "@/lib/intelligence";

export function forecastAccess(s: Session, id: string) {
  const yes = (p: PermissionKey) => can(s.grants, p, id);
  const finance =
    yes("budget.view") &&
    yes("boq.view") &&
    (yes("expenses.create") ||
      yes("expenses.approve") ||
      yes("payments.approve"));
  return {
    finance,
    manage: yes("projects.manage"),
    site: yes("sitereports.submit"),
    quality: yes("quality.manage") || yes("sitereports.submit"),
    match: finance && yes("inventory.manage") && yes("procurement.manage"),
    stock: yes("inventory.manage"),
    labour: yes("labour.manage"),
    lock: finance && yes("budget.manage"),
    analyst: yes("ai.use"),
  };
}
export type Brief = {
  period_end: string;
  days: number;
  body: string;
  escalated: boolean;
  risk: boolean;
};
export async function readForecast(s: Session, id: string, version: number) {
  const db = await createSupabaseServerClient();
  const access = forecastAccess(s, id),
    company = s.company.id,
    key = { company_id: company, project_id: id };
  function read<T>(
    table: string,
    columns: string,
    order = "id",
    enabled = true,
  ): Promise<T[]> {
    if (!enabled) return Promise.resolve([]);
    return allOptions<T>(
      (a, b) =>
        db
          .from(table)
          .select(columns, { count: "exact" })
          .match(key)
          .order(order)
          .range(a, b) as unknown as ReturnType<
          Parameters<typeof allOptions<T>>[0]
        >,
    );
  }
  const [
    tasks,
    links,
    cal,
    versions,
    events,
    scopes,
    heads,
    plans,
    ledger,
    dpr,
    briefs,
    reviews,
    inventory,
    req,
    issues,
  ] = await Promise.all([
    read<Task & { actual_start: string | null; actual_finish: string | null }>(
      "project_tasks",
      "id,title,start_date,end_date,status,parent_task_id,progress_pct,actual_start,actual_finish",
    ),
    allOptions((a, b) =>
      db
        .from("task_dependencies")
        .select("task_id,depends_on_task_id,link_type,lag_days", {
          count: "exact",
        })
        .match(key)
        .order("task_id")
        .order("depends_on_task_id")
        .range(a, b),
    ) as Promise<Edge[]>,
    read<Calendar>("schedule_calendars", "weekdays,holidays", "project_id"),
    read<Baseline>(
      "schedule_baselines",
      "version,label,captured_at,target_date,tasks,calendar",
      "version",
    ),
    read<Observation>("task_observations", "task_id,observed_at,progress_pct"),
    read<Scope & { contractors: { name: string } | null }>(
      "activity_scopes",
      "task_id,head_id,planned_qty,uom,contractor_id,contractors(name)",
      "task_id",
    ),
    read<{ id: string; revised_budget_paise: number }>(
      "boq_cost_heads",
      "id,revised_budget_paise",
      "id",
      access.finance,
    ),
    read<{ version: number; heads: Head[]; locked_at: string }>(
      "forecast_plans",
      "version,heads,locked_at",
      "version",
      access.finance,
    ),
    access.finance ? db.rpc("forecast_costs", { cid: company, pid: id }) : null,
    access.site
      ? db
          .from("site_dprs")
          .select("report_date,site_progress_pct")
          .match(key)
          .not("site_progress_pct", "is", null)
          .order("report_date", { ascending: false })
          .order("logged_at", { ascending: false })
          .order("id")
          .limit(1)
      : null,
    access.manage
      ? db
          .from("project_briefs")
          .select("period_end,days,body,risk,escalated")
          .match(key)
          .order("period_end", { ascending: false })
          .order("days", { ascending: false })
          .limit(35)
      : null,
    read<Review>(
      "site_measurements",
      "task_id,decision,quantity",
      "id",
      access.quality,
    ),
    read<Item>(
      "inventory_balances",
      "id,sku,name,unit,balance",
      "id",
      access.stock,
    ),
    read<Requirement>(
      "material_requirements",
      "id,task_id,item_id,quantity,needed_on",
      "id",
      access.stock,
    ),
    read<Movement>(
      "stock_movements",
      "item_id,task_id,quantity",
      "id",
      access.stock,
    ),
  ]);
  if (ledger?.error || dpr?.error || briefs?.error)
    throw Error("Project forecast records unavailable");
  const baseline =
    versions.find((v) => v.version === version) ?? versions.at(-1);
  const lock = plans.find((p) => p.version === baseline?.version);
  const allocation =
    lock?.heads ??
    heads.map((h) => ({
      id: h.id,
      amount: String(h.revised_budget_paise),
      tasks: scopes.filter((t) => t.head_id === h.id).map((t) => t.task_id),
    }));
  let matching: MatchData | null = null;
  if (access.match) {
    const [orders, lines, evidence, receipts, bills] = await Promise.all([
      read<Order & { status: string }>(
        "purchase_orders",
        "id,po_number,request_id,vendor_id,status,amount_paise",
      ),
      allOptions((a, b) =>
        db
          .from("purchase_request_items")
          .select(
            "id,request_id,description,unit,quantity,purchase_requests!inner(project_id)",
            { count: "exact" },
          )
          .eq("company_id", company)
          .eq("purchase_requests.project_id", id)
          .order("id")
          .range(a, b),
      ) as Promise<Line[]>,
      read<Evidence>(
        "order_evidence",
        "id,order_id,line_id,receipt_id,bill_id",
      ),
      allOptions((a, b) =>
        db
          .from("stock_movements")
          .select("id,item_id,quantity,reference,created_at", {
            count: "exact",
          })
          .match({ ...key, movement_type: "RECEIPT" })
          .order("id")
          .range(a, b),
      ) as Promise<Receipt[]>,
      read<Bill>(
        "payment_requests",
        "id,vendor_id,bill_number,taxable_paise,status",
      ),
    ]);
    matching = {
      orders: orders.filter((o) => !["DRAFT", "CANCELLED"].includes(o.status)),
      lines,
      links: evidence,
      receipts,
      bills,
      items: inventory,
    };
  }
  return {
    access,
    tasks,
    links,
    calendar: cal[0] ?? daily,
    versions,
    baseline,
    events,
    scopes,
    allocation,
    lock,
    ledger: (ledger?.data ?? []) as Posting[],
    dpr: dpr?.data?.[0],
    briefs: (briefs?.data ?? []) as Brief[],
    reviews,
    materials: materialPlan(
      req,
      inventory,
      issues.filter((m) => !!m.task_id),
      tasks,
    ),
    matching,
  };
}
