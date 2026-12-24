import "server-only";
import { allOptions } from "./pagination";
import type { createSupabaseServerClient } from "./supabase/server";

type Client = Awaited<ReturnType<typeof createSupabaseServerClient>>;

export function projectOptions(db: Client, companyId: string) {
  return allOptions((start, end) => db.from("projects")
    .select("id,code,name", {count:"exact"}).eq("company_id", companyId)
    .order("code").order("id").range(start, end));
}

export function headOptions(db: Client, companyId: string) {
  return allOptions((start, end) => db.from("boq_cost_heads")
    .select("id,project_id,cost_code,title", {count:"exact"}).eq("company_id", companyId)
    .order("cost_code").order("id").range(start, end));
}
