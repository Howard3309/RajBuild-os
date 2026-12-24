"use client";

import { useActionState } from "react";
import { createProject, type ProjectFormState } from "./actions";

const input = "w-full rounded-md border border-line bg-white px-3 py-2 text-sm focus:border-navy-700";
const label = "mb-1 block text-sm font-medium text-ink";

export function NewProjectForm({ showContract }: { showContract: boolean }) {
  const [state, action, pending] = useActionState<ProjectFormState, FormData>(createProject, undefined);
  return (
    <form action={action} className="grid gap-4 p-5 sm:grid-cols-2">
      <div><label htmlFor="code" className={label}>Project code</label><input id="code" name="code" required placeholder="RE-HYD-06" className={input} /></div>
      <div><label htmlFor="name" className={label}>Project name</label><input id="name" name="name" required className={input} /></div>
      <div><label htmlFor="location" className={label}>Location</label><input id="location" name="location" className={input} /></div>
      <div><label htmlFor="reraNumber" className={label}>RERA number</label><input id="reraNumber" name="reraNumber" className={input} /></div>
      <div><label htmlFor="projectType" className={label}>Project type</label><select id="projectType" name="projectType" defaultValue="RESIDENTIAL_HIGHRISE" className={input}><option value="RESIDENTIAL_HIGHRISE">Residential high-rise</option><option value="COMMERCIAL_PARK">Commercial park</option><option value="INDUSTRIAL_LOGISTICS">Industrial logistics</option><option value="VILLA_TOWNSHIP">Villa township</option></select></div>
      <div><label htmlFor="stateCode" className={label}>GST state code</label><input id="stateCode" name="stateCode" pattern="[0-9]{2}" placeholder="27" className={input} /></div>
      <div><label htmlFor="stateName" className={label}>State</label><input id="stateName" name="stateName" placeholder="Maharashtra" className={input} /></div>
      <div><label htmlFor="status" className={label}>Status</label>
        <select id="status" name="status" defaultValue="planning" className={input}>
          <option value="planning">Planning</option><option value="active">Active</option><option value="on_hold">On hold</option><option value="completed">Completed</option>
        </select></div>
      <div><label htmlFor="startDate" className={label}>Start date</label><input id="startDate" name="startDate" type="date" className={input} /></div>
      <div><label htmlFor="targetEndDate" className={label}>Target end date</label><input id="targetEndDate" name="targetEndDate" type="date" className={input} /></div>
      {showContract && <div><label htmlFor="contractValueCrore" className={label}>Contract value (₹ crore)</label><input id="contractValueCrore" name="contractValueCrore" type="number" step="0.01" min="0" className={input} /><p className="mt-1 text-xs text-ink-soft">A positive value creates the initial BOQ. Later price edits preserve existing budgets.</p></div>}
      <div className="flex items-end">
        <button disabled={pending} className="rounded-md bg-navy-900 px-4 py-2 text-sm font-semibold text-white hover:bg-navy-800 disabled:opacity-60">{pending ? "Creating project" : "Create project"}</button>
      </div>
      <div className="sm:col-span-2" aria-live="polite">
        {state?.error && <p role="alert" className="rounded-md bg-crit-bg px-3 py-2 text-sm text-crit">{state.error}</p>}
        {state?.ok && <p className="rounded-md bg-ok-bg px-3 py-2 text-sm text-ok">{state.message}</p>}
      </div>
    </form>
  );
}
