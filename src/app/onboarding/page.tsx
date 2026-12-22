import { isLiveMode } from "@/lib/env";
import { redirect } from "next/navigation";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { BrandLockup } from "@/components/Brand";
import { OnboardingForm } from "./OnboardingForm";

export default async function OnboardingPage() {
  if (!isLiveMode) redirect("/sign-in");
  const supabase = await createSupabaseServerClient();
  const { data } = await supabase.auth.getUser();
  if (!data.user) redirect("/sign-in");
  const { data: memberships, error } = await supabase.from("memberships").select("id").eq("user_id", data.user.id).eq("status","active").limit(1);
  if (error) throw new Error("Company membership could not be loaded.");
  if (memberships?.length) redirect("/dashboard");
  return (
    <main className="min-h-screen bg-surface px-5 py-10">
      <div className="mx-auto max-w-xl">
        <div className="mb-8"><BrandLockup /></div>
        <section className="rounded-lg border border-line bg-white">
          <div className="border-b border-line px-5 py-4">
            <h1 className="text-xl font-bold text-ink">Create your company workspace</h1>
            <p className="mt-1 text-sm text-ink-soft">You will become the owner and can invite employees and manage projects.</p>
          </div>
          <OnboardingForm />
        </section>
      </div>
    </main>
  );
}
