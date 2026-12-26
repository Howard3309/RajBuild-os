import { it, expect, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { PGlite } from "@electric-sql/pglite";
import { readFileSync, readdirSync } from "node:fs";
import { blank, newJob } from "@/lib/control/schedule";
import ControlPage from "@/app/(app)/projects/[id]/control/page";
import {
  publishedRevision,
  submitControl,
} from "@/app/(app)/projects/[id]/control/actions";
import { ExecutionPortfolio } from "@/app/(app)/dashboard/ExecutionPortfolio";

vi.mock("@/app/(app)/projects/[id]/control/control.css", () => ({}));
let company = "",
  project = "";
const db = new PGlite();
vi.mock("next/navigation", () => ({ useRouter: () => ({}) }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("@/lib/session", () => ({
  requireSession: async () => ({
    mode: "live",
    company: { id: company },
    grants: [{ roleKey: "owner", projectId: project }],
  }),
}));
vi.mock("@/lib/supabase/server", () => ({
  createSupabaseServerClient: async () => ({ from: table, rpc: call }),
}));

// Only replace HTTP transport. Each query and RPC uses the migrated schema as an authenticated user.
function table(name: string) {
  let columns = "",
    match: Record<string, string> = {},
    limit = 1000;
  async function get() {
    const where = Object.keys(match)
      .map((k, i) => k + "=$" + (i + 1))
      .join(" and ");
    const result = await db.query<{ row: Record<string, unknown> }>(
      "select to_jsonb(t) as row from (select " +
        columns +
        " from " +
        name +
        " where " +
        where +
        " limit " +
        limit +
        ") t",
      Object.values(match),
    );
    return result.rows.map((r) => r.row);
  }
  return {
    select(s: string) {
      columns = s;
      return this;
    },
    match(key: Record<string, string>) {
      match = key;
      return this;
    },
    order() {
      return this;
    },
    limit(n: number) {
      limit = n;
      return this;
    },
    async single() {
      return { data: (await get())[0] };
    },
    async maybeSingle() {
      return { data: (await get())[0] };
    },
    async range() {
      const data = await get();
      return { data, count: data.length, status: 200, error: null };
    },
  };
}
async function call(name: string, args: Record<string, unknown>) {
  const fields = Object.keys(args).map((k, i) => k + " => $" + (i + 1));
  const params = Object.values(args).map((a) =>
    typeof a === "object" ? JSON.stringify(a) : a,
  );
  const result = await db.query(
    "select " + name + "(" + fields.join(",") + ") as data",
    params,
  );
  return result.rows[0];
}
it("publishes and logs through server actions, reads all six views and the portfolio under RLS", async () => {
  try {
    await db.exec(readFileSync("tests/db/auth-stub.sql", "utf8"));
    const dir = "supabase/migrations/";
    for (const file of readdirSync(dir)
      .filter((f) => f.endsWith(".sql"))
      .sort())
      await db.exec(readFileSync(dir + file, "utf8"));
    const user = crypto.randomUUID();
    await db.query(
      "insert into auth.users(id,email) values($1,'viewer@example.test')",
      [user],
    );
    await db.exec("set role authenticated");
    await db.query(
      "select set_config('request.jwt.claim.sub',$1,false),set_config('request.jwt.claim.email','viewer@example.test',false)",
      [user],
    );
    company = (
      await db.query<{ id: string }>(
        "select create_company('Control test') as id",
      )
    ).rows[0].id;
    project = (
      await db.query<{ id: string }>(
        "insert into projects(company_id,code,name,status) values($1,'CHECK','Workshop','active') returning id",
        [company],
      )
    ).rows[0].id;
    const page = async (tab: string) =>
      renderToStaticMarkup(
        await ControlPage({
          params: Promise.resolve({ id: project }),
          searchParams: Promise.resolve({ tab }),
        }),
      );
    expect(await page("programme")).toContain("Publish the first revision");
    const activity = newJob("2026-12-14T08:00", "Inspect formwork");
    const plan = { ...blank(), nodes: [activity] };
    expect(await submitControl(project, 0, "publish", plan)).toBe("");
    expect(
      await submitControl(project, 1, "log", {
        kind: "start",
        activity: activity.id,
        id: crypto.randomUUID(),
      }),
    ).toBe("");
    expect(
      await submitControl(project, 1, "log", {
        kind: "output",
        activity: activity.id,
        id: crypto.randomUUID(),
        qty: 1.125,
      }),
    ).toBe("");
    for (const [tab, label] of Object.entries({
      programme: "Dependency network",
      live: "1.125 units reported",
      day: "Morning board",
      week: "Week-over-week",
      register: "Meeting minutes",
      visuals: "Forecast history",
    })) {
      expect(await page(tab)).toContain(label);
    }
    const visuals = await page("visuals");
    for (const title of [
      "Visual monitoring",
      "Tracking Gantt",
      "Dependency network",
      "Delay simulator",
      "Building elevations",
      "Labour and equipment heatmaps",
      "Productivity trend",
      "Milestone countdowns",
      "Monthly performance snapshots",
    ])
      expect(visuals).toContain(title);
    expect(await publishedRevision(project, 1)).toEqual(plan);
    const html = renderToStaticMarkup(
      await ExecutionPortfolio({
        company,
        projects: [{ id: project, name: "Workshop", targetEndDate: null }],
      }),
    );
    expect(html).toContain("/projects/" + project + "/control");
    expect(html).toContain("2026-12-14");
    expect(html).toContain("Executive portfolio monitoring");
    expect(html).toContain("?tab=visuals");
  } finally {
    await db.close();
  }
});
