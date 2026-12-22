# Development status

_Last updated: 15 Dec 2026. Phase 1 foundation and Module 01 project management implemented; live Supabase remains unverified._

## Verified (commands run, results observed)

| Check | Result |
|---|---|
| `npm run typecheck` | pass |
| `npm run lint` | pass, no warnings |
| `npm test` | 56 tests pass, including database/RLS, maker-checker and operational isolation tests |
| `npm run build` | pass; app routes are dynamic, middleware compiles |
| Production server smoke test (demo mode) | All 5 app pages return 200 for each persona; unauthenticated and forged-cookie requests redirect to sign-in; owner sees 5 projects and cost position; site engineer sees 2 projects, no cost figures, and Team/Roles/Audit show "no access"; administrator sees all projects, no cost figures |

## Completed

- Repository, design system (navy sidebar, restrained status colours, Public Sans), branded sign-in, responsive app shell, role-aware navigation.
- Supabase migrations: companies, profiles, roles/permissions, memberships, projects, project memberships, invitations, audit log; RLS on every table; audit and immutability triggers; `create_company` and `accept_invitation` functions.
- Permission model (company-wide vs project-scoped) mirrored in TypeScript and SQL; a test fails if they drift.
- Pages: dashboard (separated cost measures), project register and creation, team with invitation form, role matrix, audit log, invitation acceptance.
- Module 01: project detail/overview/edit, progress/status, project milestones, team assignments, HTTPS document references and project activity UI and server actions.
- Migration 0003 creates project management tables and RLS; migration 0004 removes anonymous execute access from permission and security helper functions.
- Module 02: vendors, BOQ cost heads, RA payments, GST/TDS/retention, budget revisions and DPR workflows.
- Migrations 0005 and 0006 add construction tables, RLS, baseline BOQ generation and atomic maker-checker RPCs.
- Tenant isolation, escalation and invitation tests; CI workflow; documentation set.

## Not verified (honest limits)

1. **No real Supabase project was available.** Live sign-in, `getSession()` live queries, project creation, invitations and `accept_invitation` through the app have never run against Supabase. The SQL behind them is tested in an in-process Postgres, not the Supabase service.
2. **No browser rendering was checked.** Pages were verified by HTTP and HTML content only. Visual polish, mobile layout and accessibility (keyboard, contrast, screen reader) need a manual pass.
3. Server actions were type-checked and reviewed but not exercised end to end.
4. The "Definition of done" items for sign-in, company workspace access, invitations and project restriction are implemented and tested at the database and permission-logic level; they are **demonstrated in the app only in demo mode**.

## Blockers (need you)

- Supabase project credentials (staging first), then run the live checklist below.
- Email provider choice for invitation emails.
- Decision on Next.js 16 upgrade (see below).

## Known issues

- `npm audit` reports 2 advisories (PostCSS bundled in Next 15; high severity, build-time CSS processing). Fix requires Next 16, a major upgrade, so it is left for your approval.
- No protection against removing the last owner of a company.
- Pending invitations are not listed in the Team page; the link is shown once at creation.
- First-company onboarding is a SQL call (`create_company`), not a UI.
- Company switcher is not built (users with several companies use the first, or the `rb_company` cookie set on invitation acceptance).
- Demo cookie is unsigned. This is acceptable only because demo mode is disabled in production and writes nothing.

## Next exact steps

1. Create Supabase staging project; apply both migrations; set `.env.local`.
2. Live checklist: sign up two users in two companies via `create_company`; confirm cross-company access is denied through the app; invite a site engineer to one project and accept the link; confirm they see only that project.
3. Browser pass on every page at desktop, tablet and phone widths; fix issues found.
4. Add: last-owner guard, pending invitations list, first-company onboarding screen, company switcher.
5. Add Sentry, structured logging, security headers (CSP), and rate limiting on sign-in.
6. Decide on Next 16 upgrade and apply.
7. Begin Phase 2: milestones, tasks, project teams, project overview page (migration plus tests first).
