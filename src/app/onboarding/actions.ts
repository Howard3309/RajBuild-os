"use server";

import { isLiveMode } from "@/lib/env";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export type OnboardingState = { error?: string } | undefined;

export async function createFirstCompany(_prev: OnboardingState, form: FormData): Promise<OnboardingState> {
  if (!isLiveMode) return { error: "Company setup requires Supabase." };
  const parsed = z.object({
    name: z.string().trim().min(2).max(120),
    legalName: z.string().trim().max(160).optional(),
    gstin: z.string().trim().toUpperCase().regex(/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/).optional().or(z.literal("")),
    stateCode: z.string().trim().regex(/^[0-9]{2}$/, "Enter your two-digit GST state code."),
    stateName: z.string().trim().max(80).optional(),
    city: z.string().trim().max(80).optional(),
  }).safeParse(Object.fromEntries(form));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  if (parsed.data.gstin && !parsed.data.gstin.startsWith(parsed.data.stateCode)) return { error: "State code must match the GSTIN prefix." };
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("create_first_company", {
    p_name: parsed.data.name,
    p_legal_name: parsed.data.legalName || null,
    p_gstin: parsed.data.gstin || null,
    p_state_code: parsed.data.stateCode,
    p_state_name: parsed.data.stateName || null,
    p_city: parsed.data.city || null,
  });
  if (error) return { error: error.message.includes("already exists") ? "A company workspace already exists." : "The company could not be created." };
  (await cookies()).set("rb_company", String(data), { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/" });
  redirect("/dashboard");
}
