import { z } from "zod";

const schema = z.object({
  NEXT_PUBLIC_SUPABASE_URL: z.string().url().optional(),
  NEXT_PUBLIC_SUPABASE_ANON_KEY: z.string().min(20).optional(),
  RAJBUILD_ALLOW_DEMO: z.enum(["true", "false"]).optional(),
});

const parsed = schema.safeParse({
  NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL || undefined,
  NEXT_PUBLIC_SUPABASE_ANON_KEY: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || undefined,
  RAJBUILD_ALLOW_DEMO: process.env.RAJBUILD_ALLOW_DEMO || undefined,
});

if (!parsed.success) {
  // Fail loudly: a malformed Supabase configuration must never fall back silently.
  throw new Error(`Invalid environment configuration: ${parsed.error.message}`);
}

const env = parsed.data;

/** Live mode requires both Supabase values. Only the anon key is used by this app; no service-role key is read anywhere. */
export const isLiveMode = Boolean(env.NEXT_PUBLIC_SUPABASE_URL && env.NEXT_PUBLIC_SUPABASE_ANON_KEY);

/** Demo workspace is available in development, or in production only when explicitly enabled. */
export const isDemoAllowed = !isLiveMode && (process.env.NODE_ENV !== "production" || env.RAJBUILD_ALLOW_DEMO === "true");

export const supabaseConfig = {
  url: env.NEXT_PUBLIC_SUPABASE_URL ?? "",
  anonKey: env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "",
};
