import { revalidatePath } from "next/cache";
import { getSession } from "@/lib/session";
import { listProjects } from "@/lib/projects";
import { can } from "@/lib/permissions";
import { dprRecord, mobileInput } from "@/lib/dpr-input";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";
function response(body: object, status = 200) {
  return Response.json(body, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });
}
export async function GET() {
  const s = await getSession();
  if (s?.mode !== "live") return response({}, 401);
  const projects = (await listProjects(s))
    .filter((p) => can(s.grants, "sitereports.submit", p.id))
    .map((p) => ({ id: p.id, code: p.code }));
  return response({ user: s.user.id, company: s.company.id, projects });
}
export async function POST(req: Request) {
  const s = await getSession();
  if (s?.mode !== "live") return response({}, 401);
  if (
    req.headers.get("content-type") !== "application/json" ||
    req.headers.get("x-rajbuild") !== "offline-dpr"
  )
    return response({}, 400);
  const input = mobileInput.safeParse(await req.json().catch(() => null));
  if (!input.success) return response({}, 422);
  const d = input.data;
  if (
    s.user.id !== d.user ||
    s.company.id !== d.company ||
    !can(s.grants, "projects.view", d.projectId) ||
    !can(s.grants, "sitereports.submit", d.projectId)
  )
    return response({}, 403);
  const db = await createSupabaseServerClient();
  const row = {
    ...dprRecord(d, s.company.id, s.user.id),
    offline_id: d.offlineId,
  };
  const { error } = await db.from("site_dprs").insert(row);
  if (error) {
    if (error.code !== "23505") return response({}, 409);
    const { data } = await db
      .from("site_dprs")
      .select("*")
      .match({
        company_id: s.company.id,
        logged_by_user_id: s.user.id,
        offline_id: d.offlineId,
      })
      .maybeSingle();
    if (!data || Object.entries(row).some(([key, v]) => data[key] !== v))
      return response({}, 409);
  }
  revalidatePath("/dprs");
  revalidatePath("/dashboard");
  revalidatePath("/projects/" + d.projectId);
  return response({ saved: d.offlineId });
}
