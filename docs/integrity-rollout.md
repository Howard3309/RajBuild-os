# Attendance and finance rollout

Apply the two 20261226 migrations in order on a staging copy first. Schedule the app and SQL release together. During the change, pause attendance and disbursement writes because the old client lacks worker IDs and the transfer amount. The payment RPC now takes a third argument in paise.

## Before migration

Run these read-only checks with access to all companies. The first two queries identify duplicates that would prevent the new unique indexes from building. Review affected source records before proceeding. Retain supporting payroll and bank evidence.

```sql
select attendance_id, array_agg(id) as wage_ids
from public.wage_entries group by attendance_id having count(*) > 1;

select company_id, upper(trim(utr_reference)) as reference, array_agg(id) as bills
from public.payment_requests
where status='PAID' and utr_reference is not null
group by company_id, upper(trim(utr_reference)) having count(*) > 1;

select project_id, worker_name, attendance_date, present, overtime_hours
from public.labour_attendance
where overtime_hours > 0 or trim(worker_name) = '';
```

Blank historical names require correction. Legacy workers are grouped by exact name within a project and receive a LEGACY- code. Compare them with site rosters. Historical namesakes cannot be distinguished automatically, and overwritten attendance requires original site records.

## After migration

- Register each new worker once per project. Record the daily rate and the total additional overtime amount. No multiplier is assumed. Present workers earn the daily rate plus entered overtime. Absence earns zero. A linked wage locks attendance changes.
- Review rows in public.labour_costs marked REVIEW, MISMATCH or UNPOSTED. Historical overtime amounts are unknown until verified. A daily wage must match the attendance date and gross earned amount. Net equals gross less deductions. The register compares existing payroll entries and does not issue wages.
- Check paid bills with missing transferred_paise against bank evidence. The application labels these for review. New payments require a single unique company bank reference and an entered amount equal to invoice net. Split and batch transfers are outside this workflow. The app does not fetch bank statements.
- Compare revised BOQ against issued and acknowledged purchase orders plus issued, acknowledged and in-progress work orders. Draft orders are excluded. Billed amounts remain a separate check because there is no allocation from invoices to orders.
- The valid_overtime and reconciled_payment constraints enforce new writes immediately. Once legacy exceptions are resolved, validate them with ALTER TABLE ... VALIDATE CONSTRAINT on labour_attendance and payment_requests respectively.

## Verification

Run `npm run check`. For real concurrent transactions use a fresh disposable local PostgreSQL cluster with a private Unix socket, an empty postgres database, no network listener and the pg Node package available. From the repository root run `node scripts/test-concurrency.mjs /absolute/socket/directory PORT`. This separate test creates roles, schemas, migrations and synthetic data. Use a new cluster for every run and stop it afterwards. It checks blocking and final outcomes for approvals, transfers, stock issues and purchase orders.
