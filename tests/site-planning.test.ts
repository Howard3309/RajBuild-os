import { describe, it, expect } from "vitest";
import { workbook, pdf } from "@/lib/report-files";
import { PDFDocument } from "pdf-lib";
import ExcelJS from "exceljs";
import { weeks, productivity, materialPlan } from "@/lib/site-planning";
const tasks = [
  {
    id: "task",
    title: "Slab",
    status: "in_progress",
    progress_pct: 50,
    parent_task_id: null,
    start_date: "2026-12-29",
    end_date: "2027-01-06",
  },
];
describe("site planning", () => {
  it("uses four nonoverlapping weeks, calendar holidays and real resource hours", () => {
    const w = weeks(
      "2026-12-28",
      { weekdays: [1, 2, 3, 4, 5], holidays: ["2027-01-01"] },
      [
        {
          id: "b",
          task_id: "task",
          worker_id: "w",
          equipment_id: null,
          work_date: "2027-01-04",
          hours: 4,
          actual_hours: null,
        },
      ],
      tasks,
    );
    expect(w.map((x) => x.days)).toEqual([4, 5, 5, 5]);
    expect(w.map((x) => x.open.length)).toEqual([1, 1, 0, 0]);
    expect(w.map((x) => x.labour)).toEqual([0, 4, 0, 0]);
    expect(productivity(7, 4)).toBe(1.75);
    expect(productivity(7, 0)).toBeNull();
  });
  it("uses stock once across requirements and compares actual with earned quantities", () => {
    const plan = materialPlan(
      [
        {
          id: "a",
          item_id: "i",
          task_id: "task",
          quantity: 100,
          needed_on: "2027-01-02",
        },
        {
          id: "b",
          item_id: "i",
          task_id: "other",
          quantity: 50,
          needed_on: "2027-01-03",
        },
      ],
      [{ id: "i", name: "Steel", sku: "S1", balance: 60, unit: "kg" }],
      [{ task_id: "task", item_id: "i", quantity: -55 }],
      tasks,
    );
    expect(plan[0]).toMatchObject({ need: 45, variance: 5, shortage: 0 });
    expect(plan[1].shortage).toBe(35);
  });
  it("opens generated multi-page PDFs and Excel workbooks and keeps input strings literal", async () => {
    const report = {
      name: "Tower A",
      day: "2026-12-28",
      sections: [
        {
          name: "Verified output",
          headers: ["Activity", "Quantity"],
          rows: Array.from({ length: 80 }, () => ["=1+1", 3.25]),
        },
      ],
    };
    expect(
      (await PDFDocument.load(await pdf(report))).getPageCount(),
    ).toBeGreaterThan(1);
    const x = new ExcelJS.Workbook();
    await x.xlsx.load((await workbook(report)).buffer as ArrayBuffer);
    expect(x.worksheets[0].getCell("A4").value).toBe("=1+1");
    expect(x.worksheets[0].getCell("B4").value).toBe(3.25);
  });
});
