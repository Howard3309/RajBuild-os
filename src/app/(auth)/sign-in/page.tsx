import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { BrandLockup } from "@/components/Brand";
import { isDemoAllowed, isLiveMode } from "@/lib/env";
import { getSession } from "@/lib/session";
import { DEMO_PERSONAS } from "@/lib/demo-data";
import { SignInForm } from "./SignInForm";
import { enterDemo } from "./actions";

export const metadata: Metadata = { title: "Sign in" };

export default async function SignInPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  if (await getSession()) redirect("/dashboard");
  const { next } = await searchParams;
  const safeNext = next && next.startsWith("/") && !next.startsWith("//") ? next : "/dashboard";

  return (
    <main className="grid min-h-screen lg:grid-cols-[1.1fr_1fr]">
      <section className="flex flex-col justify-between bg-navy-950 px-8 py-10 text-white sm:px-14">
        <BrandLockup />
        <div className="my-16 max-w-md">
          <h1 className="text-4xl font-bold leading-tight tracking-tight">Build smarter. Control everything.</h1>
          <p className="mt-5 text-base leading-relaxed text-navy-300">
            One workspace for every project, budget, purchase order and site report, with each person seeing only what their role allows.
          </p>
        </div>
        <p className="text-xs text-navy-300">All amounts in INR. Times in Asia/Kolkata.</p>
      </section>

      <section className="flex items-center justify-center bg-white px-6 py-12">
        <div className="w-full max-w-sm">
          <h2 className="text-2xl font-bold tracking-tight text-ink">Sign in to your workspace</h2>
          <p className="mb-6 mt-1 text-sm text-ink-soft">Use the email address your company administrator invited.</p>

          {isLiveMode && <SignInForm next={safeNext} />}

          {!isLiveMode && !isDemoAllowed && (
            <p role="alert" className="rounded-md bg-crit-bg px-3 py-2 text-sm text-crit">
              This environment has no authentication configured. Set NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY (see README.md).
            </p>
          )}

          {!isLiveMode && isDemoAllowed && (
            <div>
              <p className="mb-4 rounded-md border border-warn/30 bg-warn-bg px-3 py-2 text-sm text-warn">
                Supabase is not configured, so this is the <strong>demo workspace</strong> with sample data. Choose who to sign in as.
              </p>
              <div className="space-y-2">
                {Object.entries(DEMO_PERSONAS).map(([key, p]) => (
                  <form key={key} action={enterDemo}>
                    <input type="hidden" name="persona" value={key} />
                    <button type="submit" className="w-full rounded-md border border-line bg-white px-4 py-3 text-left hover:border-navy-700 hover:bg-surface">
                      <span className="block text-sm font-semibold text-ink">{p.label}</span>
                      <span className="block text-xs text-ink-soft">{p.description}</span>
                    </button>
                  </form>
                ))}
              </div>
            </div>
          )}
        </div>
      </section>
    </main>
  );
}
