import { describe, it, expect } from "vitest";
import { can, canAnywhere, canAssignRole, visibleProjectIds, ROLE_KEYS, ROLE_TEMPLATES, PERMISSION_SCOPE, type Grant } from "@/lib/permissions";

const owner: Grant[] = [{ roleKey: "owner", projectId: null }];
const engineer: Grant[] = [{ roleKey: "project_member", projectId: null }, { roleKey: "site_engineer", projectId: "p1" }];
const admin: Grant[] = [{ roleKey: "system_administrator", projectId: null }];

describe("can()", () => {
  it("company-wide role applies to every project", () => {
    expect(can(owner, "budget.view", "p1")).toBe(true);
    expect(can(owner, "budget.view", "p2")).toBe(true);
    expect(can(owner, "payments.approve")).toBe(true);
  });
  it("project role applies to that project only", () => {
    expect(can(engineer, "sitereports.submit", "p1")).toBe(true);
    expect(can(engineer, "sitereports.submit", "p2")).toBe(false);
    expect(can(engineer, "sitereports.submit")).toBe(false);
  });
  it("project role never confers company-scope permissions", () => {
    const pm: Grant[] = [{ roleKey: "owner", projectId: "p1" }];
    for (const [perm, scope] of Object.entries(PERMISSION_SCOPE)) {
      if (scope === "company") expect(can(pm, perm as never, "p1"), perm).toBe(false);
    }
  });
  it("engineer cannot see money or manage people", () => {
    expect(can(engineer, "budget.view", "p1")).toBe(false);
    expect(can(engineer, "members.invite")).toBe(false);
  });
  it("administrator manages people but has no financial access", () => {
    expect(can(admin, "members.invite")).toBe(true);
    expect(can(admin, "budget.view", "p1")).toBe(false);
    expect(can(admin, "payments.approve", "p1")).toBe(false);
  });
  it("only authorised finance templates can approve payments or revise budgets", () => {
    const holders = ROLE_KEYS.filter((k) => ROLE_TEMPLATES[k].permissions.includes("payments.approve") || ROLE_TEMPLATES[k].permissions.includes("budget.manage"));
    expect(holders).toEqual(["owner", "accountant", "finance_controller"]);
  });
  it("no user has no access", () => {
    expect(can([], "projects.view", "p1")).toBe(false);
    expect(canAnywhere([], "projects.view")).toBe(false);
  });
});

describe("visibleProjectIds()", () => {
  const all = ["p1", "p2", "p3"];
  it("owner sees all", () => expect(visibleProjectIds(owner, all)).toEqual(all));
  it("project member sees assigned only", () => expect(visibleProjectIds(engineer, all)).toEqual(["p1"]));
  it("baseline role alone sees nothing", () => expect(visibleProjectIds([{ roleKey: "project_member", projectId: null }], all)).toEqual([]));
});

describe("canAssignRole()", () => {
  it("administrators cannot assign owner", () => {
    expect(canAssignRole(admin, "owner")).toBe(false);
    expect(canAssignRole(admin, "accountant")).toBe(true);
  });
  it("owners can assign owner", () => expect(canAssignRole(owner, "owner")).toBe(true));
});
