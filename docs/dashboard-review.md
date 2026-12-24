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

## High-priority findings resolved

- Entering a positive contract amount on an unpriced project now creates an initial BOQ when it has no cost heads. The existing allocation is 55% civil, 25% MEP and the remainder finishing. Editing a contract preserves all existing heads and amendments.
- Reading a contract requires project access and budget.view for that project. BOQ-only readers can see labels. The audit screen uses event metadata so old snapshots do not disclose prices. Use project_register and boq_register for permission-aware reads.
- Payment requests, BOQ heads and revisions have 25-row pages. Cost heads and revisions have independent page links. Selectors read all options in ordered batches and retain the active company scope.

## Site monitoring

In Dashboard, select a project on the Gantt chart to open its milestones. Managers can add a planned interval, a due date only or an unscheduled milestone. The filled bar indicates reported completion within the planned interval. A due date alone is a diamond. Overdue uses the calendar date in India.

In Site progress, select a project and log a daily report. The optional percentage records the site estimate. Official progress remains a separate project edit. Across the latest 14 reporting days the chart takes the last recorded completion estimate and crew reading per day, and sums concrete, steel and incidents. Enter only the additional material consumption and incidents for each report. Projects without reports display an empty state.

## Tasks and schedule approvals

On a live project detail page, users with task-management access can create top-level tasks and one level of subtasks, assign an active company member, set dates, and record status and progress. A parent task's progress is the duration-weighted average of its direct subtasks, using inclusive calendar-day durations; its status rolls up from those subtasks.

Task dependencies require the dependent task to start on a later calendar date than its predecessor's finish. The database rejects dependency loops. Project managers can preview a revised finish date before submitting a proposal. The preview shifts dependent tasks only when their existing date gap is insufficient, preserves their calendar-day durations, and propagates through downstream dependencies. A company owner must approve or reject the proposal. Approval rechecks the snapshots and dependencies, updates all dates in one transaction, and writes audit records. This version does not model working-day calendars, crew constraints or deadline-preserving compression.

## Review findings still open

| Priority | Finding and consequence | Evidence and suggested verification |
| --- | --- | --- |
| Medium | Rejected invoice numbers remain reserved. Corrected submissions with the same vendor, year and number fail. | The vendor_invoice_year index includes rejected rows. Add an audited correction workflow if resubmission is required. |
| Medium | Several payments can reference the same bank transfer without an allocation total. | Migration 0011 mark_payment_paid records a UTR per bill. Decide how to reconcile batch transfers before adding uniqueness rules. |
| Medium | Project updates and activity inserts are separate. The app now checks the updated row and reports logging errors. | Consider recording project edits and activity in one transaction. |
| Medium | The accountant description promises owner approval, but the role includes payment approval. The external auditor description promises read-only access but includes document management. | Compare the role descriptions with the grants in lib/permissions.ts. Confirm the operating policy before changing existing roles. |
| Medium | The live financial table returns one aggregate row per eligible project in a single JSON response. Large portfolios may increase server render time and response size. | Benchmark with representative production-scale project and bill counts before adding server-side project pagination and separate totals. |

## Fixed during this review

- Added dashboard refresh after recording a disbursement or issuing an order.
- Paged the project register used for dashboard counts.
- Restricted bill and budget revision selectors to eligible projects and matching BOQ heads.
- Preserved paise in budget and procurement amounts.
- Made failed contractor, labour and daily report requests show an error instead of an empty register.

## Verification and limits

The local database tests apply the migrations to PGlite with simulated Supabase roles. Tests cover project and company visibility, task hierarchy and weighted progress, dependency loops and ordering, project-manager proposal submission, owner-only decisions, atomic schedule changes, mixed bill states, multiple BOQ heads, order permissions, overrun flags, very large amounts and server-rendered error states. Production aggregate counts at review time showed two projects, both with matching BOQ totals, zero bills and zero purchase orders. No business records were created for this review.

Before relying on this as a financial or schedule control, test in a signed-in staging browser. Compare a pending, approved, paid and rejected bill against the register, issue an order, approve a revision, create a task chain, preview a delay, and approve/reject it as the correct roles. Switch company and repeat as an accountant and a site engineer. Check narrow screens, concurrent approvals, stale tabs and transfer reconciliation. No authenticated production transaction, mobile browser, concurrency or load test was performed.
