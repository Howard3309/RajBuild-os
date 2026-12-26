"use client";

import { useActionState, useState } from "react";
import { setCompanyState, createVendor, submitPayment, decidePayment, markPaymentPaid, proposeBudgetRevision, decideBudgetRevision, logDpr, type ActionState } from "./actions";
import { TDS_SECTION_META, ALLOWED_GST_RATES } from "@/lib/finance";

const input = "w-full rounded-md border border-line bg-white px-3 py-2 text-sm";
const label = "mb-1 block text-sm font-medium text-ink";

function Result({ state }: { state: ActionState }) {
  return <div aria-live="polite">{state?.error ? <p role="alert" className="rounded-md bg-crit-bg px-3 py-2 text-sm text-crit">{state.error}</p> : state?.ok ? <p className="rounded-md bg-ok-bg px-3 py-2 text-sm text-ok">{state.message}</p> : null}</div>;
}

export function VendorForm() {
  const [state,action,pending] = useActionState<ActionState,FormData>(createVendor,undefined);
  return <form action={action} className="grid gap-4 p-5 sm:grid-cols-2">
    <div><label className={label} htmlFor="vendor-name">Vendor name</label><input id="vendor-name" name="name" required className={input}/></div>
    <div><label className={label} htmlFor="trade">Trade category</label><input id="trade" name="tradeCategory" required placeholder="Civil contractor" className={input}/></div>
    <div><label className={label} htmlFor="gstin">GSTIN</label><input id="gstin" name="gstin" required className={`${input} uppercase`}/></div>
    <div><label className={label} htmlFor="pan">PAN (optional)</label><input id="pan" name="pan" className={`${input} uppercase`}/></div>
    <div><label className={label} htmlFor="state">State</label><input id="state" name="stateName" required className={input}/></div>
    <div><label className={label} htmlFor="contractor">Contractor type</label><select id="contractor" name="contractorType" className={input}><option value="COMPANY_FIRM">Company / Firm</option><option value="INDIVIDUAL_HUF">Individual / HUF</option><option value="PROFESSIONAL">Professional</option></select></div>
    <div className="sm:col-span-2"><label className={label} htmlFor="tds">Default TDS section</label><select id="tds" name="tdsSection" className={input}>{Object.entries(TDS_SECTION_META).map(([k,v])=> <option key={k} value={k}>{v.label}</option>)}</select></div>
    <div className="sm:col-span-2"><button disabled={pending} className="rounded-md bg-navy-900 px-4 py-2 text-sm font-semibold text-white">{pending?"Saving":"Add vendor"}</button></div>
    <div className="sm:col-span-2"><Result state={state}/></div>
  </form>;
}

export function PaymentForm({projects,vendors,heads}:{projects:{id:string;code:string;name:string}[];vendors:{id:string;name:string;default_tds_section:string}[];heads:{id:string;project_id:string;cost_code:string;title:string}[]}) {
  const [state,action,pending]=useActionState<ActionState,FormData>(submitPayment,undefined);
  const [projectId, setProjectId] = useState(projects[0]?.id ?? "");
  return <form action={action} className="grid gap-4 p-5 sm:grid-cols-2">
    <div><label className={label} htmlFor="pay-project">Project</label><select id="pay-project" value={projectId} onChange={event => setProjectId(event.target.value)} name="projectId" required className={input}>{projects.map(p=><option key={p.id} value={p.id}>{p.code} - {p.name}</option>)}</select></div>
    <div><label className={label} htmlFor="pay-head">BOQ cost head</label><select id="pay-head" key={projectId} required name="costHeadId" className={input}>{!heads.some(h=>h.project_id===projectId) && <option value="">No BOQ for this project</option>}{heads.filter(h=>h.project_id===projectId).map(h=><option key={h.id} value={h.id}>{h.cost_code} - {h.title}</option>)}</select></div>
    <div><label className={label} htmlFor="pay-vendor">Vendor</label><select id="pay-vendor" name="vendorId" required className={input}>{vendors.map(v=><option key={v.id} value={v.id}>{v.name}</option>)}</select></div>
    <div><label className={label} htmlFor="invoice-date">Invoice date</label><input id="invoice-date" name="invoiceDate" type="date" required className={input}/></div>
    <div><label className={label} htmlFor="bill-no">Bill number</label><input id="bill-no" name="billNumber" required className={input}/></div>
    <div className="sm:col-span-2"><label className={label} htmlFor="work">Work description</label><input id="work" name="workDescription" required className={input}/></div>
    <div><label className={label} htmlFor="taxable">Taxable amount (₹)</label><input id="taxable" name="taxableRupees" type="number" min="0.01" step="0.01" required className={input}/></div>
    <div><label className={label} htmlFor="gst">GST rate</label><select id="gst" name="gstRate" className={input}>{ALLOWED_GST_RATES.map(r=><option key={r} value={r}>{r}%</option>)}</select></div>
    <div><label className={label} htmlFor="tds">TDS section</label><select id="tds" name="tdsSection" className={input}>{Object.entries(TDS_SECTION_META).map(([k,v])=><option key={k} value={k}>{v.label}</option>)}</select></div>
    <div><label className={label} htmlFor="retention">Retention (%)</label><input id="retention" name="retentionPercent" type="number" min="0" max="25" step="0.5" defaultValue="5" className={input}/></div>
    <div className="sm:col-span-2"><button disabled={pending} className="rounded-md bg-navy-900 px-4 py-2 text-sm font-semibold text-white">{pending?"Submitting":"Submit RA bill"}</button></div>
    <div className="sm:col-span-2"><Result state={state}/></div>
  </form>;
}

export function PaymentDecisionForm({id}:{id:string}) {
  const [state,action,pending]=useActionState<ActionState,FormData>(decidePayment,undefined);
  return <form action={action} className="flex flex-wrap items-center gap-2"><input type="hidden" name="id" value={id}/><input name="notes" required minLength={4} placeholder="Review note" className={`${input} max-w-64`}/><button name="decision" value="APPROVED" disabled={pending} className="rounded bg-ok px-3 py-1.5 text-xs font-semibold text-white">Approve</button><button name="decision" value="REJECTED" disabled={pending} className="rounded bg-crit px-3 py-1.5 text-xs font-semibold text-white">Reject</button><Result state={state}/></form>;
}

export function MarkPaidForm({id}:{id:string}) {
  const [state,action,pending]=useActionState<ActionState,FormData>(markPaymentPaid,undefined);
  return <form action={action} className="flex items-center gap-2"><input type="hidden" name="id" value={id}/><input name="amount" type="number" step="0.01" min="0.01" aria-label="Transferred rupees" placeholder="Transferred ₹" className={input} required/><input name="utr" required placeholder="UTR / NEFT / RTGS" className={`${input} max-w-56`}/><button disabled={pending} className="rounded bg-navy-900 px-3 py-1.5 text-xs font-semibold text-white">{pending?"Saving":"Mark paid"}</button><Result state={state}/></form>;
}

export function BudgetRevisionForm({projects,heads}:{projects:{id:string;code:string;name:string}[];heads:{id:string;project_id:string;cost_code:string;title:string}[]}) {
  const [state,action,pending]=useActionState<ActionState,FormData>(proposeBudgetRevision,undefined);
  const [projectId, setProjectId] = useState(projects[0]?.id ?? "");
  return <form action={action} className="grid gap-4 p-5 sm:grid-cols-2">
    <div><label className={label} htmlFor="rev-project">Project</label><select id="rev-project" value={projectId} onChange={event => setProjectId(event.target.value)} name="projectId" className={input}>{projects.map(p=><option key={p.id} value={p.id}>{p.code} - {p.name}</option>)}</select></div>
    <div><label className={label} htmlFor="rev-head">BOQ cost head</label><select id="rev-head" key={projectId} required name="costHeadId" className={input}>{!heads.some(h=>h.project_id===projectId) && <option value="">No BOQ for this project</option>}{heads.filter(h=>h.project_id===projectId).map(h=><option key={h.id} value={h.id}>{h.cost_code} - {h.title}</option>)}</select></div>
    <div><label className={label} htmlFor="delta">Delta (₹ lakh)</label><input id="delta" name="deltaLakhs" type="number" step="0.5" required className={input}/></div>
    <div><label className={label} htmlFor="justification">Justification</label><input id="justification" name="justification" required minLength={10} className={input}/></div>
    <div className="sm:col-span-2"><button disabled={pending} className="rounded-md bg-navy-900 px-4 py-2 text-sm font-semibold text-white">{pending?"Submitting":"Propose revision"}</button></div>
    <div className="sm:col-span-2"><Result state={state}/></div>
  </form>;
}

export function BudgetDecisionForm({id}:{id:string}) {
  const [state,action,pending]=useActionState<ActionState,FormData>(decideBudgetRevision,undefined);
  return <form action={action} className="flex flex-wrap items-center gap-2"><input type="hidden" name="id" value={id}/><input name="notes" required minLength={4} placeholder="Review note" className={`${input} max-w-64`}/><button name="decision" value="APPROVED" disabled={pending} className="rounded bg-ok px-3 py-1.5 text-xs font-semibold text-white">Approve</button><button name="decision" value="REJECTED" disabled={pending} className="rounded bg-crit px-3 py-1.5 text-xs font-semibold text-white">Reject</button><Result state={state}/></form>;
}

export function DprForm({projects, today}:{today:string;projects:{id:string;code:string;name:string}[]}) {
  const [state,action,pending]=useActionState<ActionState,FormData>(logDpr,undefined);
  return <form action={action} className="grid gap-4 p-5 sm:grid-cols-2 lg:grid-cols-4">
    <div className="sm:col-span-2"><label className={label} htmlFor="dpr-project">Project</label><select id="dpr-project" name="projectId" className={input}>{projects.map(p=><option key={p.id} value={p.id}>{p.code} - {p.name}</option>)}</select></div>
    <div><label className={label} htmlFor="dpr-date">Report date</label><input id="dpr-date" name="reportDate" type="date" defaultValue={today} max={today} required className={input}/></div>
    <div><label className={label} htmlFor="weather">Weather</label><select id="weather" name="weather" className={input}><option>CLEAR</option><option>HUMID</option><option>LIGHT_RAIN</option><option>HEAVY_RAIN</option></select></div>
    <div><label className={label} htmlFor="site-progress">Site completion (%)</label><input id="site-progress" name="siteProgress" type="number" min="0" max="100" placeholder="Optional estimate" className={input}/></div>
    <div><label className={label} htmlFor="skilled">Skilled workforce</label><input id="skilled" name="skilled" type="number" min="0" required className={input}/></div>
    <div><label className={label} htmlFor="unskilled">Unskilled workforce</label><input id="unskilled" name="unskilled" type="number" min="0" required className={input}/></div>
    <div><label className={label} htmlFor="concrete">Concrete (m³)</label><input id="concrete" name="concrete" type="number" min="0" step="0.5" required className={input}/></div>
    <div><label className={label} htmlFor="steel">Steel (MT)</label><input id="steel" name="steel" type="number" min="0" step="0.5" required className={input}/></div>
    <div><label className={label} htmlFor="incidents">Safety incidents</label><input id="incidents" name="incidents" type="number" min="0" defaultValue="0" required className={input}/></div>
    <div className="sm:col-span-2 lg:col-span-3"><label className={label} htmlFor="summary">Milestone summary</label><input id="summary" name="summary" required minLength={8} className={input}/></div>
    <div className="flex items-end"><button disabled={pending} className="rounded-md bg-navy-900 px-4 py-2 text-sm font-semibold text-white">{pending?"Saving":"Log DPR"}</button></div>
    <div className="sm:col-span-2 lg:col-span-4"><Result state={state}/></div>
  </form>;
}

export function StateCodeForm({companyId}: {companyId: string}) {
  const [state, action, pending] = useActionState(setCompanyState, undefined);
  return <form action={action} className="space-y-3 p-5">
    <input type="hidden" name="companyId" value={companyId}/>
    <label className={label} htmlFor="company-state">Set the company GST state code to enable billing</label>
    <input className={input} id="company-state" name="stateCode" pattern="[0-9]{2}" required/>
    <button className="rounded bg-navy-700 px-4 py-2 text-white" disabled={pending}>Save state code</button>
    <Result state={state}/>
  </form>;
}
