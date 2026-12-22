# RajBuild OS Foundation Audit

Audit date: 2026-12-15

## 1. Completed functionality

- The application is a Next.js 15 App Router, React 19, TypeScript and Tailwind CSS 4 application.
- Supabase SSR/Auth/Postgres integration code exists, but no real Supabase environment is configured in this repository.
- Production build, lint, TypeScript and all 42 Vitest tests pass.
- PGlite database tests apply both SQL migrations and verify seed parity, tenant isolation, project-scoped access, escalation attempts, invitation acceptance and audit immutability.
- The foundation schema includes companies, profiles, permissions, roles, role permissions, memberships, projects, project members, invitations and audit logs.
- Server-side session loading checks the Supabase user with `getUser()` in live mode and applies role grants from company and project memberships.
- RLS is enabled on all foundation tables, and policies cover cross-company reads/writes, project-scoped views, owner-role restrictions and append-only audit logs.
- The dashboard and application shell have desktop and phone browser smoke coverage in demo mode. The app rendered the dashboard and all five application routes at 1440px and 390px widths.
- Demo personas for owner, system administrator and site engineer work.
- Straightforward configuration fixes added: workspace root tracing, basic security headers, `.gitignore`, and `.env.example`.
- Development and production Next.js output directories are separated to prevent stale `.next` chunks while dev/build run concurrently.
- Anonymous execute access to permission helper functions is now revoked and tested through migration `0004_revoke_anonymous_execute.sql`.
- Production smoke testing confirmed that a forged `rb_demo` cookie cannot bypass authentication.
- Module 01 project-management schema and UI implementation exists: project detail/overview/edit, progress/status, milestones, team assignments, document references and project activity.
- PGlite tests now apply migrations `0001` through `0004` and cover module project isolation and duplicate prevention.
- Migrated construction modules `0005` and `0006` add vendors, BOQ, RA payments, budget revisions, DPR and atomic maker-checker RPCs.
- GST, TDS and retention calculations use integer paise and are covered by unit tests.
- Browser smoke testing verified Payments, BOQ & budgets, Site progress and Vendors routes render in demo mode.
- Added operational modules for procurement, inventory, labour, documents and notifications.
- Added first-company onboarding, pending invitation visibility and last-owner protection migrations.
- Added contractor work orders and tenant-bound Supabase Storage project document uploads.
- Added sign-in attempt throttling and security response headers.

## 2. Incomplete or not verified functionality

- Live Supabase authentication has not been exercised because Supabase credentials are absent.
- Database migrations have not been applied to a real hosted Supabase project.
- Real sign-up, sign-in, sign-out, session refresh, company creation and invitation acceptance have not been exercised end to end.
- Individual employee accounts and role permissions are implemented in code and migration tests, but not verified against real Supabase Auth.
- Company switching, first-company onboarding UI and last-owner protection are incomplete.
- Pending invitations are not listed in the Team page.
- Invitation email delivery is not implemented; an administrator receives/copies the link.
- Live dashboard data is limited to project records; budget/finance dashboard fields are not implemented yet.
- RLS tests use PGlite with a Supabase auth stub. They replace neither staging nor production verification.
- Visual/accessibility testing was limited to automated browser rendering and snapshots. Keyboard-only navigation, contrast, screen readers and visual regressions need a manual pass.
- Custom role editing is not implemented in the UI, although the database supports custom roles.
- No automated browser/E2E test suite is configured.
- Live Supabase project creation, project CRUD, team assignment, milestones, document references, vendors, BOQ, payments, budget revisions and DPRs are not verified against a hosted database.
- Project document references are implemented as external HTTPS URLs; file upload/storage has not been implemented.

## 3. Failed tests

- No test or build failures were observed.
- Initial shell discovery failed because `npm` was not on the default PATH, but the Node 22 NVM toolchain was found and the full suite passed using `~/.nvm/versions/node/v22.24.0/bin`.
- `npm audit --omit=dev` reported two dependency vulnerabilities.
- The previous PGlite/Vite configuration warning was resolved by converting the Vitest config to ESM/TypeScript module format.
- Next.js cache serialization messages are informational build output, not failures.

## 4. Security concerns

### Confirmed

- The Next.js/PostCSS dependency chain reports high-severity PostCSS advisory coverage through the Next.js dependency.
- There is no explicit Content Security Policy.
- There is no login rate limiter or MFA enforcement in application code; Supabase defaults may apply.
- Demo cookies are not signed. Demo mode is disabled in production unless `RAJBUILD_ALLOW_DEMO=true`, and demo actions do not write data.
- No external error monitoring or structured audit/operational logging is configured.
- The root owner role still has no last-owner removal protection.
- Anonymous execution of `has_permission()` and `is_company_member()` is now explicitly revoked by migration `0004`.

### Not yet verified

- Real Supabase JWT claim handling and Auth email verification behavior.
- Whether hosted Supabase's dashboard/API settings enforce the intended site URLs and allowed redirect origins.
- Supabase SMTP provider configuration and invitation email delivery.
- Production CSP suitability, security headers and hosted environment behavior.

## 5. Required environment variables

| Variable | Required | Purpose |
|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | Live mode | Supabase project URL |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Live mode | Public Supabase anon key |
| `RAJBUILD_ALLOW_DEMO` | Optional | Set to `true` to explicitly allow demo mode in production |

No service-role key is required or should be added to this application.

## 6. External services requiring configuration

- Supabase project for Authentication and PostgreSQL.
- Supabase Auth site URL and allowed redirect URLs.
- Supabase SMTP/email provider if invitation emails are added or email verification is enabled.
- Production hosting provider configuration and environment variables (Vercel or equivalent).
- Optional production monitoring, such as Sentry or another structured logging provider.

## 7. Exact next steps

1. Create separate staging and production Supabase projects.
2. Copy `.env.example` to `.env.local` for local live-mode testing and set both Supabase public values.
3. Apply `supabase/migrations/0001_foundation.sql` and `supabase/migrations/0002_seed_roles.sql` to staging.
4. Configure Supabase Auth site/redirect URLs and the email provider.
5. Create at least two companies and test two users across those companies against the live app.
6. Test sign-up, sign-in, sign-out, session expiry, project creation, employee invitation and invitation acceptance against real Supabase.
7. Verify tenant isolation through the HTTP application, not only PGlite/RLS tests.
8. Test project-member restriction: one employee assigned to only project A must not see project B.
9. Test owner, administrator, project manager, accountant and site engineer permissions in live mode.
10. Add last-owner protection, pending-invitation listing and first-company onboarding UI.
11. Decide on a Next.js 16 upgrade, upgrade deliberately, rerun the full suite and re-run the dependency audit.
12. Add E2E tests for sign-in, navigation, project visibility and role restrictions.
13. Perform manual desktop/mobile and accessibility testing, including keyboard and screen-reader checks.
14. Add monitoring and a production Content Security Policy after defining required browser origins.

## Verification results

- `npm run typecheck`: pass
- `npm run lint`: pass
- `npm test`: pass, 53 tests
- `npm run build`: pass
- Development server: pass in demo mode
- Browser smoke: sign-in, dashboard and all application routes loaded at desktop and mobile widths
- Live Supabase: not verified
- Hosted migration application: not verified
