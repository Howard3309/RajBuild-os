# Architecture

**Stack:** Next.js 15 (App Router, React 19, TypeScript), Tailwind CSS 4, Supabase (Postgres, Auth, RLS), Zod. Single repository, no monorepo yet; shared business logic lives in `src/lib` with no React or Next imports in the pure modules, so it can move to a shared package when the Expo app starts.

## Layers

| Layer | Location | Notes |
|---|---|---|
| Pure domain logic | `src/lib/permissions.ts`, `money.ts`, `finance.ts` | Deterministic, unit-tested, no I/O. Money is integer paise. |
| Session and data access | `src/lib/session.ts`, `projects.ts`, `team.ts` | Server only (`server-only`). Live mode queries Supabase as the signed-in user so RLS applies. |
| Server actions | `*/actions.ts` | Validate with Zod, re-check permissions on the server, then write through RLS. |
| UI | `src/app`, `src/components` | Server components by default; client components only for forms and navigation state. |
| Database | `supabase/migrations` | Source of truth for tenancy and authorisation. |

## Request flow

`middleware.ts` refreshes the Supabase session and redirects unauthenticated users. Each page calls `requireSession()` which loads the user's company membership and all role grants. Pages and actions call `can(grants, permission, projectId)`. The same rule is enforced again in Postgres by `has_permission()` inside RLS policies, so a bypassed UI or a forged request still cannot read or write another tenant's data.

## Demo mode

If Supabase variables are absent, a cookie selects a sample persona and sample data is served. It is disabled in production unless `RAJBUILD_ALLOW_DEMO=true`. Demo mode never writes anything.

## Financial integrity (design rule)

Incurred, paid, committed, outstanding and forecast are separate measures and are never summed into one figure. All calculations are application code; AI will never be a source of financial numbers.

## Decisions

- **Role templates are system rows** (`roles.company_id is null`), seeded from TypeScript so UI and database cannot drift (a test enforces this).
- **Project-limited staff** hold a baseline `project_member` company role (no permissions) plus per-project roles.
- **No service-role key** is used anywhere in the application.
- **Hosting:** Vercel plus Supabase managed services. No self-managed infrastructure.
