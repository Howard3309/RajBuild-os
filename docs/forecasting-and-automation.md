# Forecasting and site automation

Open **Projects → a project → Forecast & alerts**. The page uses the active company and the same project grants and database policies as the source registers. Schedule and official progress are available to project viewers. Further sections depend on finance, inventory, inspection, management and analyst permissions.

## Establish the plan

1. Define working days, activities, dependencies and a target date. Lock the schedule in Schedule health.
2. Link measured activities to BOQ heads under Site execution. Confirm revised budgets and the contract value.
3. Select a baseline in Forecast & alerts. A budget manager can freeze the cost plan once per schedule version. An unlocked preview uses today's revised budgets and mappings, including for earlier dates. For an approved revision create a new baseline and lock its budget.

The physical curve weights leaf tasks by baseline working days. Each cost head is distributed by those durations among its linked baseline leaves. An unlinked amount is distributed across all leaves. This gives time-phased planned value (PV). Earned value (EV) uses the same weights and task observations. New activities are excluded and deleted ones preserve their last observation.

Actual cost (AC) counts approved or paid taxable invoices by invoice date, falling back to submission date. Gross approved or paid direct wages enter by period end when labour access permits. The screen labels invoice-only scenarios. The ledger uses current approval states, so later approvals can revise earlier points. Avoid entering the same labour in both an invoice and the direct wage ledger. Unbilled orders, future taxes and client receipts are outside AC.

CPI = EV / AC. SPI = EV / PV. EAC = budget / CPI at current efficiency. Remaining cost = EAC less AC. Profit = contract value less EAC. Unknown performance or missing denominators show a dash. For comparable margins, use a contract value on the same tax basis as the BOQ. These are estimates, and posting delays can temporarily inflate CPI and profit.

Cash flow starts at zero and models even production through forecast finish. Adjust future collections, work cost and client lag to test scenarios. Week one includes approved outstanding net payables. The incoming default uses the unearned contract share and assumes previously earned revenue has been collected. Add unpaid client balances manually. Scenario values stay in the browser until refresh.

## Reconcile orders

The matching panel requires procurement, inventory and financial access together. Select an order, identify the actual material, and link each whole stock receipt to the matching request line. Units must agree. Link invoices from the same project and vendor. Each receipt and bill belongs to at most one order. Unlink an incorrect association to reassign it. Links and removals are audited.

The panel compares requested quantity per line to delivered quantity and the PO total to taxable invoices. Confirm a consistent pre-tax basis and manually inspect invoice item descriptions. Invoice lines and split receipts across orders are unsupported. A match is a review result. Approval and payment steps are unchanged.

## Management

The live risk register highlights blocked, overdue or slipping work, insufficient progress, stock deficits by need date, and differences of at least ten percentage points between the latest DPR and current official progress. The dates and scope can differ. Contractor scores combine 60% on-time completion with 40% inspection acceptance. Pending decisions and missing evidence do not earn a score.

Supabase pg_cron runs the owner-only database job at 00:30 UTC (06:00 IST). It produces the previous day's brief for active projects, with a Monday summary for the previous Monday to Sunday. Completion and coverage counts use that period. Schedule status is evaluated at generation time. In-app Notifications go to active project managers and owners. A risk on consecutive days, a task at least two days late or missed handover raises an owner escalation. No external messages are sent. Repeating the job for a date skips existing records. On local Postgres without pg_cron, a database administrator can invoke `select public.generate_project_briefs();` after each closed day.

**Ask about this project** uses an on-device TF-IDF nearest-neighbour classifier. It retrieves a supported topic from authorised figures and does not generate SQL, change records, or send prompts to a provider. Check the source sections for detail. Questions on unsupported topics can produce an unrelated match.

## Offline daily reports

Open **Site progress → Mobile & offline DPR** online and enable a private device. Bookmark the mobile page. Only the static form and script are cached. Project codes and queued reports remain in IndexedDB, readable on that device after logout. Avoid shared devices. Keep the page open or reopen it on reconnect to sync. If authentication has expired, sign back into the original workspace. The sync endpoint rechecks identity, company and project permission. Retries reuse the same submission ID. Separate submissions can describe separate shifts on the same date.

Check that the queue is empty before clearing offline access. Clearing browser data first can destroy pending reports. Photos and inspections require a connection.
