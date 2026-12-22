import { crore } from "./money";
import type { CostPosition } from "./finance";
import type { Grant, RoleKey } from "./permissions";

/** Everything in this file is DEMO DATA. It exists so the interface can be reviewed before projects and finance are wired to the database. */

export type ProjectStatus = "planning" | "active" | "on_hold" | "completed";

export type DemoProject = CostPosition & {
  id: string;
  code: string;
  name: string;
  location: string;
  status: ProjectStatus;
  progressPct: number;
  plannedPct: number;
  manager: string;
  targetEndDate: string;
};

export const DEMO_COMPANY = { id: "demo-company-raj", name: "Raj Enterprises" };

export const DEMO_PROJECTS: DemoProject[] = [
  { id: "p-kokapet", code: "RE-KKP-01", name: "Raj Heights", location: "Kokapet, Hyderabad", status: "active", progressPct: 58, plannedPct: 61, manager: "Anil Reddy", targetEndDate: "2027-09-30",
    budget: crore(142), incurred: crore(71.4), paid: crore(63.2), committed: crore(38.6), forecastAtCompletion: crore(146.5) },
  { id: "p-tellapur", code: "RE-TLP-02", name: "Raj Orchid", location: "Tellapur, Hyderabad", status: "active", progressPct: 34, plannedPct: 45, manager: "Meera Joshi", targetEndDate: "2028-03-31",
    budget: crore(96), incurred: crore(36.8), paid: crore(30.1), committed: crore(41.9), forecastAtCompletion: crore(108.4) },
  { id: "p-gachibowli", code: "RE-GCB-03", name: "Raj Commerce Park", location: "Gachibowli, Hyderabad", status: "active", progressPct: 81, plannedPct: 78, manager: "Suresh Naidu", targetEndDate: "2027-04-15",
    budget: crore(58), incurred: crore(44.9), paid: crore(43.8), committed: crore(5.2), forecastAtCompletion: crore(57.1) },
  { id: "p-kompally", code: "RE-KMP-04", name: "Raj Meadows Villas", location: "Kompally, Hyderabad", status: "planning", progressPct: 6, plannedPct: 6, manager: "Anil Reddy", targetEndDate: "2028-12-31",
    budget: crore(74), incurred: crore(3.1), paid: crore(2.4), committed: crore(6.8), forecastAtCompletion: crore(74) },
  { id: "p-shamshabad", code: "RE-SMB-05", name: "Raj Logistics Hub", location: "Shamshabad, Hyderabad", status: "on_hold", progressPct: 22, plannedPct: 40, manager: "Meera Joshi", targetEndDate: "2027-11-30",
    budget: crore(41), incurred: crore(9.0), paid: crore(8.1), committed: crore(2.4), forecastAtCompletion: crore(41) },
];

export type DemoMember = { id: string; name: string; email: string; companyRole: RoleKey; projectRoles: { projectId: string; roleKey: RoleKey }[]; status: "active" | "invited" };

export const DEMO_MEMBERS: DemoMember[] = [
  { id: "u-raj", name: "Raj", email: "raj@rajenterprises.example", companyRole: "owner", projectRoles: [], status: "active" },
  { id: "u-anil", name: "Anil Reddy", email: "anil@rajenterprises.example", companyRole: "project_member", projectRoles: [{ projectId: "p-kokapet", roleKey: "project_manager" }, { projectId: "p-kompally", roleKey: "project_manager" }], status: "active" },
  { id: "u-meera", name: "Meera Joshi", email: "meera@rajenterprises.example", companyRole: "project_member", projectRoles: [{ projectId: "p-tellapur", roleKey: "project_manager" }, { projectId: "p-shamshabad", roleKey: "project_manager" }], status: "active" },
  { id: "u-farah", name: "Farah Khan", email: "farah@rajenterprises.example", companyRole: "accountant", projectRoles: [], status: "active" },
  { id: "u-kiran", name: "Kiran Varma", email: "kiran@rajenterprises.example", companyRole: "project_member", projectRoles: [{ projectId: "p-kokapet", roleKey: "site_engineer" }, { projectId: "p-gachibowli", roleKey: "site_engineer" }], status: "active" },
  { id: "u-lakshmi", name: "Lakshmi Rao", email: "lakshmi@rajenterprises.example", companyRole: "system_administrator", projectRoles: [], status: "active" },
  { id: "u-venkat", name: "Venkat Prasad", email: "venkat@rajenterprises.example", companyRole: "project_member", projectRoles: [{ projectId: "p-tellapur", roleKey: "store_manager" }], status: "invited" },
];

export const DEMO_PERSONAS = {
  owner: { label: "Raj, company owner", description: "Sees every project and all company settings.", memberId: "u-raj" },
  administrator: { label: "Lakshmi, system administrator", description: "Invites employees and assigns access. No financial records.", memberId: "u-lakshmi" },
  site_engineer: { label: "Kiran, site engineer", description: "Sees only two assigned projects. Cannot manage people.", memberId: "u-kiran" },
} as const;

export type DemoPersona = keyof typeof DEMO_PERSONAS;
export const isDemoPersona = (v: unknown): v is DemoPersona => typeof v === "string" && v in DEMO_PERSONAS;

export function demoGrants(memberId: string): Grant[] {
  const m = DEMO_MEMBERS.find((x) => x.id === memberId);
  if (!m) return [];
  return [{ roleKey: m.companyRole, projectId: null }, ...m.projectRoles.map((p) => ({ roleKey: p.roleKey, projectId: p.projectId }))];
}

export const DEMO_AUDIT = [
  { id: 1, at: "2026-12-14T09:12:00+05:30", actor: "Raj", action: "INSERT", table: "projects", summary: "Created project RE-SMB-05 Raj Logistics Hub" },
  { id: 2, at: "2026-12-14T09:40:00+05:30", actor: "Lakshmi Rao", action: "INSERT", table: "invitations", summary: "Invited venkat@rajenterprises.example as Project member" },
  { id: 3, at: "2026-12-14T09:41:00+05:30", actor: "Lakshmi Rao", action: "INSERT", table: "project_members", summary: "Granted Store Manager on RE-TLP-02 to Venkat Prasad" },
  { id: 4, at: "2026-12-13T17:05:00+05:30", actor: "Raj", action: "UPDATE", table: "projects", summary: "Changed RE-SMB-05 status from active to on_hold" },
];
