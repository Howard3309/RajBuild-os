"use client";

import { useActionState } from "react";
import {
  saveMilestone, addProjectDocument, assignProjectTeamMember,
  type ModuleActionState,
} from "./module-actions";

const input = "w-full rounded-md border border-line bg-white px-3 py-2 text-sm focus:border-navy-700";
const label = "mb-1 block text-sm font-medium text-ink";

function Result({ state }: { state: ModuleActionState }) {
  return (
    <div aria-live="polite">
      {state?.error && <p role="alert" className="rounded-md bg-crit-bg px-3 py-2 text-sm text-crit">{state.error}</p>}
      {state?.ok && <p className="rounded-md bg-ok-bg px-3 py-2 text-sm text-ok">{state.message}</p>}
    </div>
  );
}

export type Milestone = {
  id:string; name:string; start_date:string|null; due_date:string|null; status:string; progress_pct:number|null;
};

export function MilestoneForm({ projectId, milestone:m }: { projectId:string; milestone?:Milestone }) {
  const [state, action, pending] = useActionState<ModuleActionState, FormData>(saveMilestone, undefined);
  return <form action={action} className="grid gap-3 p-5 sm:grid-cols-2">
    <input type="hidden" name="projectId" value={projectId} />
    {m && <input type="hidden" name="milestoneId" value={m.id} />}
    <label className={label+" sm:col-span-2"}>Milestone
      <input name="name" required defaultValue={m?.name} placeholder="Tower A structural work" className={input} />
    </label>
    <label className={label}>Start date<input name="startDate" type="date" defaultValue={m?.start_date ?? ""} className={input} /></label>
    <label className={label}>Due date<input name="dueDate" type="date" defaultValue={m?.due_date ?? ""} className={input} /></label>
    <label className={label}>Status<select name="status" defaultValue={m?.status ?? "planned"} className={input}>
      <option value="planned">Planned</option><option value="in_progress">In progress</option>
      <option value="completed">Completed</option><option value="blocked">Blocked</option>
    </select></label>
    <label className={label}>Complete (%)<input type="number" name="progress" min="0" max="100" defaultValue={m?.progress_pct ?? ""} className={input} /></label>
    <p className="text-xs text-ink-soft sm:col-span-2">Set both dates for a bar or just a due date for a marker. Completed sets progress to 100%.</p>
    <div className="sm:col-span-2"><button disabled={pending} className="rounded-md bg-navy-900 px-4 py-2 text-sm font-semibold text-white">
      {pending ? "Saving" : m ? "Save milestone" : "Add milestone"}</button></div>
    <div className="sm:col-span-2"><Result state={state} /></div>
  </form>;
}

export function DocumentForm({ projectId }: { projectId: string }) {
  const [state, action, pending] = useActionState<ModuleActionState, FormData>(addProjectDocument, undefined);
  return (
    <form action={action} className="grid gap-3 p-5 sm:grid-cols-2">
      <input type="hidden" name="projectId" value={projectId} />
      <div><label htmlFor="document-title" className={label}>Document title</label><input id="document-title" name="title" required placeholder="Issued structural drawings" className={input} /></div>
      <div><label htmlFor="document-type" className={label}>Type</label><select id="document-type" name="documentType" className={input}><option value="drawing">Drawing</option><option value="contract">Contract</option><option value="permit">Permit</option><option value="report">Report</option><option value="other">Other</option></select></div>
      <div className="sm:col-span-2"><label htmlFor="document-url" className={label}>HTTPS document URL</label><input id="document-url" name="externalUrl" type="url" required placeholder="https://..." className={input} /></div>
      <div className="sm:col-span-2"><button disabled={pending} className="rounded-md bg-navy-900 px-4 py-2 text-sm font-semibold text-white disabled:opacity-60">{pending ? "Adding" : "Add document"}</button></div>
      <div className="sm:col-span-2"><Result state={state} /></div>
    </form>
  );
}

export function TeamAssignmentForm({ projectId, members }: { projectId: string; members: { id: string; name: string; email: string }[] }) {
  const [state, action, pending] = useActionState<ModuleActionState, FormData>(assignProjectTeamMember, undefined);
  return (
    <form action={action} className="grid gap-3 p-5 sm:grid-cols-3">
      <input type="hidden" name="projectId" value={projectId} />
      <div><label htmlFor="team-user" className={label}>Employee</label><select id="team-user" name="userId" required className={input}><option value="">Select employee</option>{members.map((m) => <option key={m.id} value={m.id}>{m.name || m.email}</option>)}</select></div>
      <div><label htmlFor="team-role" className={label}>Project role</label><select id="team-role" name="roleKey" className={input}><option value="project_manager">Project Manager</option><option value="accountant">Accountant</option><option value="site_engineer">Site Engineer</option><option value="hr_labour_manager">HR / Labour Manager</option><option value="procurement_manager">Procurement Manager</option><option value="store_manager">Store Manager</option></select></div>
      <div className="flex items-end"><button disabled={pending} className="rounded-md bg-navy-900 px-4 py-2 text-sm font-semibold text-white disabled:opacity-60">{pending ? "Assigning" : "Assign"}</button></div>
      <div className="sm:col-span-3"><Result state={state} /></div>
    </form>
  );
}
