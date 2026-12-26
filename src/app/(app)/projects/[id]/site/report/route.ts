import { requireSession } from "@/lib/session";
import { can } from "@/lib/permissions";
import { dailyReport } from "@/lib/daily-report";
import { workbook, pdf } from "@/lib/report-files";
import { z } from "zod";
import { createSupabaseServerClient } from "@/lib/supabase/server";
export async function GET(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params,
    s = await requireSession();
  const query = new URL(req.url).searchParams;
  const day = query.get("date"),
    format = query.get("format");
  if (
    !day ||
    !z.iso.date().safeParse(day).success ||
    !["pdf", "xlsx"].includes(format ?? "")
  )
    return new Response(null, { status: 400 });
  if (s.mode !== "live" || !can(s.grants, "sitereports.submit", id))
    return new Response(null, { status: 403 });
  const db = await createSupabaseServerClient();
  const { data } = await db
    .from("projects")
    .select("name")
    .match({ id, company_id: s.company.id })
    .maybeSingle();
  if (!data) return new Response(null, { status: 404 });
  const report = await dailyReport(s.company.id, id, data.name, day);
  const bytes = format === "pdf" ? await pdf(report) : await workbook(report);
  return new Response(bytes, {
    headers: {
      "Content-Type":
        format === "pdf"
          ? "application/pdf"
          : "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="DPR-${day}.${format}"`,
      "Cache-Control": "private, no-store",
    },
  });
}
