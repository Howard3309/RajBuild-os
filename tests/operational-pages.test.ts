import { expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import Inventory from "@/app/(app)/inventory/page";
import Procurement from "@/app/(app)/procurement/page";
import Labour from "@/app/(app)/labour/page";
import Project from "@/app/(app)/projects/[id]/page";
import { attendanceSchema } from "@/lib/attendance";

vi.mock("@/lib/session", () => ({
  requireSession: async () => ({
    mode: "live",
    company: { id: "company" },
    user: { id: "user" },
    grants: [{ roleKey: "owner", projectId: "allowed" }],
  }),
}));
vi.mock("@/lib/projects", () => ({
  listProjects: async () =>
    ["allowed", "restricted"].map((id) => ({
      id,
      name: id,
      code: id,
      status: "active",
      progressPct: 0,
    })),
}));
vi.mock("@/components/SiteActivity", () => ({ SiteActivity: () => null }));
vi.mock("@/app/(app)/projects/ModuleForms", () => ({
  DocumentForm: () => null,
  MilestoneForm: () => null,
  TeamAssignmentForm: () => null,
}));
vi.mock("@/app/(app)/projects/ProjectEditForm", () => ({
  ProjectEditForm: () => null,
}));
vi.mock("@/app/(app)/projects/TaskPlanning", () => ({
  TaskPlanning: ({
    tasks,
    dependencies,
  }: {
    tasks: unknown[];
    dependencies: unknown[];
  }) => "schedule " + tasks.length + "/" + dependencies.length,
}));
vi.mock("@/app/(app)/operations/OperationForms", () => {
  const options = (props: unknown) => JSON.stringify(props);
  return {
    WorkerForm: options,
    AttendanceForm: options,
    InventoryForm: options,
    StockMovementForm: options,
    PurchaseRequestDecisionForm: () => null,
    PurchaseRequestForm: options,
    PurchaseOrderForm: options,
  };
});
vi.mock("@/lib/supabase/server", () => ({
  createSupabaseServerClient: async () => ({
    from(table: string) {
      let rows = Array.from(
        {
          length: [
            "project_tasks",
            "task_dependencies",
            "purchase_requests",
            "inventory_balances",
            "workers",
            "vendors",
            "purchase_orders",
            "stock_movements",
          ].includes(table)
            ? 32
            : 0,
        },
        (_, i) => ({
          id: table + i,
          project_id: i === 30 ? "restricted" : "allowed",
          name: "record" + i,
          code: "C" + i,
          sku: "S" + i,
          status: i >= 30 ? "APPROVED" : "DRAFT",
          title: "request" + i,
          amount_paise: 100,
          quantity: 1,
          balance: 1,
        }),
      );
      return {
        select() {
          return this;
        },
        order() {
          return this;
        },
        limit() {
          return { data: [] };
        },
        eq(key: string, value: string) {
          if (key === "status") rows = rows.filter((r) => r.status === value);
          return this;
        },
        range(start: number, end: number) {
          return {
            data: rows.slice(start, Math.min(start + 4, end + 1)),
            count: rows.length,
            status: 206,
            error: null,
          };
        },
      };
    },
  }),
}));
const first = { searchParams: Promise.resolve({}) };
it("keeps tasks and dependency edges beyond a four-row API cap", async () => {
  expect(
    renderToStaticMarkup(
      await Project({ params: Promise.resolve({ id: "allowed" }) }),
    ),
  ).toContain("schedule 32/32");
});
it("offers older approved requests and vendors independently of both pagers", async () => {
  const html = renderToStaticMarkup(await Procurement(first));
  expect(html).toContain("request31");
  expect(html).not.toContain("purchase_requests30");
  expect(html).toContain("vendors31");
  expect(html).toContain("orders=2");
  expect(html).toContain("requests=2");
});
it("keeps late stock options but excludes items outside the manageable project", async () => {
  const html = renderToStaticMarkup(await Inventory(first));
  expect(html).toContain("inventory_balances31");
  expect(html).not.toContain("inventory_balances30");
  expect(html).toContain("items=2");
  expect(html).toContain("movements=2");
});
it("only offers workers and projects with labour management access", async () => {
  const html = renderToStaticMarkup(await Labour(first));
  expect(html).toContain("workers31");
  expect(html).not.toContain("restricted");
  expect(html).not.toContain("workers30");
});
it("validates overtime and converts wage inputs to exact paise", () => {
  const base = {
    workerId: "11111111-1111-4111-8111-111111111111",
    attendanceDate: "2026-01-01",
    workerType: "SKILLED",
    present: "true",
    wageRateRupees: "100.01",
    overtimeHours: "2",
    overtimeRupees: "20.55",
  };
  expect(attendanceSchema.parse(base)).toMatchObject({
    wageRateRupees: 10001,
    overtimeRupees: 2055,
  });
  for (const change of [
    { present: "false" },
    { overtimeHours: "25" },
    { overtimeHours: "0" },
    { overtimeRupees: "0" },
    { wageRateRupees: "1.005" },
  ]) {
    expect(attendanceSchema.safeParse({ ...base, ...change }).success).toBe(
      false,
    );
  }
});
