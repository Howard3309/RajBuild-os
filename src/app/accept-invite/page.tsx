export const dynamic = "force-dynamic";

import type { Metadata } from "next";
import { BrandLockup } from "@/components/Brand";
import { requireInviteUser } from "./session";
import { AcceptForm } from "./AcceptForm";

export const metadata: Metadata = { title: "Accept invitation" };

export default async function AcceptInvitePage({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  const user = await requireInviteUser();
  const { token } = await searchParams;
  return (
    <main className="flex min-h-screen items-center justify-center bg-surface px-6">
      <div className="w-full max-w-sm rounded-lg border border-line bg-white p-8">
        <div className="mb-6 rounded-md bg-navy-950 p-4"><BrandLockup /></div>
        <h1 className="text-xl font-bold text-ink">Join your company workspace</h1>
        <p className="mb-5 mt-1 text-sm text-ink-soft">You are signed in as {user.email}. The invitation only works for the address it was sent to.</p>
        {token ? <AcceptForm token={token} /> : <p role="alert" className="rounded-md bg-crit-bg px-3 py-2 text-sm text-crit">This link has no invitation token. Ask your administrator to send it again.</p>}
      </div>
    </main>
  );
}
