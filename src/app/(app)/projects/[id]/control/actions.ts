"use server";
import { z } from "zod";
import { revalidatePath } from "next/cache";
import { requireSession } from "@/lib/session";
import { can } from "@/lib/permissions";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { schema, solve, stamp } from "@/lib/control/schedule";
import { solveHistory, type Snapshot, type Entry } from "@/lib/control/metrics";
import { allOptions } from "@/lib/pagination";

const uuid = z.string().uuid();
const event = z.object({
  id: uuid,
  kind: z.enum([
    "plan",
    "start",
    "pause",
    "resume",
    "complete",
    "in",
    "out",
    "on",
    "off",
    "idle",
    "run",
    "output",
    "meeting",
    "action",
    "constraint",
    "resolve",
    "freeze",
    "ready",
    "delay",
    "recovery",
    "handover",
  ]),
  activity: uuid.optional(),
  resource: uuid.optional(),
  related: uuid.optional(),
  day: z.iso.date().optional(),
  due: z.iso.date().optional(),
  note: z.string().max(2000).optional(),
  responsible: z.string().max(120).optional(),
  reason: z.string().max(120).optional(),
  qty: z.number().positive().max(1e10).multipleOf(0.001).optional(),
  windows: z.array(z.tuple([z.number().int(), z.number().int()])).optional(),
});
export async function submitControl(
  project: string,
  revision: number,
  op: "publish" | "log",
  payload: unknown,
) {
  const s = await requireSession();
  if (
    s.mode !== "live" ||
    !uuid.safeParse(project).success ||
    !can(s.grants, "projects.view", project)
  )
    return "Access denied.";
  const db = await createSupabaseServerClient(),
    args = { cid: s.company.id, pid: project, expected: revision };
  const path = "/projects/" + project + "/control";
  const message = (err: { message: string; code: string }) =>
    err.code === "23505"
      ? "Already saved. Reload before retrying."
      : err.code === "P0001"
        ? err.message
        : "Unable to save. Check permissions and current programme.";
  if (op === "publish") {
    if (!can(s.grants, "projects.manage", project))
      return "Manager permission required.";
    const parsed = schema.safeParse(payload);
    if (!parsed.success) return "Review the fields in your programme.";
    let finish: string;
    try {
      const rows = solve(parsed.data);
      if (!rows.some((r) => !r.job.group)) return "Add an activity first.";
      finish = stamp(Math.max(...rows.map((t) => t.end)));
    } catch (e) {
      return (e as Error).message;
    }
    const { error } = await db.rpc("publish_execution", {
      ...args,
      body: parsed.data,
      finish,
    });
    if (error) return message(error);
  } else {
    const parsed = event.safeParse(payload);
    if (!parsed.success)
      return "Check dates, quantities (up to 3 decimal places) and required fields.";
    const { error } = await db.rpc("record_execution", {
      ...args,
      entry: parsed.data,
    });
    if (error) return message(error);
  }
  revalidatePath(path);
  revalidatePath("/dashboard");
  return "";
}
export async function publishedRevision(id: string, revision: number) {
  const s = await requireSession();
  if (
    s.mode !== "live" ||
    !uuid.safeParse(id).success ||
    !Number.isSafeInteger(revision) ||
    !can(s.grants, "projects.view", id)
  )
    throw Error("Access denied");
  const db = await createSupabaseServerClient();
  const { data } = await db
    .from("execution_plans")
    .select("programme")
    .match({ project_id: id, company_id: s.company.id, revision })
    .single();
  return schema.parse(data?.programme);
}
export async function historyPoints(id: string, start: string, end: string) {
  if (
    !z.iso.date().safeParse(start).success ||
    !z.iso.date().safeParse(end).success ||
    start > end
  )
    return [];
  const s = await requireSession();
  if (s.mode !== "live" || !can(s.grants, "projects.view", id)) return [];
  const db = await createSupabaseServerClient(),
    key = { project_id: id, company_id: s.company.id };
  const [snapshots, events] = await Promise.all([
    db
      .from("execution_snapshots")
      .select("day,revision,official")
      .match(key)
      .gte("day", start)
      .lte("day", end)
      .order("day", { ascending: false })
      .limit(90),
    allOptions((a, b) =>
      db
        .from("execution_events")
        .select("activity,recorded_at,kind,qty", { count: "exact" })
        .match(key)
        .order("sequence_no")
        .range(a, b),
    ),
  ]);
  if (snapshots.error) throw Error("No snapshot history");
  const docs = new Map<number, ReturnType<typeof schema.parse>>();
  const points = [];
  for (const snap of (snapshots.data ?? []) as Snapshot[]) {
    let plan = docs.get(snap.revision);
    if (!plan) {
      const { data } = await db
        .from("execution_plans")
        .select("programme")
        .match({ ...key, revision: snap.revision })
        .single();
      plan = schema.parse(data?.programme);
      docs.set(snap.revision, plan);
    }
    points.push({
      day: snap.day,
      finish: solveHistory(plan, snap, events as unknown as Entry[]),
    });
  }
  return points.reverse();
}
