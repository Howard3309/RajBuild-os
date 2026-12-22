/**
 * Permission model. The SQL seed in supabase/migrations/20261222153806_rajbuild_0002_seed_roles.sql is generated from this file
 * (scripts/gen-seed.mjs) and a test fails if the two drift apart.
 * Server-side checks and PostgreSQL RLS are authoritative; this module also drives UI visibility only.
 */

export type PermissionScope = "company" | "project";

export const PERMISSION_DEFS = [
  { key: "company.manage", module: "Company", scope: "company", label: "Manage company settings and owner roles" },
  { key: "members.invite", module: "People", scope: "company", label: "Invite employees" },
  { key: "members.manage", module: "People", scope: "company", label: "Assign roles and project access" },
  { key: "roles.manage", module: "People", scope: "company", label: "Edit role permissions" },
  { key: "projects.create", module: "Projects", scope: "company", label: "Create projects" },
  { key: "audit.view", module: "Security", scope: "company", label: "View audit log" },
  { key: "projects.view", module: "Projects", scope: "project", label: "View project" },
  { key: "projects.manage", module: "Projects", scope: "project", label: "Edit project, milestones and tasks" },
  { key: "tasks.manage", module: "Projects", scope: "project", label: "Manage tasks" },
  { key: "boq.view", module: "Finance", scope: "project", label: "View BOQ" },
  { key: "boq.manage", module: "Finance", scope: "project", label: "Import and edit BOQ" },
  { key: "budget.view", module: "Finance", scope: "project", label: "View budgets and actuals" },
  { key: "budget.manage", module: "Finance", scope: "project", label: "Revise budgets" },
  { key: "expenses.create", module: "Finance", scope: "project", label: "Record expenses" },
  { key: "expenses.approve", module: "Finance", scope: "project", label: "Approve expenses" },
  { key: "payments.approve", module: "Finance", scope: "project", label: "Approve payments" },
  { key: "payments.submit", module: "Finance", scope: "project", label: "Submit vendor and RA payment requests" },
  { key: "budget.propose", module: "Finance", scope: "project", label: "Propose BOQ budget revisions" },
  { key: "procurement.request", module: "Procurement", scope: "project", label: "Raise purchase requests" },
  { key: "procurement.manage", module: "Procurement", scope: "project", label: "Manage quotations and purchase orders" },
  { key: "inventory.manage", module: "Inventory", scope: "project", label: "Manage stock and goods receipts" },
  { key: "contractors.manage", module: "Contractors", scope: "project", label: "Manage contractors and RA bills" },
  { key: "labour.manage", module: "Workforce", scope: "project", label: "Manage attendance and wages" },
  { key: "sitereports.submit", module: "Site", scope: "project", label: "Submit daily site reports" },
  { key: "quality.manage", module: "Site", scope: "project", label: "Run quality inspections" },
  { key: "documents.manage", module: "Documents", scope: "project", label: "Manage documents" },
  { key: "ai.use", module: "Intelligence", scope: "project", label: "Use AI analyst on authorised records" },
] as const;

export type PermissionKey = (typeof PERMISSION_DEFS)[number]["key"];

export const PERMISSION_SCOPE: Record<PermissionKey, PermissionScope> = Object.fromEntries(
  PERMISSION_DEFS.map((p) => [p.key, p.scope]),
) as Record<PermissionKey, PermissionScope>;

export const ALL_PERMISSIONS: PermissionKey[] = PERMISSION_DEFS.map((p) => p.key);

export const ROLE_KEYS = [
  "owner",
  "project_manager",
  "accountant",
  "site_engineer",
  "hr_labour_manager",
  "procurement_manager",
  "store_manager",
  "system_administrator",
  "finance_controller",
  "external_auditor",
  "project_member",
] as const;

export type RoleKey = (typeof ROLE_KEYS)[number];

export const ROLE_TEMPLATES: Record<RoleKey, { name: string; description: string; permissions: PermissionKey[] }> = {
  owner: {
    name: "Developer / Company Owner",
    description: "Full control of the company, including payment approval and budget revisions.",
    permissions: ALL_PERMISSIONS,
  },
  project_manager: {
    name: "Project Manager",
    description: "Runs a project: plan, tasks, contractors and procurement. Cannot approve payments.",
    permissions: [
      "projects.view", "projects.manage", "tasks.manage", "boq.view", "budget.view", "expenses.create",
      "procurement.request", "procurement.manage", "contractors.manage", "sitereports.submit",
      "quality.manage", "documents.manage", "ai.use",
      "payments.submit", "budget.propose",
    ],
  },
  accountant: {
    name: "Accountant",
    description: "Records and approves expenses and prepares payments. Payments need owner approval.",
    permissions: ["projects.view", "boq.view", "budget.view", "expenses.create", "expenses.approve", "payments.submit", "payments.approve", "documents.manage", "ai.use"],
  },
  site_engineer: {
    name: "Site Engineer",
    description: "Daily reports, tasks, inspections and purchase requests for assigned sites.",
    permissions: ["projects.view", "tasks.manage", "boq.view", "procurement.request", "sitereports.submit", "quality.manage"],
  },
  hr_labour_manager: {
    name: "HR / Labour Manager",
    description: "Attendance, labour allocation and wages.",
    permissions: ["projects.view", "labour.manage"],
  },
  procurement_manager: {
    name: "Procurement Manager",
    description: "Quotations, vendor comparison and purchase orders.",
    permissions: ["projects.view", "boq.view", "procurement.request", "procurement.manage", "contractors.manage"],
  },
  store_manager: {
    name: "Store Manager",
    description: "Goods receipts, stock and material consumption.",
    permissions: ["projects.view", "inventory.manage", "procurement.request"],
  },
  system_administrator: {
    name: "System Administrator",
    description: "Invites employees and assigns access. Cannot assign the owner role or see financial records.",
    permissions: ["members.invite", "members.manage", "audit.view", "projects.view"],
  },
  finance_controller: {
    name: "Finance Controller",
    description: "Controls project budgets, GST/TDS payment requests and statutory approvals.",
    permissions: ["projects.view", "projects.manage", "boq.view", "boq.manage", "budget.view", "budget.manage", "expenses.create", "expenses.approve", "payments.submit", "payments.approve", "procurement.request", "procurement.manage", "documents.manage", "audit.view", "ai.use"],
  },
  external_auditor: {
    name: "External Auditor",
    description: "Read-only financial, project and audit access.",
    permissions: ["projects.view", "boq.view", "budget.view", "documents.manage", "audit.view"],
  },
  project_member: {
    name: "Project member (no company-wide access)",
    description: "Baseline company role. All access comes from project-specific roles.",
    permissions: [],
  },
};

/** A grant is one role held either company-wide (projectId null) or on a single project. */
export type Grant = { roleKey: RoleKey; projectId: string | null };

const rolePerms = (k: RoleKey): ReadonlySet<PermissionKey> => new Set(ROLE_TEMPLATES[k].permissions);

/**
 * Mirror of public.has_permission() in SQL.
 * - A company-wide grant applies to every project.
 * - A project grant applies only to that project and never confers company-scope permissions.
 */
export function can(grants: readonly Grant[], perm: PermissionKey, projectId?: string | null): boolean {
  const scope = PERMISSION_SCOPE[perm];
  for (const g of grants) {
    if (!rolePerms(g.roleKey).has(perm)) continue;
    if (g.projectId === null) return true;
    if (scope === "project" && projectId && g.projectId === projectId) return true;
  }
  return false;
}

/** True if the user holds the permission on at least one project or company-wide (navigation visibility). */
export function canAnywhere(grants: readonly Grant[], perm: PermissionKey): boolean {
  return grants.some((g) => rolePerms(g.roleKey).has(perm) && (g.projectId === null || PERMISSION_SCOPE[perm] === "project"));
}

export function visibleProjectIds(grants: readonly Grant[], allProjectIds: readonly string[]): string[] {
  if (grants.some((g) => g.projectId === null && rolePerms(g.roleKey).has("projects.view"))) return [...allProjectIds];
  const allowed = new Set(grants.filter((g) => g.projectId && rolePerms(g.roleKey).has("projects.view")).map((g) => g.projectId));
  return allProjectIds.filter((id) => allowed.has(id));
}

/** Only holders of company.manage may hand out the owner role. */
export function canAssignRole(grants: readonly Grant[], roleKey: RoleKey): boolean {
  if (roleKey === "owner") return can(grants, "company.manage");
  return can(grants, "members.manage");
}
