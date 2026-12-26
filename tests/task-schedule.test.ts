import { describe, expect, it } from "vitest";
import { calculateScheduleProposal, parseScheduleChanges } from "@/lib/task-schedule";

const tasks = [
  { id: "a", start_date: "2027-01-01", end_date: "2027-01-10" },
  { id: "b", start_date: "2027-01-11", end_date: "2027-01-30" },
  { id: "c", start_date: "2027-01-31", end_date: "2027-02-09" },
];
const dependencies = [
  { task_id: "b", depends_on_task_id: "a" },
  { task_id: "c", depends_on_task_id: "b" },
];

describe("schedule proposals", () => {
  it("shifts dependent tasks by the delay while preserving their durations", () => {
    const result = calculateScheduleProposal(tasks, dependencies, "a", "2027-01-14");
    expect(result).toEqual({
      ok: true,
      finishBefore: "2027-02-09",
      finishAfter: "2027-02-13",
      changes: [
        { task_id: "a", old_start: "2027-01-01", old_end: "2027-01-10", new_start: "2027-01-01", new_end: "2027-01-14" },
        { task_id: "b", old_start: "2027-01-11", old_end: "2027-01-30", new_start: "2027-01-15", new_end: "2027-02-03" },
        { task_id: "c", old_start: "2027-01-31", old_end: "2027-02-09", new_start: "2027-02-04", new_end: "2027-02-13" },
      ],
    });
  });

  it("uses float before moving a dependent task", () => {
    const result = calculateScheduleProposal([
      tasks[0],
      { ...tasks[1], start_date: "2027-01-20", end_date: "2027-02-08" },
    ], [dependencies[0]], "a", "2027-01-14");
    expect(result).toEqual({
      ok: true,
      finishBefore: "2027-02-08",
      finishAfter: "2027-02-08",
      changes: [{ task_id: "a", old_start: "2027-01-01", old_end: "2027-01-10", new_start: "2027-01-01", new_end: "2027-01-14" }],
    });
  });

  it("rejects cycles, impossible finish dates, and proposals without changes", () => {
    expect(calculateScheduleProposal(tasks, [
      ...dependencies,
      { task_id: "a", depends_on_task_id: "c" },
    ], "a", "2027-01-14")).toMatchObject({ ok: false, error: "Task dependencies contain a cycle." });
    expect(calculateScheduleProposal(tasks, dependencies, "a", "2026-12-31").ok).toBe(false);
    expect(calculateScheduleProposal(tasks, dependencies, "a", "2027-01-10").ok).toBe(false);
  });

  it("parses persisted preview rows and ignores malformed data", () => {
    const change = {
      task_id: "a", old_start: "2027-01-01", old_end: "2027-01-10",
      new_start: "2027-01-01", new_end: "2027-01-14",
    };
    expect(parseScheduleChanges([change, { task_id: "invalid" }])).toEqual([change]);
    expect(parseScheduleChanges(null)).toEqual([]);
  });
});

describe("subtasks and compression", () => {
  it("pushes work that depends on a parent when a subtask slips", () => {
    const result = calculateScheduleProposal([
      { id: "p", start_date: "2027-01-01", end_date: "2027-01-10" },
      { id: "s", parent_task_id: "p", start_date: "2027-01-01", end_date: "2027-01-10" },
      { id: "n", start_date: "2027-01-11", end_date: "2027-01-20" },
    ], [{ task_id: "n", depends_on_task_id: "p" }], "s", "2027-01-15");
    expect(result.ok && result.changes.map((c) => [c.task_id, c.new_start])).toEqual([["s", "2027-01-01"], ["n", "2027-01-16"]]);
  });
  it("compresses later tasks in proportion to hold the finish", () => {
    const result = calculateScheduleProposal(tasks, dependencies, "a", "2027-01-14", "compress");
    expect(result).toMatchObject({
      ok: true,
      finishBefore: "2027-02-09",
      finishAfter: "2027-02-09",
      changes: [
        { new_start: "2027-01-01", new_end: "2027-01-14" },
        { new_start: "2027-01-15", new_end: "2027-01-31" },
        { new_start: "2027-02-01", new_end: "2027-02-09" },
      ],
    });
  });

  it("uses unrelated project work as available float instead of compressing the chain", () => {
    const result = calculateScheduleProposal([
      ...tasks,
      { id: "unrelated", start_date: "2027-01-01", end_date: "2027-12-31" },
    ], dependencies, "a", "2027-01-14", "compress");
    expect(result).toMatchObject({
      ok: true,
      finishBefore: "2027-12-31",
      finishAfter: "2027-12-31",
      changes: [
        { task_id: "a", new_end: "2027-01-14" },
        { task_id: "b", new_start: "2027-01-15", new_end: "2027-02-03" },
        { task_id: "c", new_start: "2027-02-04", new_end: "2027-02-13" },
      ],
    });
  });

  it("rejects proposals that would overlap a dependent task already in progress or complete", () => {
    for (const status of ["in_progress", "completed"]) {
      const result = calculateScheduleProposal([
        tasks[0],
        { ...tasks[1], status },
      ], [dependencies[0]], "a", "2027-01-14", "compress");
      expect(result).toMatchObject({
        ok: false,
        error: "The delay conflicts with a dependent task that has already started or is complete.",
      });
    }
  });
});
