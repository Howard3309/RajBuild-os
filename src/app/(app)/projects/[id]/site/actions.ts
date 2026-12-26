"use server";
import { randomUUID } from "node:crypto";
import sharp from "sharp";
import { z } from "zod";
import { revalidatePath } from "next/cache";
import { requireSession } from "@/lib/session";
import { can, type PermissionKey } from "@/lib/permissions";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export type ResponseState = { error?: string; success?: string } | undefined;
const uuid = z.string().uuid();
const qty = z
  .string()
  .regex(/^\d{1,11}(\.\d{1,3})?$/)
  .transform(Number)
  .pipe(z.number().positive());
const hours = z
  .string()
  .regex(/^\d{1,5}(\.\d{1,2})?$/)
  .transform(Number);
const date = z.iso.date();
const text = (max: number) => z.string().trim().max(max);
const operations = z.discriminatedUnion("op", [
  z.object({
    op: z.literal("location"),
    tower: text(60).min(1),
    block: text(60),
    floor_name: text(60),
    unit_name: text(60),
  }),
  z.object({
    op: z.literal("scope"),
    task_id: uuid,
    location_id: uuid,
    head_id: uuid,
    contractor_id: uuid.or(z.literal("")).optional(),
    planned_qty: qty,
    uom: text(20).min(1),
    checklist: text(3200).min(1),
  }),
  z.object({
    op: z.literal("measure"),
    task_id: uuid,
    quantity: qty,
    work_date: date,
    note: text(1000).min(2),
  }),
  z.object({
    op: z.literal("review"),
    entry: uuid,
    decision: z.enum(["verify", "reject"]),
    notes: text(500).min(2),
  }),
  z.object({
    op: z.literal("equipment"),
    name: text(120).min(1),
    code: text(40).min(1),
    capacity: hours,
  }),
  z.object({
    op: z.literal("toggle"),
    machine: uuid,
    available: z.enum(["yes", "no"]),
  }),
  z.object({
    op: z.literal("book"),
    task_id: uuid,
    resource: z.string().regex(/^(w|e):[a-f0-9-]{36}$/),
    first_day: date,
    requested: hours,
    level: z.literal("on").optional(),
  }),
  z.object({
    op: z.literal("hours"),
    booking: uuid,
    worked: hours.or(z.literal("cancel")),
  }),
  z.object({
    op: z.literal("require"),
    task_id: uuid,
    item_id: uuid,
    needed_on: date,
    quantity: qty,
  }),
  z.object({
    op: z.literal("issue"),
    task_id: uuid,
    item_id: uuid,
    quantity: qty,
    reference: text(100),
  }),
]);
export async function saveSite(
  _previous: ResponseState,
  form: FormData,
): Promise<ResponseState> {
  const s = await requireSession();
  const pid = String(form.get("project"));
  const input = operations.safeParse(Object.fromEntries(form));
  if (
    s.mode !== "live" ||
    !uuid.safeParse(pid).success ||
    !can(s.grants, "projects.view", pid)
  )
    return { error: "Choose a live project." };
  if (!input.success)
    return {
      error:
        "Check " + input.error.issues[0].path.join(" ") + " and try again.",
    };
  const d = input.data;
  const permission: PermissionKey =
    d.op === "measure"
      ? "sitereports.submit"
      : d.op === "review"
        ? "quality.manage"
        : ["require", "issue"].includes(d.op)
          ? "inventory.manage"
          : d.op === "book" && d.resource.startsWith("w:")
            ? "labour.manage"
            : "projects.manage";
  if (d.op !== "hours" && !can(s.grants, permission, pid))
    return { error: "This operation requires additional project access." };
  const db = await createSupabaseServerClient();
  const scope = { cid: s.company.id, pid },
    key = { company_id: s.company.id, project_id: pid };
  let result;
  let message = "Saved.";
  switch (d.op) {
    case "location":
      result = await db
        .from("site_locations")
        .insert({
          ...key,
          tower: d.tower,
          block: d.block,
          floor_name: d.floor_name,
          unit_name: d.unit_name,
        });
      break;
    case "scope": {
      const checklist = d.checklist
        .split("\n")
        .map((x) => x.trim())
        .filter(Boolean);
      if (
        !checklist.length ||
        checklist.length > 20 ||
        checklist.some((x) => x.length > 160)
      )
        return { error: "Use 1–20 checks up to 160 characters each." };
      result = await db
        .from("activity_scopes")
        .insert({
          ...key,
          task_id: d.task_id,
          location_id: d.location_id,
          head_id: d.head_id,
          contractor_id: d.contractor_id || null,
          planned_qty: d.planned_qty,
          uom: d.uom,
          checklist,
        });
      break;
    }
    case "measure": {
      const photo = form.get("photo");
      let path: string | null = null;
      let tag = {};
      if (photo instanceof File && photo.size) {
        if (photo.size > 3500000)
          return { error: "Use an image smaller than 3.5 MB." };
        const reading = z
          .object({
            latitude: z.number().min(-90).max(90),
            longitude: z.number().min(-180).max(180),
            accuracy_m: z.number().nonnegative(),
            located_at: z.iso.datetime(),
          })
          .safeParse(
            (() => {
              try {
                return JSON.parse(String(form.get("gps")));
              } catch {
                return null;
              }
            })(),
          );
        if (!reading.success)
          return { error: "Use the location button before attaching a photo." };
        tag = reading.data;
        let image;
        try {
          image = await sharp(Buffer.from(await photo.arrayBuffer()), {
            limitInputPixels: 40000000,
          })
            .rotate()
            .resize({
              width: 1920,
              height: 1920,
              fit: "inside",
              withoutEnlargement: true,
            })
            .jpeg({ quality: 84 })
            .toBuffer();
        } catch {
          return { error: "Choose a valid JPG, PNG or WebP photo." };
        }
        path = [s.company.id, pid, s.user.id, randomUUID() + ".jpg"].join("/");
        const upload = await db.storage
          .from("site-evidence")
          .upload(path, image, { contentType: "image/jpeg", upsert: false });
        if (upload.error)
          return {
            error: "Could not upload the photo. Check size and site access.",
          };
      }
      result = await db
        .from("site_measurements")
        .insert({
          ...key,
          task_id: d.task_id,
          work_date: d.work_date,
          quantity: d.quantity,
          note: d.note,
          photo_path: path,
          ...tag,
        });
      if (result.error && path) {
        const cleanup = await db.storage.from("site-evidence").remove([path]);
        if (cleanup.error) console.error("Unlinked site image", path);
      }
      message = "Sent for independent inspection.";
      break;
    }
    case "review":
      result = await db.rpc("inspect_measurement", {
        ...scope,
        entry: d.entry,
        approve: d.decision === "verify",
        checks: form.getAll("pass").map(Number),
        notes: d.notes,
      });
      message =
        d.decision === "verify"
          ? "Verified. Task progress updated."
          : "Rejected. Quantity released.";
      break;
    case "equipment":
      result = await db
        .from("site_equipment")
        .insert({ ...key, name: d.name, code: d.code, capacity: d.capacity });
      break;
    case "toggle":
      result = await db
        .from("site_equipment")
        .update({ available: d.available === "yes" })
        .match({ ...key, id: d.machine })
        .select("id")
        .single();
      break;
    case "book": {
      const [kind, id] = d.resource.split(":");
      result = await db.rpc("allocate_hours", {
        ...scope,
        tid: d.task_id,
        worker: kind === "w" ? id : null,
        machine: kind === "e" ? id : null,
        first_day: d.first_day,
        requested: d.requested,
        level_load: !!d.level,
      });
      if (!result.error)
        message = "Reserved " + result.data + " working day(s).";
      break;
    }
    case "hours":
      result = await db.rpc("log_resource_hours", {
        ...scope,
        booking: d.booking,
        worked: d.worked === "cancel" ? null : d.worked,
      });
      break;
    case "require":
      result = await db
        .from("material_requirements")
        .insert({
          ...key,
          task_id: d.task_id,
          item_id: d.item_id,
          quantity: d.quantity,
          needed_on: d.needed_on,
        });
      break;
    case "issue":
      result = await db
        .from("stock_movements")
        .insert({
          ...key,
          item_id: d.item_id,
          task_id: d.task_id,
          actor_id: s.user.id,
          movement_type: "ISSUE",
          quantity: -d.quantity,
          reference: d.reference || null,
        });
      break;
  }
  if (result.error) {
    const msg = result.error.message;
    return {
      error:
        result.error.code === "23505"
          ? "This entry already exists."
          : /^(Choose |Work date|Quantity |Attach |Pass every|A different|Insufficient |Record attendance|Daily hours|Finish the earlier|Resource is unavailable|Check actual|Measurement unavailable|Hours already|Reopen the project)/.test(
                msg,
              )
            ? msg
            : "Could not save. Check the selected project, values and permissions.",
    };
  }
  for (const path of [
    "/projects/" + pid,
    "/projects/" + pid + "/site",
    "/dashboard",
    "/inventory",
    "/dprs",
  ])
    revalidatePath(path);
  return { success: message };
}
