"use client";

import { useActionState } from "react";
import { updateProject, type ProjectFormState } from "./actions";
import type { ProjectRow } from "@/lib/projects";

const input = "w-full rounded-md border border-line bg-white px-3 py-2 text-sm focus:border-navy-700";
const label = "mb-1 block text-sm font-medium text-ink";

export function ProjectEditForm({ project, showContract }: { project: ProjectRow; showContract: boolean }) {
  const [state, action, pending] = useActionState<ProjectFormState, FormData>(updateProject, undefined);
  return (
    <form action={action} className="grid gap-4 p-5 sm:grid-cols-2">
      <input type="hidden" name="id" value={project.id} />
      <div><label htmlFor="edit-code" className={label}>Project code</label><input id="edit-code" name="code" required defaultValue={project.code} className={input} /></div>
      <div><label htmlFor="edit-name" className={label}>Project name</label><input id="edit-name" name="name" required defaultValue={project.name} className={input} /></div>
      <div><label htmlFor="edit-location" className={label}>Location</label><input id="edit-location" name="location" defaultValue={project.location ?? ""} className={input} /></div>
      <div><label htmlFor="edit-rera" className={label}>RERA number</label><input id="edit-rera" name="reraNumber" defaultValue={project.reraNumber ?? ""} className={input} /></div>
      <div><label htmlFor="edit-type" className={label}>Project type</label><select id="edit-type" name="projectType" defaultValue={project.projectType} className={input}><option value="RESIDENTIAL_HIGHRISE">Residential high-rise</option><option value="COMMERCIAL_PARK">Commercial park</option><option value="INDUSTRIAL_LOGISTICS">Industrial logistics</option><option value="VILLA_TOWNSHIP">Villa township</option></select></div>
      <div><label htmlFor="edit-state-code" className={label}>GST state code</label><input id="edit-state-code" name="stateCode" defaultValue={project.stateCode ?? ""} pattern="[0-9]{2}" className={input} /></div>
      <div><label htmlFor="edit-state-name" className={label}>State</label><input id="edit-state-name" name="stateName" defaultValue={project.stateName ?? ""} className={input} /></div>
      <div><label htmlFor="edit-status" className={label}>Status</label>
        <select id="edit-status" name="status" defaultValue={project.status} className={input}>
          <option value="planning">Planning</option><option value="active">Active</option><option value="on_hold">On hold</option><option value="completed">Completed</option>
        </select>
      </div>
      <div><label htmlFor="edit-start" className={label}>Start date</label><input id="edit-start" name="startDate" type="date" defaultValue={project.startDate ?? ""} className={input} /></div>
      <div><label htmlFor="edit-end" className={label}>Target end date</label><input id="edit-end" name="targetEndDate" type="date" defaultValue={project.targetEndDate ?? ""} className={input} /></div>
      <div><label htmlFor="edit-progress" className={label}>Progress (%)</label><input id="edit-progress" name="progress" type="number" min="0" max="100" defaultValue={project.progressPct} className={input} /><p className="mt-1 text-xs text-ink-soft">Calculated from tasks once the project has any.</p></div>
      {showContract && <div><label htmlFor="edit-value" className={label}>Contract value (₹ crore)</label><input id="edit-value" name="contractValueCrore" type="number" step="0.01" min="0" defaultValue={project.contractValuePaise === null ? "" : project.contractValuePaise / 10_000_000 / 100} className={input} /><p className="mt-1 text-xs text-ink-soft">A positive value creates the initial BOQ. Later price edits preserve existing budgets.</p></div>}
      <div className="sm:col-span-2"><button disabled={pending} className="rounded-md bg-navy-900 px-4 py-2 text-sm font-semibold text-white hover:bg-navy-800 disabled:opacity-60">{pending ? "Saving" : "Save project"}</button></div>
      <div className="sm:col-span-2" aria-live="polite">
        {state?.error && <p role="alert" className="rounded-md bg-crit-bg px-3 py-2 text-sm text-crit">{state.error}</p>}
        {state?.ok && <p className="rounded-md bg-ok-bg px-3 py-2 text-sm text-ok">{state.message}</p>}
      </div>
    </form>
  );
}
