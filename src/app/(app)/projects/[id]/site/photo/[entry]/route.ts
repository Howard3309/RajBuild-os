import { requireSession } from "@/lib/session";
import { createSupabaseServerClient } from "@/lib/supabase/server";
export async function GET(
  _: Request,
  { params }: { params: Promise<{ id: string; entry: string }> },
) {
  const { id, entry } = await params;
  const s = await requireSession();
  if (s.mode !== "live") return new Response(null, { status: 404 });
  const db = await createSupabaseServerClient();
  const { data } = await db
    .from("site_measurements")
    .select("photo_path")
    .match({ company_id: s.company.id, project_id: id, id: entry })
    .maybeSingle();
  if (!data?.photo_path) return new Response(null, { status: 404 });
  const image = await db.storage
    .from("site-evidence")
    .download(data.photo_path);
  if (!image.data) return new Response(null, { status: 404 });
  return new Response(image.data, {
    headers: {
      "Content-Type": "image/jpeg",
      "Cache-Control": "private, no-store",
      "Content-Security-Policy": "default-src 'none'; sandbox",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
