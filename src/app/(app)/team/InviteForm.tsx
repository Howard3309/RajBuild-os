"use client";

import { useActionState, useState } from "react";
import { inviteEmployee, type InviteState } from "./actions";
import { ROLE_KEYS, ROLE_TEMPLATES, type RoleKey } from "@/lib/permissions";

const input = "w-full rounded-md border border-line bg-white px-3 py-2 text-sm focus:border-navy-700";
const label = "mb-1 block text-sm font-medium text-ink";

export function InviteForm({ projects, canInviteOwner }: { projects: { id: string; code: string; name: string }[]; canInviteOwner: boolean }) {
  const [state, action, pending] = useActionState<InviteState, FormData>(inviteEmployee, undefined);
  const [access, setAccess] = useState<"company" | "projects">("projects");
  const roles = ROLE_KEYS.filter((k) => k !== "project_member" && (k !== "owner" || canInviteOwner));

  return (
    <form action={action} className="grid gap-4 p-5 sm:grid-cols-2">
      <div className="sm:col-span-2"><label htmlFor="email" className={label}>Employee email</label><input id="email" name="email" type="email" required className={input} /></div>

      <fieldset className="sm:col-span-2">
        <legend className={label}>Access</legend>
        <div className="flex flex-wrap gap-5 text-sm">
          <label className="flex items-center gap-2"><input type="radio" name="access" value="projects" checked={access === "projects"} onChange={() => setAccess("projects")} /> Selected projects only</label>
          <label className="flex items-center gap-2"><input type="radio" name="access" value="company" checked={access === "company"} onChange={() => setAccess("company")} /> All projects in the company</label>
        </div>
      </fieldset>

      {access === "company" ? (
        <div><label htmlFor="companyRole" className={label}>Role</label>
          <select id="companyRole" name="companyRole" defaultValue="accountant" className={input}>
            {roles.map((k) => <option key={k} value={k}>{ROLE_TEMPLATES[k as RoleKey].name}</option>)}
          </select>
          <input type="hidden" name="projectRole" value="site_engineer" />
        </div>
      ) : (
        <>
          <div><label htmlFor="projectRole" className={label}>Role on these projects</label>
            <select id="projectRole" name="projectRole" defaultValue="site_engineer" className={input}>
              {roles.filter((k) => k !== "owner" && k !== "system_administrator").map((k) => <option key={k} value={k}>{ROLE_TEMPLATES[k as RoleKey].name}</option>)}
            </select>
            <input type="hidden" name="companyRole" value="project_member" />
          </div>
          <fieldset><legend className={label}>Projects</legend>
            <div className="max-h-40 space-y-1.5 overflow-y-auto rounded-md border border-line p-3 text-sm">
              {projects.length === 0 && <p className="text-ink-faint">No projects available yet.</p>}
              {projects.map((p) => <label key={p.id} className="flex items-center gap-2"><input type="checkbox" name="projectIds" value={p.id} /> {p.name} <span className="text-xs text-ink-faint">{p.code}</span></label>)}
            </div>
          </fieldset>
        </>
      )}

      <div className="sm:col-span-2"><button disabled={pending} className="rounded-md bg-navy-900 px-4 py-2 text-sm font-semibold text-white hover:bg-navy-800 disabled:opacity-60">{pending ? "Creating invitation" : "Invite employee"}</button></div>
      <div className="sm:col-span-2" aria-live="polite">
        {state?.error && <p role="alert" className="rounded-md bg-crit-bg px-3 py-2 text-sm text-crit">{state.error}</p>}
        {state?.ok && (
          <div className="rounded-md bg-ok-bg px-3 py-2 text-sm text-ok">
            <p>{state.message}</p>
            {state.link && <p className="mt-2 break-all rounded bg-white px-2 py-1.5 font-medium text-ink select-all">{state.link}</p>}
          </div>
        )}
      </div>
    </form>
  );
}
