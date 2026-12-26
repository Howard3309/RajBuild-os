import { describe, it, expect, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  costPlan,
  earnedValue,
  cashFlow,
  reconcile,
  type MatchData,
} from "@/lib/forecast";
import { daily } from "@/lib/work-calendar";
import { monitor, type Baseline } from "@/lib/monitoring";
import { scores, detectRisks, stockGaps } from "@/lib/intelligence";
import { materialPlan } from "@/lib/site-planning";
import { answer, classify } from "@/lib/analyst";
import { mobileInput } from "@/lib/dpr-input";
import {
  Cash,
  Chart,
  Matching,
} from "@/app/(app)/projects/[id]/forecast/Tools";
vi.mock("@/app/(app)/projects/[id]/forecast/actions", () => ({
  saveForecast: vi.fn(),
}));
const tasks = ["a", "b"].map((id, i) => ({
  id,
  title: id,
  start_date: i ? "2026-01-03" : "2026-01-01",
  end_date: i ? "2026-01-04" : "2026-01-02",
  progress_pct: 0,
  status: "planned",
  parent_task_id: null,
}));
const base: Baseline = {
  version: 1,
  label: "Costed",
  captured_at: "2025-12-31T00:00:00Z",
  calendar: daily,
  tasks,
  target_date: "2026-01-04",
};
const heads = [
  { id: "1", amount: "80000", tasks: ["a"] },
  { id: "2", amount: "20000", tasks: ["b"] },
];
const current = [
  { ...tasks[0], progress_pct: 50, status: "in_progress" },
  tasks[1],
];
const posted = [
  { d: "2026-01-02", cost: "50000", paid: "10000", due: "30000" },
  { d: "2026-02-02", cost: "99999", paid: "0", due: "99999" },
];
const now = "2026-01-02";
const data: MatchData = {
  orders: [
    {
      id: "o",
      request_id: "pr",
      vendor_id: "v",
      po_number: "PO1",
      amount_paise: 10000,
    },
  ],
  lines: [
    {
      id: "l",
      request_id: "pr",
      description: "Steel",
      unit: "kg",
      quantity: 2.5,
    },
  ],
  links: [
    { id: "e1", order_id: "o", receipt_id: "r", line_id: "l", bill_id: null },
    { id: "e2", order_id: "o", receipt_id: null, line_id: null, bill_id: "b" },
  ],
  receipts: [
    {
      id: "r",
      quantity: 2.5,
      item_id: "i",
      reference: "GRN1",
      created_at: now,
    },
  ],
  bills: [
    {
      id: "b",
      bill_number: "INV1",
      vendor_id: "v",
      taxable_paise: 10000,
      status: "APPROVED",
    },
  ],
  items: [{ id: "i", unit: "kg", name: "Steel" }],
};
describe("forecasting", () => {
  it("uses cost-loaded working days and actual postings only through the reporting date", () => {
    const f = earnedValue(base, current, [], now, heads, posted, 150000)!;
    expect(f).toMatchObject({
      budget: 100000,
      pv: 80000,
      ev: 40000,
      cost: 50000,
      cpi: 0.8,
      spi: 0.5,
      eac: 125000,
      remaining: 75000,
      profit: 25000,
      paid: 10000,
      due: 30000,
    });
    expect(f.points.at(-1)).toMatchObject({
      earned: null,
      actual: null,
      planned: 100000,
    });
    expect(f.points[0].actual).toBe(0);
    expect(
      renderToStaticMarkup(
        createElement(Chart, { today: now, money: true, points: f.points }),
      ),
    ).toContain("Financial S-curve");
    expect(
      renderToStaticMarkup(
        createElement(Cash, { today: now, finish: "2026-01-04", values: f }),
      ),
    ).toContain("Peak funding gap");
  });
  it("withholds unusable ratios and balances rounding on unallocated budgets", () => {
    const f = earnedValue(base, tasks, [], "2025-12-31", heads, [], null)!;
    expect(f).toMatchObject({
      spi: null,
      cpi: null,
      eac: null,
      profit: null,
      margin: null,
    });
    expect(earnedValue(base, tasks, [], now, [], [], null)).toBeNull();
    const plan = costPlan(base, [{ id: "x", tasks: [], amount: "101" }])!;
    expect(plan.shared).toBe(101);
    expect([...plan.weights.values()]).toEqual([51, 50]);
  });
  it("reconciles later cash buckets and excludes earlier payments", () => {
    const periods = cashFlow(
      "2026-01-01",
      "2026-06-30",
      100003,
      100,
      150001,
      45,
    );
    expect(periods[0].incoming).toBe(0);
    expect(periods.at(-1)?.net).toBe(49898);
    expect(periods.reduce((n, w) => n + w.out, 0)).toBe(100103);
  });
  it("requires every line and an approved matching bill", () => {
    expect(reconcile(data.orders[0], data).flags).toEqual([]);
    expect(
      reconcile(data.orders[0], {
        ...data,
        receipts: [],
        bills: [
          {
            ...data.bills[0],
            status: "PENDING_APPROVAL",
            taxable_paise: 10100,
          },
        ],
      }).flags,
    ).toEqual(["Delivery short", "Approval pending", "Over billed"]);
    expect(
      renderToStaticMarkup(createElement(Matching, { project: "p", data })),
    ).toContain("Matched");
  });
});
describe("project intelligence", () => {
  it("uses decided inspections and delivery evidence only", () => {
    const scopes = tasks.map((t) => ({
      task_id: t.id,
      contractor_id: "co",
      head_id: "h",
      uom: "m",
      planned_qty: 50,
    }));
    const complete = { ...tasks[0], actual_finish: now, status: "completed" };
    const result = scores(
      scopes,
      [complete, tasks[1]],
      ["verified", "pending", "rejected"].map((decision) => ({
        task_id: "a",
        decision,
        quantity: 10,
      })),
      "2026-01-08",
    );
    expect(result[0]).toMatchObject({
      due: 2,
      delivered: 1,
      passed: 1,
      failed: 1,
      decisions: 2,
      score: 50,
    });
    expect(scores(scopes, tasks, [], now)[0].score).toBeNull();
  });
  it("detects delay, inconsistent reporting, and future stock deficits", () => {
    const plan = materialPlan(
      [
        {
          id: "r",
          task_id: "a",
          item_id: "i",
          quantity: 30,
          needed_on: "2026-01-08",
        },
      ],
      [{ id: "i", name: "Steel", sku: "steel", unit: "kg", balance: 15 }],
      [],
      tasks,
    );
    expect(stockGaps(plan, now)[0]).toMatchObject({ shortage: 15, lead: 6 });
    const risks = detectRisks(
      monitor(tasks, [], now, daily),
      now,
      daily,
      "2026-01-03",
      { report: 25, official: 10, reportedOn: now },
      plan,
    );
    expect(risks.map((r) => r.title)).toEqual(
      expect.arrayContaining([
        "Handover at risk",
        "Progress discrepancy",
        "Shortage · Steel",
        "a · Delay risk",
      ]),
    );
  });
  it("classifies natural language locally and limits answers to authorised facts", () => {
    const prompts = {
      "What is delaying handover?": "schedule",
      "How far behind plan is progress?": "progress",
      "What is our CPI and SPI?": "costs",
      "Will we make a profit?": "profit",
      "What payments are due?": "cash",
      "Which materials will run out?": "inventory",
      "Which contractor has the lowest score?": "contractors",
      "Which purchase orders do not match?": "orders",
      "Summarise the latest weekly report": "reports",
      "What is the cost performance index?": "costs",
      "When will we finish?": "schedule",
    };
    for (const [question, topic] of Object.entries(prompts))
      expect(classify(question), question).toBe(topic);
    expect(answer("budget versus actual costs", {})).toMatch(/authorised/);
    expect(answer("write an invoice for me", {})).not.toContain("Saved");
    expect(answer("Tell me a joke", { costs: "private" })).not.toContain(
      "private",
    );
  });
  it("validates offline precision, identity and dates", () => {
    const uuid = "7fcde7e9-09fb-48d4-848a-77fa44ee6050";
    const row = {
      projectId: uuid,
      offlineId: uuid,
      user: uuid,
      company: uuid,
      skilled: "1",
      unskilled: "2",
      concrete: "1.55",
      steel: "0",
      incidents: "0",
      weather: "CLEAR",
      reportDate: "2025-12-01",
      summary: "Tiles installed",
    };
    expect(mobileInput.safeParse(row).success).toBe(true);
    for (const override of [
      { steel: 1.001 },
      { user: "other" },
      { reportDate: "2099-01-01" },
      { skilled: -1 },
    ])
      expect(mobileInput.safeParse({ ...row, ...override }).success).toBe(
        false,
      );
  });
});
