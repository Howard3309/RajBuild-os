import {
  workCalendar,
  separation,
  daily,
  type Calendar,
  type Edge,
} from "./work-calendar";
import { dayOf, isoDay } from "@/lib/schedule";

export type ScheduledTask = {
  id: string;
  start_date: string;
  end_date: string;
  parent_task_id?: string | null;
  status?: string;
  actual_start?: string | null;
};

export type ScheduleMode = "shift" | "compress";

export type TaskDependency = Edge;

export type ScheduleChange = {
  task_id: string;
  old_start: string;
  old_end: string;
  new_start: string;
  new_end: string;
};

export type ScheduleProposalResult =
  | {
      ok: true;
      changes: ScheduleChange[];
      finishBefore: string;
      finishAfter: string;
    }
  | { ok: false; error: string };

export function calculateScheduleProposal(
  tasks: ScheduledTask[],
  dependencies: TaskDependency[],
  sourceTaskId: string,
  proposedFinish: string,
  mode: ScheduleMode = "shift",
  calendar: Calendar = daily,
): ScheduleProposalResult {
  const cal = workCalendar(calendar);
  const taskById = new Map(tasks.map((task) => [task.id, task]));
  const source = taskById.get(sourceTaskId);
  if (!source) return { ok: false, error: "The task is no longer available." };
  if (source.status === "completed")
    return { ok: false, error: "This task is already completed." };
  if (tasks.some((task) => task.parent_task_id === sourceTaskId))
    return {
      ok: false,
      error: "Revise a subtask. Parent dates follow their subtasks.",
    };
  if (!Number.isFinite(dayOf(proposedFinish)))
    return { ok: false, error: "Choose a valid finish date." };
  if (dayOf(proposedFinish) < dayOf(source.start_date)) {
    return {
      ok: false,
      error: "Finish date cannot be before the task starts.",
    };
  }
  if (taskById.size !== tasks.length)
    return { ok: false, error: "Task schedule contains duplicate tasks." };

  // Schedule leaf tasks only. A dependency on a parent applies to all its subtasks.
  const leavesOf = (id: string) => {
    const kids = tasks
      .filter((task) => task.parent_task_id === id)
      .map((task) => task.id);
    return kids.length ? kids : [id];
  };
  const parentIds = new Set(
    tasks.flatMap((task) => (task.parent_task_id ? [task.parent_task_id] : [])),
  );
  const leaves = tasks.filter((task) => !parentIds.has(task.id));
  const predecessors = new Map<string, Edge[]>();
  const successors = new Map<string, string[]>();
  const indegree = new Map(leaves.map((task) => [task.id, 0]));
  for (const dependency of dependencies) {
    if (
      !taskById.has(dependency.task_id) ||
      !taskById.has(dependency.depends_on_task_id) ||
      dependency.task_id === dependency.depends_on_task_id
    ) {
      return { ok: false, error: "Task dependencies are invalid." };
    }
    for (const id of leavesOf(dependency.task_id)) {
      for (const before of leavesOf(dependency.depends_on_task_id)) {
        predecessors.set(id, [
          ...(predecessors.get(id) ?? []),
          { ...dependency, depends_on_task_id: before },
        ]);
        successors.set(before, [...(successors.get(before) ?? []), id]);
        indegree.set(id, (indegree.get(id) ?? 0) + 1);
      }
    }
  }

  const ready = leaves
    .filter((task) => indegree.get(task.id) === 0)
    .map((task) => task.id);
  const order: string[] = [];
  for (let index = 0; index < ready.length; index += 1) {
    const id = ready[index];
    order.push(id);
    for (const next of successors.get(id) ?? []) {
      const nextDegree = (indegree.get(next) ?? 0) - 1;
      indegree.set(next, nextDegree);
      if (nextDegree === 0) ready.push(next);
    }
  }
  if (order.length !== leaves.length)
    return { ok: false, error: "Task dependencies contain a cycle." };

  const dates = new Map(
    leaves.map((task) => [
      task.id,
      { start: task.start_date, end: task.end_date },
    ]),
  );
  dates.set(source.id, { start: source.start_date, end: proposedFinish });
  const span = (task: ScheduledTask) =>
    cal.span(task.start_date, task.end_date);
  // Longest run of work from each task to the end of its chain, and which tasks follow the delayed one.
  const tail = new Map<string, number>();
  for (const id of [...order].reverse()) {
    const task = taskById.get(id)!;
    tail.set(
      id,
      Math.max(
        0,
        ...(successors.get(id) ?? []).map((next) => tail.get(next)!),
      ) + (task.status === "completed" ? 0 : span(task)),
    );
  }
  const downstream = new Set([sourceTaskId]);
  for (const id of order)
    if (downstream.has(id))
      for (const next of successors.get(id) ?? []) downstream.add(next);
  const deadline = Math.max(...leaves.map((task) => cal.end(task.end_date)));
  const required = (edge: Edge, duration: number) => {
    const prev = dates.get(edge.depends_on_task_id)!;
    return (
      cal.start(prev.start) +
      separation(edge, cal.span(prev.start, prev.end), duration)
    );
  };

  for (const taskId of order) {
    const task = taskById.get(taskId)!;
    const current = dates.get(taskId)!;
    if (task.status === "completed") continue;
    const earliest = Math.max(
      cal.start(task.start_date),
      ...(predecessors.get(taskId) ?? []).map((edge) =>
        required(edge, cal.span(current.start, current.end)),
      ),
    );
    const push = earliest - cal.start(current.start);
    if (taskId === sourceTaskId) {
      if (push > 0)
        return {
          ok: false,
          error: "The revised finish conflicts with an upstream dependency.",
        };
      continue;
    }
    if (push <= 0) continue;
    const started = task.status === "in_progress" || !!task.actual_start;
    const start = started ? cal.start(current.start) : earliest;
    let end = cal.end(current.end) + push;
    if (
      mode === "compress" &&
      downstream.has(taskId) &&
      earliest + tail.get(taskId)! - 1 > deadline
    ) {
      end = started
        ? Math.max(
            cal.end(current.end),
            Math.min(end, deadline - (tail.get(taskId)! - span(task))),
          )
        : start +
          Math.max(
            1,
            Math.floor(
              (Math.max(0, deadline - start + 1) * span(task)) /
                tail.get(taskId)!,
            ),
          ) -
          1;
    }
    // Compression must retain mandatory finish-to-finish/start-to-finish bounds.
    for (const edge of predecessors.get(taskId) ?? []) {
      if (edge.link_type?.endsWith("F")) end = Math.max(end, required(edge, 1));
    }
    dates.set(taskId, {
      start: started ? current.start : cal.date(start),
      end: cal.date(end),
    });
  }

  for (const task of leaves) {
    for (const predecessorId of predecessors.get(task.id) ?? []) {
      const d = dates.get(task.id)!;
      if (
        cal.start(d.start) < required(predecessorId, cal.span(d.start, d.end))
      ) {
        return {
          ok: false,
          error:
            "The delay conflicts with a dependent task that has already started or is complete.",
        };
      }
    }
  }

  const changes = leaves.flatMap((task) => {
    const next = dates.get(task.id)!;
    return next.start === task.start_date && next.end === task.end_date
      ? []
      : [
          {
            task_id: task.id,
            old_start: task.start_date,
            old_end: task.end_date,
            new_start: next.start,
            new_end: next.end,
          },
        ];
  });
  if (changes.length === 0)
    return { ok: false, error: "There are no schedule changes to propose." };
  const finishBefore = Math.max(...leaves.map((task) => dayOf(task.end_date)));
  const finishAfter = Math.max(
    ...leaves.map((task) => dayOf(dates.get(task.id)!.end)),
  );
  return {
    ok: true,
    changes,
    finishBefore: isoDay(finishBefore),
    finishAfter: isoDay(finishAfter),
  };
}

export function parseScheduleChanges(value: unknown): ScheduleChange[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item): ScheduleChange[] => {
    if (!item || typeof item !== "object") return [];
    const row = item as Record<string, unknown>;
    const { task_id, old_start, old_end, new_start, new_end } = row;
    if (
      typeof task_id !== "string" ||
      typeof old_start !== "string" ||
      typeof old_end !== "string" ||
      typeof new_start !== "string" ||
      typeof new_end !== "string" ||
      ![old_start, old_end, new_start, new_end].every((date) =>
        Number.isFinite(dayOf(date)),
      )
    )
      return [];
    return [{ task_id, old_start, old_end, new_start, new_end }];
  });
}
