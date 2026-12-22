# Security

## Model

1. Authentication: Supabase Auth. Middleware verifies the user with `auth.getUser()` (server-verified, not just a cookie).
2. Authorisation: checked in server actions and **again in Postgres RLS**. The UI only hides what a user cannot use.
3. Tenant isolation: `company_id` on every tenant row; RLS policies call `has_permission()`.
4. Secrets: only the public anon key is used. No service-role key exists in the codebase. `.env*` files are git-ignored.
5. Audit: triggers record actor and before/after data for identity and project tables; the log is append-only.
6. Demo mode is disabled in production unless explicitly enabled.

## Verified by automated tests

Cross-company read, insert, update and company-move attempts are denied; users with no membership see nothing; anonymous role has no table access; self-elevation and owner-role grants by administrators are denied; invitation email binding; audit immutability.

## Known gaps (tracked in DEVELOPMENT_STATUS.md)

- Not yet tested against a real Supabase project or with real sign-in.
- No protection against removing the last owner.
- No login rate limiting beyond Supabase's defaults; no MFA enforcement.
- No Sentry, structured logging, or CSP headers yet.
- Dependency advisory: PostCSS bundled inside Next.js 15 (build-time CSS processing; fix requires Next 16).
- Invitation emails are not sent; links are shown to the inviting admin.
