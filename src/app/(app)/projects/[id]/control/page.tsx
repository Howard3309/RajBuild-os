import { notFound } from "next/navigation";
import { requireSession } from "@/lib/session";
import { can } from "@/lib/permissions";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { allOptions } from "@/lib/pagination";
import { daily, type Calendar, type Edge } from "@/lib/work-calendar";
import {
  type Source,
  type BoardData,
  type Entry,
  type Resource,
  type Snapshot,
} from "@/lib/control/metrics";
import { schema, blank, wall } from "@/lib/control/schedule";
import {
  materialPlan,
  type Requirement,
  type Task,
  type Item,
  type Movement,
} from "@/lib/site-planning";
import { Control } from "./Control";

export default async function ControlPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ tab?: string }>;
}) {
  const { id } = await params,
    s = await requireSession();
  if (s.mode !== "live" || !can(s.grants, "projects.view", id)) notFound();
  const db = await createSupabaseServerClient(),
    company = s.company.id,
    key = { project_id: id, company_id: company };
  const { data: project, error } = await db
    .from("projects")
    .select("id,name,code,status,target_end_date")
    .match({ company_id: company, id })
    .maybeSingle();
  if (error) throw Error("Project unavailable");
  if (!project) notFound();
  const manager = can(s.grants, "projects.manage", id),
    hr = can(s.grants, "labour.manage", id),
    site = can(s.grants, "sitereports.submit", id),
    inventory = can(s.grants, "inventory.manage", id);
  function read<T>(table: string, columns: string, order = "id", yes = true) {
    if (!yes) return Promise.resolve([] as T[]);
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
    published,
    versions,
    events,
    tasks,
    edges,
    cal,
    scopes,
    locations,
    workers,
    plant,
    milestones,
    history,
    requirements,
    items,
    issues,
  ] = await Promise.all([
    db
      .from("execution_plans")
      .select("revision,programme")
      .match(key)
      .order("revision", { ascending: false })
      .limit(1)
      .maybeSingle(),
    read<BoardData["versions"][number]>(
      "execution_plans",
      "revision,published_at,planned_finish",
      "revision",
    ),
    read<Entry>(
      "execution_events",
      "id,sequence_no,kind,activity,resource,qty,note,day,recorded_at,due,reason,responsible,related,windows",
      "sequence_no",
    ),
    read<Source & Task>(
      "project_tasks",
      "id,title,parent_task_id,start_date,end_date,status,progress_pct,actual_start,actual_finish",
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
    read<{
      task_id: string;
      location_id: string;
      planned_qty: number;
      uom: string;
    }>("activity_scopes", "task_id,location_id,planned_qty,uom", "task_id"),
    read<BoardData["locations"][number]>(
      "site_locations",
      "id,tower,block,floor_name,unit_name",
    ),
    read<Resource>("workers", "id,code,name", "id", hr),
    read<Resource>("site_equipment", "id,code,name,available"),
    read<BoardData["milestones"][number]>(
      "project_milestones",
      "id,name,due_date,status",
    ),
    read<Snapshot>(
      "execution_snapshots",
      "day,revision,completed,total,progress,frozen,delivered,official",
      "day",
    ),
    read<Requirement>(
      "material_requirements",
      "id,task_id,item_id,quantity,needed_on",
      "id",
      inventory,
    ),
    read<Item>(
      "inventory_balances",
      "id,sku,name,unit,balance",
      "id",
      inventory,
    ),
    read<Movement>(
      "stock_movements",
      "item_id,task_id,quantity",
      "id",
      inventory,
    ),
  ]);
  if (published.error) throw Error("Execution programme unavailable");
  const calendar = cal[0] ?? daily,
    document = published.data?.programme;
  const plan = document ? schema.safeParse(document) : null;
  const data: BoardData = {
    id,
    company,
    name: project.code + " · " + project.name,
    target: project.target_end_date,
    calendar,
    tasks: tasks.map((t) => ({
      ...t,
      ...scopes.find((a) => a.task_id === t.id),
    })),
    links: edges,
    events,
    revision: published.data?.revision ?? 0,
    plan: plan?.success
      ? plan.data
      : blank(calendar.weekdays, calendar.holidays),
    resources: [
      ...workers.map((w) => ({
        ...w,
        type: "worker" as const,
        available: true,
      })),
      ...plant.map((p) => ({ ...p, type: "equipment" as const })),
    ],
    locations,
    milestones,
    manager,
    hr,
    site,
    history,
    versions,
    closed: project.status === "completed",
    shortages: materialPlan(
      requirements,
      items,
      issues.filter((m) => !!m.task_id),
      tasks,
    )
      .filter((r) => r.shortage > 0.0005)
      .map((m) => m.task_id),
  };
  if (plan && !plan.success)
    throw Error(
      "The execution plan could not be validated. Contact a project administrator.",
    );
  return (
    <Control
      data={data}
      initial={wall(new Date().toISOString())}
      tab={(await searchParams).tab}
      inventory={inventory}
    />
  );
}
