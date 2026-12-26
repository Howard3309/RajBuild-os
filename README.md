# RAJBUILD OS — by Raj Enterprises

*Build smarter. Control everything.*

RajBuild OS manages construction schedules, site work, resources and finances across company workspaces. Access depends on company and project roles.

## Explore the release

Open [RajBuild OS](https://raj-build-os.vercel.app) and sign in to a live workspace.

- **Dashboard → Schedule health** shows forecast handover dates, blocked work and critical tasks. Open a project to compare the tracking Gantt and S-curve against an owner-locked baseline.
- **Projects → Select a project → Site execution & resources** opens floor progress, BOQ-linked measurements, independent inspections, daily reports with PDF and Excel downloads, and the four-week resource plan.
- **Labour, Payments and Inventory** include worker codes, wage reconciliation, bank reference checks and stock controls.

See the [monitoring guide](docs/project-monitoring.md), [field and resource guide](docs/site-execution.md) and [data integrity rollout notes](docs/integrity-rollout.md). The development demo uses sample data and omits live workflows.

## Run it

```bash
npm install
npm run dev          # http://localhost:3000
```

With no environment variables the app starts a clearly labelled **demo workspace** (development only) with three sample sign-ins: owner, system administrator, and site engineer. All demo figures are sample data.

### Connect Supabase (live mode)

For an existing deployment, make sure `supabase migration list --remote` shows the same applied versions in both columns. If the versions differ, reconcile them before applying any changes. Do not replay the setup SQL on a live project.

1. For a new installation, link the Supabase CLI to a fresh, dedicated Supabase project with Storage enabled. Check the target before you run `supabase db push --remote --dry-run`, then run `supabase db push --remote` to apply all pending migrations in order. Use separate projects for staging and production.
2. Set `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY` in the deployment environment. The second value is the browser-safe publishable key or legacy anon key. Use `.env.local` for local runs. Rebuild after changing public environment variables.
3. Configure the Auth site URL and email provider. Create a verified user in Supabase Auth, then sign in at `/sign-in`. Users without an active company membership go to `/onboarding`. Creating the first workspace makes the signed-in user its owner. Invited employees should follow their invitation links instead.
4. Verify the dashboard. If the Data API cannot find `public.memberships`, check the project reference, migration history and table first. If the table exists and the authenticated role has access, refresh the API schema cache with `NOTIFY pgrst, 'reload schema';`.
5. For future schema or permission changes, create a new migration. Keep previously deployed versions in place.

## Commands

| Command | Purpose |
|---|---|
| `npm run check` | typecheck, lint, tests, production build |
| `npm test` | unit tests and database tests (migrations run in an in-process Postgres) |
| `npm run db:seed:gen` | regenerate `20261222153806_rajbuild_0002_seed_roles.sql` from `src/lib/permissions.ts` |

See `ARCHITECTURE.md`, `DATABASE.md`, `SECURITY.md`, `DEVELOPMENT_STATUS.md` and `CHANGELOG.md`.
