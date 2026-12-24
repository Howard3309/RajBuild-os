# Live finance dashboard and bug review

24 December 2026

## What the figures mean

The dashboard reports all-time amounts for projects where the signed-in user can read the budget, BOQ and the entire payment register. A submitter who can see only personal bills cannot supply a complete project total. An accountant can see bill totals without seeing purchase order amounts. An empty BOQ displays as “Not set”.

| Measure | Source and calculation |
| --- | --- |
| Revised budget | Sum of revised BOQ cost heads, including approved revisions |
| Billed before GST | Taxable amount of approved and paid bills |
| Budget used | Billed before GST divided by the revised BOQ, rounded down to a whole percent. Overruns use exact paise. |
| Pending approval | Net on pending bills |
| Awaiting payment | Net on approved, unpaid bills |
| Paid | Net on bills marked paid in the app |
| Open purchase orders | Issued and acknowledged amounts for projects with procurement access |

Bills include GST and deduct retention and TDS when calculating net amounts. Rejected bills contribute nothing. Orders may overlap bills and are displayed separately. A bill marked paid is an app record, without independent bank reconciliation. Labour, work orders, retention releases, forecasts and profitability are outside this report. Figures refresh on page load and after relevant in-app changes.

## Review findings still open

| Priority | Finding and consequence | Evidence and suggested verification |
| --- | --- | --- |
| High | A project created without a positive contract value has no baseline BOQ. Setting a value later does not create one. Bills and revisions both need a cost head. | Migration 0006 runs create_project_boq only after insert. In staging create an unpriced project, edit the value and check Budgets. Add an explicit baseline setup action that preserves existing revisions. |
| High | Contract value appears in the project register and detail view for project viewers, including roles described as having no financial access. | Compare projects/page.tsx and projects/[id]/page.tsx with lib/permissions.ts. Confirm who should see contract values and enforce that policy in data access and UI. |
| High | The bill and budget registers can omit entries beyond the API response cap. Their visible rows can then disagree with the complete dashboard. | payments/page.tsx and budgets/page.tsx issue single unpaged queries. Test more than one API page in staging, then paginate each register and its project, vendor and BOQ selectors. |
| Medium | Rejected invoice numbers remain reserved. Corrected submissions with the same vendor, year and number fail. | The vendor_invoice_year index includes rejected rows. Add an audited correction workflow if resubmission is required. |
| Medium | Several payments can reference the same bank transfer without an allocation total. | Migration 0011 mark_payment_paid records a UTR per bill. Decide how to reconcile batch transfers before adding uniqueness rules. |
| Medium | A project edit can report success when no row was updated. Activity insert errors are ignored. | projects/actions.ts updateProject checks the update error only. Require a returned row and record activity atomically. |
| Medium | The accountant description promises owner approval, but the role includes payment approval. The external auditor description promises read-only access but includes document management. | Compare the role descriptions with the grants in lib/permissions.ts. Confirm the operating policy before changing existing roles. |
| Medium | The live financial table returns one aggregate row per eligible project in a single JSON response. Large portfolios may increase server render time and response size. | Benchmark with representative production-scale project and bill counts before adding server-side project pagination and separate totals. |

## Fixed during this review

- Added dashboard refresh after recording a disbursement or issuing an order.
- Paged the project register used for dashboard counts.
- Restricted bill and budget revision selectors to eligible projects and matching BOQ heads.
- Preserved paise in budget and procurement amounts.
- Made failed contractor, labour and daily report requests show an error instead of an empty register.

## Verification and limits

The local database tests apply the migrations to PGlite with simulated Supabase roles. Tests cover project and company visibility, mixed bill states, multiple BOQ heads, order permissions, overrun flags, very large amounts and server-rendered error states. Production aggregate counts at review time showed two projects, both with matching BOQ totals, zero bills and zero purchase orders. No business records were created for this review.

Before relying on this as a financial control, test in a signed-in staging browser. Compare a pending, approved, paid and rejected bill against the register, issue an order, approve a revision, switch company and repeat as an accountant and a site engineer. Check narrow screens, concurrent approvals, stale tabs and transfer reconciliation. No authenticated production transaction, mobile browser, concurrency or load test was performed.
