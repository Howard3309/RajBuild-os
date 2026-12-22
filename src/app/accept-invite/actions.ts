"use server";

import { redirect } from "next/navigation";
import { cookies } from "next/headers";
import { z } from "zod";
import { requireInviteUser } from "./session";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export type AcceptState = { error?: string } | undefined;

export async function acceptInvitation(_prev: AcceptState, form: FormData): Promise<AcceptState> {
  await requireInviteUser();
  const token = z.string().min(20).max(200).safeParse(form.get("token"));
  if (!token.success) return { error: "This invitation link is incomplete. Ask your administrator to send it again." };

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("accept_invitation", { p_token: token.data });
  if (error) {
    if (/different email/.test(error.message)) return { error: "This invitation was issued to a different email address. Sign in with the invited address." };
    return { error: "This invitation is invalid, expired or already used. Ask your administrator for a new one." };
  }
  (await cookies()).set("rb_company", String(data), { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/" });
  redirect("/dashboard");
}
