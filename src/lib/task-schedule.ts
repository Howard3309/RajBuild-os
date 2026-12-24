import { dayOf, isoDay } from "@/lib/schedule";

export type ScheduledTask = {
  id: string;
  start_date: string;
  end_date: string;
};

export type TaskDependency = {
  task_id: string;
  depends_on_task_id: string;
};

export type ScheduleChange = {
  task_id: string;
  old_start: string;
  old_end: string;
  new_start: string;
  new_end: string;
};

export type ScheduleProposalResult =
  | { ok: true; changes: ScheduleChange[] }
  | { ok: false; error: string };

export function calculateScheduleProposal(
  tasks: ScheduledTask[],
  dependencies: TaskDependency[],
  sourceTaskId: string,
  proposedFinish: string,
): ScheduleProposalResult {
  const taskById = new Map(tasks.map((task) => [task.id, task]));
  const source = taskById.get(sourceTaskId);
  if (!source) return { ok: false, error: "The task is no longer available." };
  if (!Number.isFinite(dayOf(proposedFinish))) return { ok: false, error: "Choose a valid finish date." };
  if (dayOf(proposedFinish) < dayOf(source.start_date)) {
    return { ok: false, error: "Finish date cannot be before the task starts." };
  }
  if (taskById.size !== tasks.length) return { ok: false, error: "Task schedule contains duplicate tasks." };

  const predecessors = new Map<string, string[]>();
  const successors = new Map<string, string[]>();
  const indegree = new Map(tasks.map((task) => [task.id, 0]));
  for (const dependency of dependencies) {
    if (!taskById.has(dependency.task_id) || !taskById.has(dependency.depends_on_task_id)
      || dependency.task_id === dependency.depends_on_task_id) {
      return { ok: false, error: "Task dependencies are invalid." };
    }
    const required = predecessors.get(dependency.task_id) ?? [];
    required.push(dependency.depends_on_task_id);
    predecessors.set(dependency.task_id, required);
    const next = successors.get(dependency.depends_on_task_id) ?? [];
    next.push(dependency.task_id);
    successors.set(dependency.depends_on_task_id, next);
    indegree.set(dependency.task_id, (indegree.get(dependency.task_id) ?? 0) + 1);
  }

  const ready = tasks.filter((task) => indegree.get(task.id) === 0).map((task) => task.id);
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
  if (order.length !== tasks.length) return { ok: false, error: "Task dependencies contain a cycle." };

  const dates = new Map(tasks.map((task) => [task.id, { start: task.start_date, end: task.end_date }]));
  dates.set(source.id, { start: source.start_date, end: proposedFinish });
  for (const taskId of order) {
    const task = taskById.get(taskId)!;
    const current = dates.get(taskId)!;
    const requiredStart = Math.max(
      dayOf(task.start_date),
      ...(predecessors.get(taskId) ?? []).map((predecessorId) => dayOf(dates.get(predecessorId)!.end) + 1),
    );
    if (taskId === sourceTaskId) {
      if (requiredStart > dayOf(current.start)) {
        return { ok: false, error: "The revised finish conflicts with an upstream dependency." };
      }
      continue;
    }
    if (requiredStart > dayOf(current.start)) {
      const shift = requiredStart - dayOf(current.start);
      dates.set(taskId, {
        start: isoDay(dayOf(current.start) + shift),
        end: isoDay(dayOf(current.end) + shift),
      });
    }
  }

  const changes = tasks.flatMap((task) => {
    const next = dates.get(task.id)!;
    return next.start === task.start_date && next.end === task.end_date ? [] : [{
      task_id: task.id,
      old_start: task.start_date,
      old_end: task.end_date,
      new_start: next.start,
      new_end: next.end,
    }];
  });
  if (changes.length === 0) return { ok: false, error: "There are no schedule changes to propose." };
  return { ok: true, changes };
}

export function parseScheduleChanges(value: unknown): ScheduleChange[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item): ScheduleChange[] => {
    if (!item || typeof item !== "object") return [];
    const row = item as Record<string, unknown>;
    const { task_id, old_start, old_end, new_start, new_end } = row;
    if (typeof task_id !== "string" || typeof old_start !== "string" || typeof old_end !== "string"
      || typeof new_start !== "string" || typeof new_end !== "string"
      || ![old_start, old_end, new_start, new_end].every((date) => Number.isFinite(dayOf(date)))) return [];
    return [{ task_id, old_start, old_end, new_start, new_end }];
  });
}
