import { expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { Field } from "@/app/(app)/projects/[id]/site/Field";
import { Resources } from "@/app/(app)/projects/[id]/site/Resources";
import { GET } from "@/app/(app)/projects/[id]/site/report/route";

vi.mock("@/app/(app)/projects/[id]/site/actions", () => ({
  saveSite: vi.fn(),
}));
vi.mock("@/lib/session", () => ({
  requireSession: async () => ({
    mode: "live",
    company: { id: "co" },
    grants: [{ roleKey: "owner", projectId: "p" }],
  }),
}));
vi.mock("@/lib/supabase/server", () => ({
  createSupabaseServerClient: async () => {
    const loc = {
      id: "l",
      tower: "North",
      block: "A",
      floor_name: "2",
      unit_name: "205",
    };
    const records: Record<string, unknown[]> = {
      site_locations: [loc],
      activity_scopes: [
        {
          task_id: "t",
          location_id: "l",
          head_id: "h",
          planned_qty: 100,
          uom: "m",
          checklist: ["Measure length"],
        },
      ],
      site_measurements: [
        {
          id: "m",
          task_id: "t",
          work_date: "2026-12-24",
          decision: "pending",
          submitted_by: "one",
          quantity: 10,
          note: "North wall",
          activity_scopes: {
            uom: "m",
            project_tasks: { title: "Wall" },
            site_locations: loc,
          },
        },
      ],
      workers: [{ id: "w", code: "WORK01", name: "Worker" }],
      resource_bookings: [
        {
          id: "b",
          worker_id: "w",
          work_date: "2026-12-24",
          task_id: "t",
          hours: 4,
          actual_hours: null,
        },
      ],
    };
    function from(table: string) {
      const data = records[table] ?? [];
      return {
        select() {
          return this;
        },
        match() {
          return this;
        },
        eq() {
          return this;
        },
        not() {
          return this;
        },
        order() {
          return this;
        },
        range() {
          return { data, error: null, count: data.length, status: 200 };
        },
        maybeSingle() {
          return {
            data: table === "projects" ? { name: "Test project" } : null,
            error: null,
          };
        },
      };
    }
    return {
      from,
      rpc: (name: string) =>
        name === "daily_inputs"
          ? {
              data: {
                workers_logged: 1,
                crew: 1,
                hours: 4,
                materials: [],
                equipment: [],
              },
              error: null,
            }
          : from(name),
    };
  },
}));
const props = {
  id: "p",
  company: "co",
  site: true,
  inspect: true,
  manager: true,
  contracts: true,
  hr: true,
  stock: true,
  boq: true,
  user: "two",
  today: "2026-12-24",
  tasks: [
    {
      id: "t",
      title: "Wall",
      progress_pct: 10,
      start_date: "2026-12-21",
      end_date: "2026-12-31",
      parent_task_id: null,
      status: "in_progress",
    },
  ],
};
it("renders the unit and checklist and withholds submitter review controls", async () => {
  const floor = renderToStaticMarkup(
    await Field({ ...props, evidence: false }),
  );
  expect(floor).toContain("205 · 10%");
  const inspection = renderToStaticMarkup(
    await Field({ ...props, evidence: true }),
  );
  expect(inspection).toContain("Measure length");
  expect(inspection).toContain("Record inspection");
  expect(
    renderToStaticMarkup(
      await Field({ ...props, evidence: true, user: "one" }),
    ),
  ).not.toContain("Record inspection");
});
it("shows weekly load and the planned booking in resource management", async () => {
  const html = renderToStaticMarkup(
    await Resources({ ...props, start: props.today }),
  );
  expect(html).toContain("4 / 56 h");
  expect(html).toContain("WORK01");
  expect(html).toContain("Reserve hours");
});
it("serves scoped report downloads only for a permitted project", async () => {
  const req = new Request(
    "https://example.test/report?date=2026-12-24&format=pdf",
  );
  const report = await GET(req, { params: Promise.resolve({ id: "p" }) });
  expect(report.headers.get("content-type")).toBe("application/pdf");
  expect(
    (await GET(req, { params: Promise.resolve({ id: "other" }) })).status,
  ).toBe(403);
});
