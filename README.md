# RAJBUILD OS — by Raj Enterprises

*Build smarter. Control everything.*

Multi-tenant construction management SaaS for Indian real estate developers. This repository contains the **Phase 1 foundation**: authentication, company workspaces, project-scoped roles and permissions, invitations, audit logging, and the first executive dashboard.

## Run it

```bash
npm install
npm run dev          # http://localhost:3000
```

With no environment variables the app starts a clearly labelled **demo workspace** (development only) with three sample sign-ins: owner, system administrator, and site engineer. All demo figures are sample data.

### Connect Supabase (live mode)

1. Create a Supabase project (use separate projects for staging and production).
2. Apply the migrations in order: `supabase/migrations/0001_foundation.sql`, `0002_seed_roles.sql` (Supabase CLI: `supabase db push`).
3. Copy `.env.example` to `.env.local` and set `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY`.
4. Create the first company: sign up a user, then run `select create_company('Raj Enterprises');` as that user (SQL editor with the user's JWT, or an RPC call from a one-off script). The caller becomes the owner.
5. In Supabase Auth settings, configure your site URL and email provider. Invitation emails are not sent by the app yet; the admin copies the invite link.

## Commands

| Command | Purpose |
|---|---|
| `npm run check` | typecheck, lint, tests, production build |
| `npm test` | unit tests and database tests (migrations run in an in-process Postgres) |
| `npm run db:seed:gen` | regenerate `0002_seed_roles.sql` from `src/lib/permissions.ts` |

See `ARCHITECTURE.md`, `DATABASE.md`, `SECURITY.md`, `DEVELOPMENT_STATUS.md` and `CHANGELOG.md`.
# RajBuild-os
