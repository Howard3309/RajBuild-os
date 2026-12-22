import { NextResponse } from "next/server";
import { z } from "zod";
import { getSession } from "@/lib/session";
import { createSupabaseServerClient } from "@/lib/supabase/server";

const privateHeaders = { "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer" };

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const session = await getSession();
  if (session?.mode !== "live" || !z.uuid().safeParse(id).success) {
    return new Response("Document not found.", { status: 404, headers: privateHeaders });
  }

  const supabase = await createSupabaseServerClient();
  const { data: document, error } = await supabase.from("project_documents")
    .select("project_id,storage_path,file_name").eq("id", id).eq("company_id", session.company.id).maybeSingle();
  if (error) return new Response("Document could not be loaded.", { status: 502, headers: privateHeaders });
  if (!document?.storage_path?.startsWith(`${session.company.id}/${document.project_id}/`)) {
    return new Response("Document not found.", { status: 404, headers: privateHeaders });
  }

  const { data } = await supabase.storage.from("project-documents").createSignedUrl(document.storage_path, 60, {
    download: document.file_name || true,
  });
  if (!data?.signedUrl) return new Response("File unavailable.", { status: 404, headers: privateHeaders });
  return NextResponse.redirect(data.signedUrl, { headers: privateHeaders });
}
