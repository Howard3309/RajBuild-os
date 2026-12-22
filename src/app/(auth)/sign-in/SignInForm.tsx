"use client";

import { useActionState } from "react";
import { signIn, type FormState } from "./actions";

export function SignInForm({ next }: { next: string }) {
  const [state, action, pending] = useActionState<FormState, FormData>(signIn, undefined);
  return (
    <form action={action} className="space-y-4" noValidate>
      <input type="hidden" name="next" value={next} />
      <div>
        <label htmlFor="email" className="mb-1.5 block text-sm font-medium text-ink">Work email</label>
        <input id="email" name="email" type="email" autoComplete="username" required
          className="w-full rounded-md border border-line bg-white px-3 py-2.5 text-sm focus:border-navy-700" />
      </div>
      <div>
        <label htmlFor="password" className="mb-1.5 block text-sm font-medium text-ink">Password</label>
        <input id="password" name="password" type="password" autoComplete="current-password" required
          className="w-full rounded-md border border-line bg-white px-3 py-2.5 text-sm focus:border-navy-700" />
      </div>
      {state?.error && <p role="alert" className="rounded-md bg-crit-bg px-3 py-2 text-sm text-crit">{state.error}</p>}
      <button type="submit" disabled={pending}
        className="w-full rounded-md bg-navy-900 px-4 py-2.5 text-sm font-semibold text-white hover:bg-navy-800 disabled:opacity-60">
        {pending ? "Signing in" : "Sign in"}
      </button>
    </form>
  );
}
