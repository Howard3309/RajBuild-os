"use server";
import { z } from "zod";
import { revalidatePath } from "next/cache";
import { can } from "@/lib/permissions";
import { requireSession } from "@/lib/session";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { forecastAccess } from "./data";

const uuid = z.string().uuid();
const order = { project: uuid, order: uuid };
const schema = z.discriminatedUnion("operation", [
  z.object({
    operation: z.literal("lock"),
    project: uuid,
    version: z.coerce.number().int().positive(),
  }),
  z.object({
    operation: z.literal("receipt"),
    ...order,
    receipt: uuid,
    line: uuid,
  }),
  z.object({ operation: z.literal("bill"), ...order, bill: uuid }),
  z.object({ operation: z.literal("unlink"), ...order, link: uuid }),
]);
export async function saveForecast(_: string, form: FormData) {
  const s = await requireSession(),
    input = schema.safeParse(Object.fromEntries(form));
  if (!input.success) return "Select a valid record.";
  const a = input.data,
    access = forecastAccess(s, a.project);
  if (
    s.mode !== "live" ||
    !can(s.grants, "projects.view", a.project) ||
    !(a.operation === "lock" ? access.lock : access.match)
  )
    return "Access denied.";
  const db = await createSupabaseServerClient();
  const response =
    a.operation === "lock"
      ? await db.rpc("lock_forecast", {
          cid: s.company.id,
          pid: a.project,
          revision: a.version,
        })
      : a.operation === "unlink"
        ? await db
            .from("order_evidence")
            .delete()
            .match({
              company_id: s.company.id,
              project_id: a.project,
              order_id: a.order,
              id: a.link,
            })
            .select("id")
            .single()
        : await db
            .from("order_evidence")
            .insert({
              company_id: s.company.id,
              project_id: a.project,
              order_id: a.order,
              ...(a.operation === "receipt"
                ? { line_id: a.line, receipt_id: a.receipt }
                : { bill_id: a.bill }),
            });
  if (response.error)
    return response.error.code === "23505"
      ? "Already saved. Refresh to see the latest links."
      : "Could not save. Check access, vendor, item unit and order status.";
  revalidatePath("/projects/" + a.project + "/forecast");
  return "Saved";
}
