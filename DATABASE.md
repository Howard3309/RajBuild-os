# Database

Migrations: `supabase/migrations/`. `0001_foundation.sql` (schema, functions, triggers, RLS), `0002_seed_roles.sql` (generated; do not edit).

## Tables implemented

`companies`, `profiles`, `permissions`, `roles`, `role_permissions`, `memberships`, `projects`, `project_members`, `invitations`, `audit_logs`.

All other tables from the product brief (BOQ, budgets, procurement, inventory, workforce, documents, approvals, notifications) are intentionally **not created yet**; each arrives with its phase.

## Tenancy rules

- Every company-owned row has `company_id`; project-owned rows will also have `project_id` with a composite foreign key `(project_id, company_id)` so a row can never point at another company's project (already used by `project_members`).
- `company_id` and `user_id` are immutable after insert (trigger).

## Authorisation functions

- `has_permission(company, project, permission)`: true if the caller holds a company-wide role with the permission, or, for project-scope permissions only, a role on that project.
- `is_company_member`, `role_is_owner`, `role_usable_in`, `shares_company_with`: security-definer helpers that avoid recursive RLS.

## Rules enforced in RLS

- Employees cannot change their own membership or project roles.
- Only holders of `company.manage` can assign or invite the **owner** role.
- System roles cannot be modified; custom roles need `roles.manage`.
- `audit_logs`: no client writes; rows are written by triggers and cannot be updated or deleted by anyone (trigger).
- Invitation tokens are stored only as SHA-256 hashes and are excluded from audit data. `accept_invitation()` requires the signed-in email to match.
- New companies are created only through `create_company()`, which makes the caller the owner.

## Money

Stored as integer paise (`bigint`). Currency is fixed to INR. Timezone default `Asia/Kolkata`.

## Testing

`tests/db/rls.test.ts` runs the real migrations in an in-process Postgres (PGlite) with Supabase's `auth` schema stubbed, and checks tenant isolation, project scoping, escalation attempts, invitations and audit immutability. It does not replace a staging test against a real Supabase project.
