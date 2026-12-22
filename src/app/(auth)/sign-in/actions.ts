"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { isDemoAllowed, isLiveMode } from "@/lib/env";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { DEMO_COOKIE } from "@/lib/session";
import { isDemoPersona } from "@/lib/demo-data";

export type FormState = { error?: string } | undefined;

const signInAttempts = new Map<string, { count: number; resetAt: number }>();
const SIGN_IN_LIMIT = 5;
const SIGN_IN_WINDOW_MS = 15 * 60 * 1000;
let lastSignInCleanup = 0;

const credentials = z.object({ email: z.string().trim().email("Enter a valid email address."), password: z.string().min(1, "Enter your password.") });

function safeNext(value: FormDataEntryValue | null) {
  if (typeof value !== "string" || !value.startsWith("/")) return "/dashboard";
  const origin = "https://rajbuild.invalid";
  try {
    const destination = new URL(value, origin);
    if (destination.origin === origin && !destination.pathname.startsWith("//")) {
      return destination.pathname + destination.search + destination.hash;
    }
  } catch {
    return "/dashboard";
  }
  return "/dashboard";
}

export async function signIn(_prev: FormState, form: FormData): Promise<FormState> {
  if (!isLiveMode) return { error: "Sign-in is not configured for this environment. Set the Supabase variables described in README.md." };
  const parsed = credentials.safeParse({ email: form.get("email"), password: form.get("password") });
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const now = Date.now();
  const email = parsed.data.email.toLowerCase();
  if (now - lastSignInCleanup >= SIGN_IN_WINDOW_MS) {
    for (const [key, attempt] of signInAttempts) {
      if (attempt.resetAt <= now) signInAttempts.delete(key);
    }
    lastSignInCleanup = now;
  }
  const attempt = signInAttempts.get(email);
  if (attempt && attempt.resetAt > now && attempt.count >= SIGN_IN_LIMIT) {
    return { error: "Too many sign-in attempts. Wait 15 minutes and try again." };
  }
  if (!attempt || attempt.resetAt <= now) {
    signInAttempts.set(email, { count: 1, resetAt: now + SIGN_IN_WINDOW_MS });
  } else {
    attempt.count += 1;
  }

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.auth.signInWithPassword(parsed.data);
  if (error) return { error: "Email or password is incorrect." };
  signInAttempts.delete(email);
  redirect(safeNext(form.get("next")));
}

export async function enterDemo(form: FormData) {
  if (!isDemoAllowed) throw new Error("Demo workspace is disabled in this environment.");
  const persona = form.get("persona");
  if (!isDemoPersona(persona)) throw new Error("Unknown demo persona.");
  (await cookies()).set(DEMO_COOKIE, persona, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: 60 * 60 * 8 });
  redirect("/dashboard");
}

export async function signOut() {
  if (isLiveMode) {
    const supabase = await createSupabaseServerClient();
    await supabase.auth.signOut();
  }
  (await cookies()).delete(DEMO_COOKIE);
  redirect("/sign-in");
}
