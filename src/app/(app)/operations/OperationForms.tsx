"use client";

import { useActionState } from "react";
import { createPurchaseRequest, createPurchaseOrder, decidePurchaseRequest, addInventoryItem, recordStockMovement, registerWorker, recordAttendance, addDocumentReference, uploadProjectDocument, markNotificationRead, createContractor, createWorkOrder, type OperationState } from "./actions";

const input="w-full rounded-md border border-line bg-white px-3 py-2 text-sm";
const label="mb-1 block text-sm font-medium text-ink";
function Result({state}:{state:OperationState}){return <div aria-live="polite">{state?.error?<p role="alert" className="rounded-md bg-crit-bg px-3 py-2 text-sm text-crit">{state.error}</p>:state?.ok?<p className="rounded-md bg-ok-bg px-3 py-2 text-sm text-ok">{state.message}</p>:null}</div>}

export function PurchaseRequestForm({projects}:{projects:{id:string;code:string;name:string}[]}){const [state,action,pending]=useActionState<OperationState,FormData>(createPurchaseRequest,undefined);return <form action={action} className="grid gap-4 p-5 sm:grid-cols-2"><div><label className={label} htmlFor="pr-project">Project</label><select id="pr-project" name="projectId" className={input}>{projects.map(p=><option key={p.id} value={p.id}>{p.code} - {p.name}</option>)}</select></div><div><label className={label} htmlFor="pr-title">Request title</label><input id="pr-title" name="title" required className={input}/></div><div className="sm:col-span-2"><label className={label} htmlFor="pr-description">Description</label><textarea id="pr-description" name="description" rows={3} className={input}/></div><div><label className={label} htmlFor="required">Required by</label><input id="required" name="requiredBy" type="date" className={input}/></div><div className="flex items-end"><button disabled={pending} className="rounded-md bg-navy-900 px-4 py-2 text-sm font-semibold text-white">{pending?"Creating":"Create request"}</button></div><div className="sm:col-span-2"><Result state={state}/></div></form>}

export function PurchaseRequestDecisionForm({ id }: { id: string }) {
  const [state, action, pending] = useActionState<OperationState, FormData>(decidePurchaseRequest, undefined);
  return (
    <form action={action} className="mt-3 space-y-2">
      <input type="hidden" name="requestId" value={id} />
      <div className="flex gap-2">
        <button disabled={pending} name="decision" value="APPROVED" className="rounded-md bg-navy-900 px-3 py-1.5 text-sm font-semibold text-white">Approve</button>
        <button disabled={pending} name="decision" value="REJECTED" className="rounded-md border border-line px-3 py-1.5 text-sm font-semibold text-crit">Reject</button>
      </div>
      <Result state={state} />
    </form>
  );
}

export function PurchaseOrderForm({ requests, vendors }: {
  requests: { id: string; label: string }[];
  vendors: { id: string; name: string }[];
}) {
  const [state, action, pending] = useActionState<OperationState, FormData>(createPurchaseOrder, undefined);
  return (
    <form action={action} className="grid gap-4 p-5 sm:grid-cols-2">
      <div>
        <label className={label} htmlFor="po-request">Approved purchase request</label>
        <select id="po-request" name="requestId" className={input} required defaultValue="">
          <option value="" disabled>Select a request</option>
          {requests.map((request) => <option key={request.id} value={request.id}>{request.label}</option>)}
        </select>
      </div>
      <div>
        <label className={label} htmlFor="po-vendor">Vendor</label>
        <select id="po-vendor" name="vendorId" className={input} required defaultValue="">
          <option value="" disabled>Select a vendor</option>
          {vendors.map((vendor) => <option key={vendor.id} value={vendor.id}>{vendor.name}</option>)}
        </select>
      </div>
      <div><label className={label} htmlFor="po-number">PO number</label><input id="po-number" name="poNumber" required minLength={3} maxLength={40} className={input} /></div>
      <div><label className={label} htmlFor="po-value">Amount (₹)</label><input id="po-value" name="amountRupees" type="number" min="0" step="0.01" required className={input} /></div>
      <div className="sm:col-span-2"><button disabled={pending} className="rounded-md bg-navy-900 px-4 py-2 text-sm font-semibold text-white">{pending ? "Issuing…" : "Issue purchase order"}</button></div>
      <div className="sm:col-span-2"><Result state={state} /></div>
    </form>
  );
}

export function InventoryForm({projects}:{projects:{id:string;code:string;name:string}[]}){const [state,action,pending]=useActionState<OperationState,FormData>(addInventoryItem,undefined);return <form action={action} className="grid gap-4 p-5 sm:grid-cols-2"><div><label className={label} htmlFor="inv-project">Project</label><select id="inv-project" name="projectId" className={input}>{projects.map(p=><option key={p.id} value={p.id}>{p.code} - {p.name}</option>)}</select></div><div><label className={label} htmlFor="sku">SKU</label><input id="sku" name="sku" required className={input}/></div><div><label className={label} htmlFor="item-name">Item name</label><input id="item-name" name="name" required className={input}/></div><div><label className={label} htmlFor="unit">Unit</label><input id="unit" name="unit" required placeholder="bags / nos / MT" className={input}/></div><div><label className={label} htmlFor="reorder">Reorder level</label><input id="reorder" name="reorderLevel" type="number" min="0" step="0.001" defaultValue="0" className={input}/></div><div className="flex items-end"><button disabled={pending} className="rounded-md bg-navy-900 px-4 py-2 text-sm font-semibold text-white">{pending?"Saving":"Add item"}</button></div><div className="sm:col-span-2"><Result state={state}/></div></form>}

export function StockMovementForm({items}:{items:{id:string;label:string}[]}){const [state,action,pending]=useActionState<OperationState,FormData>(recordStockMovement,undefined);return <form action={action} className="grid gap-4 p-5 sm:grid-cols-2"><div><label className={label} htmlFor="stock-item">Item</label><select id="stock-item" name="itemId" className={input} required defaultValue=""><option value="" disabled>Select a stock item</option>{items.map(i=><option key={i.id} value={i.id}>{i.label}</option>)}</select></div><div><label className={label} htmlFor="movement">Movement</label><select id="movement" name="movementType" className={input}><option value="RECEIPT">Receipt</option><option value="ISSUE">Issue</option><option value="ADJUSTMENT">Adjustment</option></select></div><div><label className={label} htmlFor="quantity">Quantity</label><input id="quantity" name="quantity" type="number" step="0.001" required className={input}/></div><div><label className={label} htmlFor="reference">Reference</label><input id="reference" name="reference" className={input}/></div><div><label className={label} htmlFor="stock-notes">Notes</label><input id="stock-notes" name="notes" className={input}/></div><div className="sm:col-span-2"><button disabled={pending} className="rounded-md bg-navy-900 px-4 py-2 text-sm font-semibold text-white">{pending?"Recording":"Record movement"}</button></div><div className="sm:col-span-2"><Result state={state}/></div></form>}

export function WorkerForm({projects}:{projects:{id:string;code:string;name:string}[]}){const [state,action,pending]=useActionState<OperationState,FormData>(registerWorker,undefined);return <form action={action} className="grid gap-4 p-5 sm:grid-cols-2 lg:grid-cols-3"><div><label className={label} htmlFor="att-project">Project</label><select id="att-project" name="projectId" className={input}>{projects.map(p=><option key={p.id} value={p.id}>{p.code} - {p.name}</option>)}</select></div><label>Worker code<input className={input} name="code" required maxLength={40}/></label>
<label>Full name<input className={input} name="name" required maxLength={160}/></label>
<button className="rounded-md bg-navy-900 px-4 py-2 text-white" disabled={pending}>Register worker</button>
<Result state={state}/></form>}

export function AttendanceForm({workers}:{workers:{id:string;label:string}[]}){const [state,action,pending]=useActionState<OperationState,FormData>(recordAttendance,undefined);return <form action={action} className="grid gap-4 p-5 sm:grid-cols-2 lg:grid-cols-3"><label>Project · Worker code · Name<select className={input} name="workerId" required defaultValue="">
<option value="" disabled>Choose worker</option>{workers.map(w=><option key={w.id} value={w.id}>{w.label}</option>)}</select></label><div><label className={label} htmlFor="att-date">Date</label><input id="att-date" name="attendanceDate" type="date" required className={input}/></div><div><label className={label} htmlFor="worker-type">Worker type</label><select id="worker-type" name="workerType" className={input}><option>SKILLED</option><option>UNSKILLED</option><option>SUPERVISOR</option><option>CONTRACTOR</option></select></div><div><label className={label} htmlFor="present">Attendance</label><select id="present" name="present" className={input}><option value="true">Present</option><option value="false">Absent</option></select></div><div><label className={label} htmlFor="overtime">Overtime hours</label><input id="overtime" name="overtimeHours" type="number" min="0" max="24" step="0.01" required defaultValue="0" className={input}/></div><label>Total overtime pay (₹)<input type="number" name="overtimeRupees" min="0" step="0.01" required defaultValue="0" className={input}/></label><div><label className={label} htmlFor="wage">Daily wage (₹)</label><input id="wage" name="wageRateRupees" type="number" min="0" step="0.01" required className={input}/></div><div className="flex items-end"><button disabled={pending} className="rounded-md bg-navy-900 px-4 py-2 text-sm font-semibold text-white">{pending?"Saving":"Record attendance"}</button></div><div className="lg:col-span-3"><Result state={state}/></div></form>}

export function DocumentReferenceForm({projects}:{projects:{id:string;code:string;name:string}[]}){const [state,action,pending]=useActionState<OperationState,FormData>(addDocumentReference,undefined);return <form action={action} className="grid gap-4 p-5 sm:grid-cols-2"><div><label className={label} htmlFor="doc-project">Project</label><select id="doc-project" name="projectId" className={input}>{projects.map(p=><option key={p.id} value={p.id}>{p.code} - {p.name}</option>)}</select></div><div><label className={label} htmlFor="doc-type">Document type</label><input id="doc-type" name="documentType" required placeholder="Drawing / Contract / Permit" className={input}/></div><div><label className={label} htmlFor="doc-title">Title</label><input id="doc-title" name="title" required className={input}/></div><div><label className={label} htmlFor="doc-url">HTTPS URL</label><input id="doc-url" name="externalUrl" type="url" required placeholder="https://..." className={input}/></div><div className="sm:col-span-2"><button disabled={pending} className="rounded-md bg-navy-900 px-4 py-2 text-sm font-semibold text-white">{pending?"Saving":"Add document"}</button></div><div className="sm:col-span-2"><Result state={state}/></div></form>}

export function DocumentUploadForm({projects}:{projects:{id:string;code:string;name:string}[]}) {
  const [state,action,pending]=useActionState<OperationState,FormData>(uploadProjectDocument,undefined);
  return (
    <form action={action} className="grid gap-4 p-5 sm:grid-cols-2">
      <div><label className={label} htmlFor="upload-project">Project</label><select id="upload-project" name="projectId" className={input}>{projects.map(p=><option key={p.id} value={p.id}>{p.code} - {p.name}</option>)}</select></div>
      <div><label className={label} htmlFor="upload-type">Document type</label><input id="upload-type" name="documentType" required placeholder="Drawing / Contract / Permit" className={input}/></div>
      <div><label className={label} htmlFor="upload-title">Title</label><input id="upload-title" name="title" required className={input}/></div>
      <div><label className={label} htmlFor="upload-file">File (max 50 MB)</label><input id="upload-file" name="file" type="file" required accept=".pdf,.doc,.docx,.xls,.xlsx,.jpg,.jpeg,.png,.webp,.txt" className={input}/></div>
      <div className="sm:col-span-2"><button disabled={pending} className="rounded-md bg-navy-900 px-4 py-2 text-sm font-semibold text-white">{pending?"Uploading":"Upload document"}</button></div>
      <div className="sm:col-span-2"><Result state={state}/></div>
    </form>
  );
}

export function ContractorForm() {
  const [state,action,pending]=useActionState<OperationState,FormData>(createContractor,undefined);
  return (
    <form action={action} className="grid gap-4 p-5 sm:grid-cols-2">
      <div><label className={label} htmlFor="contractor-name">Contractor name</label><input id="contractor-name" name="name" required className={input}/></div>
      <div><label className={label} htmlFor="contractor-trade">Trade category</label><input id="contractor-trade" name="tradeCategory" required className={input}/></div>
      <div><label className={label} htmlFor="contractor-gstin">GSTIN</label><input id="contractor-gstin" name="gstin" className={`${input} uppercase`}/></div>
      <div><label className={label} htmlFor="contractor-pan">PAN</label><input id="contractor-pan" name="pan" className={`${input} uppercase`}/></div>
      <div><label className={label} htmlFor="contractor-contact">Contact name</label><input id="contractor-contact" name="contactName" className={input}/></div>
      <div><label className={label} htmlFor="contractor-phone">Contact phone</label><input id="contractor-phone" name="contactPhone" className={input}/></div>
      <div className="sm:col-span-2"><button disabled={pending} className="rounded-md bg-navy-900 px-4 py-2 text-sm font-semibold text-white">{pending?"Saving":"Add contractor"}</button></div>
      <div className="sm:col-span-2"><Result state={state}/></div>
    </form>
  );
}

export function WorkOrderForm({projects,contractors}:{projects:{id:string;code:string;name:string}[];contractors:{id:string;name:string}[]}) {
  const [state,action,pending]=useActionState<OperationState,FormData>(createWorkOrder,undefined);
  return (
    <form action={action} className="grid gap-4 p-5 sm:grid-cols-2">
      <div><label className={label} htmlFor="wo-project">Project</label><select id="wo-project" name="projectId" className={input}>{projects.map(p=><option key={p.id} value={p.id}>{p.code} - {p.name}</option>)}</select></div>
      <div><label className={label} htmlFor="wo-contractor">Contractor</label><select id="wo-contractor" name="contractorId" className={input}>{contractors.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select></div>
      <div><label className={label} htmlFor="wo-number">Work order number</label><input id="wo-number" name="workOrderNumber" required className={input}/></div>
      <div><label className={label} htmlFor="wo-title">Title</label><input id="wo-title" name="title" required className={input}/></div>
      <div className="sm:col-span-2"><label className={label} htmlFor="wo-description">Description</label><textarea id="wo-description" name="description" rows={3} className={input}/></div>
      <div className="sm:col-span-2"><label className={label} htmlFor="wo-scope">Scope of work</label><textarea id="wo-scope" name="scopeOfWork" rows={3} className={input}/></div>
      <div><label className={label} htmlFor="wo-value">Contract value (₹)</label><input id="wo-value" name="contractValueRupees" type="number" min="0" step="0.01" required className={input}/></div>
      <div><label className={label} htmlFor="wo-start">Start date</label><input id="wo-start" name="startDate" type="date" className={input}/></div>
      <div><label className={label} htmlFor="wo-end">Target end date</label><input id="wo-end" name="targetEndDate" type="date" className={input}/></div>
      <div className="flex items-end"><button disabled={pending} className="rounded-md bg-navy-900 px-4 py-2 text-sm font-semibold text-white">{pending?"Creating":"Create work order"}</button></div>
      <div className="sm:col-span-2"><Result state={state}/></div>
    </form>
  );
}

export function NotificationReadForm({id}:{id:string}) {
  const [state,action,pending]=useActionState<OperationState,FormData>(markNotificationRead,undefined);
  return (
    <form action={action}>
      <input type="hidden" name="id" value={id}/>
      <button disabled={pending} className="text-xs font-semibold text-navy-700 underline">{pending?"Saving":"Mark read"}</button>
      <Result state={state}/>
    </form>
  );
}
