import "server-only";
import { redirect } from "next/navigation";
import { isLiveMode } from "@/lib/env";
import { createSupabaseServerClient } from "@/lib/supabase/server";

/** Accepting an invitation needs a signed-in user but does not need an existing company membership. */
export async function requireInviteUser() {
  if (!isLiveMode) redirect("/sign-in");
  const supabase = await createSupabaseServerClient();
  const { data } = await supabase.auth.getUser();
  if (!data.user) redirect("/sign-in");
  return data.user;
}
