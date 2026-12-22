# Changelog

## 0.5.0 — Contractor, storage and security hardening
- Added contractor masters and project work orders.
- Added Supabase Storage migration and tenant-bound document storage policies.
- Added real project document uploads with file type and size validation.
- Added notification read actions.
- Added sign-in throttling and stronger security headers.
- Added migrations 0009 and 0010.

## 0.4.0 — Operational end-user modules
- Added procurement requests and purchase orders.
- Added inventory items, stock receipts, issues and adjustments.
- Added labour attendance and overtime records.
- Added project document references.
- Added in-app notifications and approval notification triggers.
- Added first-company onboarding and last-owner protection.
- Added pending invitation visibility.
- Added migrations 0007 and 0008.
- Expanded PGlite coverage to 56 tests.

## 0.3.0 — Construction financial and site workflows
- Added vendor management, GSTIN/PAN, contractor types and TDS defaults.
- Added BOQ cost heads and baseline BOQ generation for live projects.
- Added RA bill submission with server-side integer-paise GST, TDS and retention calculations.
- Added payment approval/rejection, UTR disbursement, and budget revision maker-checker workflows.
- Added atomic PostgreSQL RPCs for payment and budget decisions.
- Added DPR logging for labour, concrete, steel, weather and safety incidents.
- Added responsive Payments, BOQ & Budgets, Site Progress and Vendors pages.
- Expanded role templates for Finance Controller and External Auditor.
- Expanded automated coverage to 53 tests.

## 0.2.0 — Module 01 project management
- Added project detail and overview routes, project editing, progress and status.
- Added project milestones, team assignments, document references and append-only project activity.
- Added migration 0003 for project management tables and RLS policies.
- Added migration 0004 to revoke PUBLIC/anonymous execution privileges on permission and security helpers.
- Expanded PGlite database coverage to 48 tests, including cross-company, project-scope, duplicate, privilege and activity scenarios.
- Added basic security response headers and cleaned Next.js build-root configuration.
- Production smoke test verifies unauthenticated and forged-demo-cookie requests are redirected.

## 0.1.0 — Phase 1 foundation
- Next.js 15 / TypeScript / Tailwind project with RAJBUILD OS design system.
- Branded sign-in, app shell, role-aware navigation, demo workspace.
- Supabase schema and RLS for companies, memberships, project memberships, roles, permissions, invitations, audit log.
- Permission model with company-wide and project-scoped roles, mirrored in SQL and TypeScript.
- Project register, team page with invitation flow, role matrix, audit log page.
- Executive dashboard with separated cost measures (demo data).
- 42 automated tests including database tenant-isolation tests; CI workflow.
