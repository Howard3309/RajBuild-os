export const dynamic = "force-dynamic";

import { BrandLockup } from "@/components/Brand";
import { MobileNav, SidebarNav, type NavItem } from "@/components/NavLinks";
import { requireSession } from "@/lib/session";
import { can, canAnywhere, ROLE_TEMPLATES } from "@/lib/permissions";
import { switchCompany } from "./workspace-actions";
import { signOut } from "../(auth)/sign-in/actions";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const s = await requireSession();
  const items: NavItem[] = [{ href: "/dashboard", label: "Dashboard", icon: "dashboard" }, { href: "/projects", label: "Projects", icon: "projects" }];
  if (can(s.grants, "members.invite") || can(s.grants, "members.manage")) items.push({ href: "/team", label: "Team", icon: "team" });
  if (can(s.grants, "roles.manage") || can(s.grants, "members.manage")) items.push({ href: "/roles", label: "Roles", icon: "roles" });
  if (can(s.grants, "audit.view")) items.push({ href: "/audit", label: "Audit log", icon: "audit" });
  if ((["payments.submit", "payments.approve", "expenses.create", "expenses.approve"] as const).some((permission) =>
    canAnywhere(s.grants, permission))) {
    items.push({ href: "/payments", label: "Payments", icon: "projects" });
  }
  if (canAnywhere(s.grants, "boq.view") || canAnywhere(s.grants, "budget.view")) items.push({ href: "/budgets", label: "BOQ & budgets", icon: "projects" });
  if (canAnywhere(s.grants, "sitereports.submit")) items.push({ href: "/dprs", label: "Site progress", icon: "projects" });
  if (can(s.grants, "procurement.manage")) items.push({ href: "/vendors", label: "Vendors", icon: "team" });
  if (canAnywhere(s.grants, "procurement.request") || canAnywhere(s.grants, "procurement.manage")) items.push({ href: "/procurement", label: "Procurement", icon: "projects" });
  if (canAnywhere(s.grants, "inventory.manage")) items.push({ href: "/inventory", label: "Inventory", icon: "projects" });
  if (canAnywhere(s.grants, "labour.manage")) items.push({ href: "/labour", label: "Labour", icon: "team" });
  if (canAnywhere(s.grants, "documents.manage") || canAnywhere(s.grants, "projects.view")) items.push({ href: "/documents", label: "Documents", icon: "projects" });
  if (canAnywhere(s.grants, "contractors.manage")) items.push({ href: "/contractors", label: "Contractors", icon: "team" });
  items.push({ href: "/notifications", label: "Notifications", icon: "audit" });

  const roleSummary = [...new Set(s.grants.filter((g) => g.roleKey !== "project_member").map((g) => ROLE_TEMPLATES[g.roleKey].name))].join(", ");

  return (
    <div className="min-h-screen lg:grid lg:grid-cols-[250px_1fr]">
      <aside className="hidden flex-col bg-navy-950 px-4 py-6 lg:flex lg:sticky lg:top-0 lg:h-screen">
        <div className="mb-8 px-2"><BrandLockup /></div>
        <div className="min-h-0 overflow-y-auto"><SidebarNav items={items} /></div>
      </aside>

      <div className="min-w-0">
        <header className="flex items-center justify-between gap-4 border-b border-line bg-white px-5 py-3 lg:px-8">
          <div className="min-w-0">
            {s.companies.length > 1 ? <form action={switchCompany} className="flex items-center gap-2">
              <label className="sr-only" htmlFor="workspace">Workspace</label>
              <select id="workspace" name="companyId" defaultValue={s.company.id} className="min-w-0 rounded border border-line px-2 py-1 text-sm font-semibold">
                {s.companies.map((company) => <option key={company.id} value={company.id}>{company.name}</option>)}
              </select>
              <button className="rounded border border-line px-2 py-1 text-sm font-medium">Switch</button>
            </form> : <p className="truncate text-sm font-semibold text-ink">{s.company.name}</p>}
            <p className="truncate text-xs text-ink-faint">{roleSummary || "Project access only"}</p>
          </div>
          <div className="flex items-center gap-4">
            <div className="hidden text-right sm:block">
              <p className="text-sm font-medium text-ink">{s.user.name}</p>
              <p className="text-xs text-ink-faint">{s.user.email}</p>
            </div>
            <form action={signOut}>
              <button className="rounded-md border border-line px-3 py-1.5 text-sm font-medium text-ink hover:bg-surface">Sign out</button>
            </form>
          </div>
        </header>
        <div className="border-b border-navy-800 bg-navy-950 px-5 py-3 lg:hidden"><BrandLockup /></div>
        <MobileNav items={items} />
        <main className="px-5 py-6 lg:px-8 lg:py-8">{children}</main>
      </div>
    </div>
  );
}
