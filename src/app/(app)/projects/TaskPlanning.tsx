"use client";

import { useState, useActionState } from "react";
import type { Calendar } from "@/lib/work-calendar";
import { Gantt } from "@/components/Gantt";
import { dayOf, isOverdue } from "@/lib/schedule";
import { calculateScheduleProposal, type ScheduleChange, type ScheduleMode, type ScheduledTask, type TaskDependency } from "@/lib/task-schedule";
import {
  addTaskDependency, correctTaskDates, deleteProjectTask, removeTaskDependency, setTaskMilestone, createProjectTask, decideScheduleProposal, submitScheduleProposal, updateProjectTask,
  type TaskActionState,
} from "./task-actions";

const input = "w-full rounded-md border border-line bg-white px-3 py-2 text-sm focus:border-navy-700";
const label = "mb-1 block text-sm font-medium text-ink";

export type ProjectTask = ScheduledTask & {
  measured?: boolean;
  parent_task_id: string | null;
  title: string;
  description: string | null;
  owner_user_id: string;
  milestone_id: string | null;
  status: string;
  progress_pct: number;
};

export type TaskProposal = {
  id: string;
  source_task_id: string;
  submitted_by: string;
  proposed_finish: string;
  reason: string;
  mode: string;
  changes: ScheduleChange[];
  status: string;
  decision_notes: string | null;
};

function ActionResult({ state }: { state: TaskActionState }) {
  return <div aria-live="polite">
    {state?.error && <p role="alert" className="rounded-md bg-crit-bg px-3 py-2 text-sm text-crit">{state.error}</p>}
    {state?.ok && <p className="rounded-md bg-ok-bg px-3 py-2 text-sm text-ok">{state.message}</p>}
  </div>;
}

function TaskCreateForm({ projectId, tasks, members }: {
  projectId: string;
  tasks: ProjectTask[];
  members: { id: string; name: string; email: string }[];
}) {
  const [state, action, pending] = useActionState<TaskActionState, FormData>(createProjectTask, undefined);
  const parents = tasks.filter((task) => task.parent_task_id === null && !task.measured);
  return <form action={action} className="grid gap-3 p-5 sm:grid-cols-2">
    <input type="hidden" name="projectId" value={projectId} />
    <label className={label}>Task title
      <input name="title" required minLength={2} maxLength={160} className={input} />
    </label>
    <label className={label}>Parent task
      <select name="parentTaskId" className={input} defaultValue="">
        <option value="">Top-level task</option>
        {parents.map((task) => <option key={task.id} value={task.id}>{task.title}</option>)}
      </select>
    </label>
    <label className={label}>Owner
      <select name="ownerUserId" className={input} required defaultValue="">
        <option value="" disabled>Select employee</option>
        {members.map((member) => <option key={member.id} value={member.id}>{member.name || member.email}</option>)}
      </select>
    </label>
    <label className={label}>Start date<input name="startDate" type="date" required className={input} /></label>
    <label className={label}>Finish date<input name="endDate" type="date" required className={input} /></label>
    <label className={label+" sm:col-span-2"}>Description
      <textarea name="description" maxLength={2000} rows={2} className={input} />
    </label>
    <div className="sm:col-span-2">
      <button disabled={pending || members.length === 0} className="rounded-md bg-navy-900 px-4 py-2 text-sm font-semibold text-white disabled:opacity-60">
        {pending ? "Adding..." : "Add task"}
      </button>
      {members.length === 0 && <p className="mt-2 text-sm text-warn">Add an active company member before assigning a task.</p>}
    </div>
    <div className="sm:col-span-2"><ActionResult state={state} /></div>
  </form>;
}

function TaskEditForm({ task, projectId, members, hasChildren }: {
  task: ProjectTask;
  projectId: string;
  members: { id: string; name: string; email: string }[];
  hasChildren: boolean;
}) {
  const [state, action, pending] = useActionState<TaskActionState, FormData>(updateProjectTask, undefined);
  return <form action={action} className="grid gap-3 p-4 sm:grid-cols-3">
    <input type="hidden" name="projectId" value={projectId} />
    <input type="hidden" name="taskId" value={task.id} />
    <label className={label}>Title<input name="title" required defaultValue={task.title} className={input} /></label>
    <label className={label}>Owner
      <select name="ownerUserId" className={input} defaultValue={task.owner_user_id}>
        {members.map((member) => <option key={member.id} value={member.id}>{member.name || member.email}</option>)}
      </select>
    </label>
    {hasChildren || task.measured ? <>
      <input type="hidden" name="status" value={task.status} />
      <input type="hidden" name="progress" value={task.progress_pct} />
      <div><span className={label}>Status</span><p className="py-2 text-sm capitalize">{task.status.replaceAll("_", " ")} · {task.progress_pct}% {task.measured?"verified by inspection":"rolled up"}</p></div>
    </> : <>
      <label className={label}>Status
        <select name="status" className={input} defaultValue={task.status}>
          <option value="planned">Planned</option><option value="in_progress">In progress</option>
          <option value="blocked">Blocked</option><option value="completed">Completed</option>
        </select>
      </label>
      <label className={label}>Progress (%)
        <input name="progress" type="number" min="0" max="100" required defaultValue={task.progress_pct} className={input} />
      </label>
    </>}
    <label className={label+" sm:col-span-3"}>Description
      <textarea name="description" maxLength={2000} rows={2} defaultValue={task.description ?? ""} className={input} />
    </label>
    <div className="sm:col-span-3 flex flex-wrap items-center gap-3">
      <button disabled={pending} className="rounded-md bg-navy-900 px-4 py-2 text-sm font-semibold text-white disabled:opacity-60">{pending ? "Saving..." : "Save task"}</button>
      <ActionResult state={state} />
    </div>
  </form>;
}

function DependencyForm({ projectId, tasks, dependencies }: {
  projectId: string;
  tasks: ProjectTask[];
  dependencies: TaskDependency[];
}) {
  const [state, action, pending] = useActionState<TaskActionState, FormData>(addTaskDependency, undefined);
  const [taskId, setTaskId] = useState("");
  const existing = new Set(dependencies.map((dependency) => `${dependency.task_id}:${dependency.depends_on_task_id}`));
  const predecessors = tasks.filter((task) => task.id !== taskId && !existing.has(`${taskId}:${task.id}`));
  return <form action={action} className="grid gap-3 border-t border-line p-5 sm:grid-cols-3">
    <input type="hidden" name="projectId" value={projectId} />
    <label className={label}>Task
      <select name="taskId" required className={input} value={taskId} onChange={(event) => setTaskId(event.target.value)}>
        <option value="">Select task</option>{tasks.map((task) => <option key={task.id} value={task.id}>{task.title}</option>)}
      </select>
    </label>
    <label className={label}>Predecessor
      <select name="predecessorId" required className={input} defaultValue="">
        <option value="">Select predecessor</option>
        {predecessors.map((task) => <option key={task.id} value={task.id}>{task.title}</option>)}
      </select>
    </label>
    <label className={label}>Relationship<select name="linkType" className={input}>
      <option value="FS">Finish → Start</option><option value="SS">Start → Start</option>
      <option value="FF">Finish → Finish</option><option value="SF">Start → Finish</option>
    </select></label>
    <label className={label}>Lag (working days)<input className={input} type="number" min="0" max="365" defaultValue="0" name="lag"/></label>
    <div className="flex items-end gap-3">
      <button disabled={pending || tasks.length < 2} className="rounded-md bg-navy-900 px-4 py-2 text-sm font-semibold text-white disabled:opacity-60">      {pending ? "Adding..." : "Add dependency"}</button>
      <ActionResult state={state} />
    </div>
  </form>;
}

type Action = (prev: TaskActionState, form: FormData) => Promise<TaskActionState>;

function SmallForm({ action, projectId, children, className = "flex flex-wrap items-end gap-3 px-4 pb-3" }:
  { action: Action; projectId: string; children: React.ReactNode; className?: string }) {
  const [state, submit, pending] = useActionState<TaskActionState, FormData>(action, undefined);
  return <form action={submit}>
    <input type="hidden" name="projectId" value={projectId} />
    <fieldset disabled={pending} className={className}>{children}</fieldset>
    <div className="px-4"><ActionResult state={state} /></div>
  </form>;
}

const smallButton = "rounded-md border border-line px-3 py-2 text-sm font-semibold text-ink";

function ChangePreview({ changes, tasks }: { changes: ScheduleChange[]; tasks: ProjectTask[] }) {
  const names = new Map(tasks.map((task) => [task.id, task.title]));
  const duration = (start: string, end: string) => dayOf(end) - dayOf(start) + 1;
  return <div className="overflow-x-auto rounded border border-line">
    <table className="w-full min-w-[650px] text-left text-xs">
      <thead className="bg-surface text-ink-soft"><tr>
        {["Task", "Before", "Proposed", "Duration (days)"].map((heading) => <th key={heading} className="px-3 py-2">{heading}</th>)}
      </tr></thead>
      <tbody className="divide-y divide-line">{changes.map((change) =>
        <tr key={change.task_id}>
          <td className="px-3 py-2 font-medium">{names.get(change.task_id) ?? "Task"}</td>
          <td className="px-3 py-2">{change.old_start} – {change.old_end}</td>
          <td className="px-3 py-2">{change.new_start} – {change.new_end}</td>
          <td className="px-3 py-2">{duration(change.old_start, change.old_end)} → {duration(change.new_start, change.new_end)}</td>
        </tr>)}
      </tbody>
    </table>
  </div>;
}

function ScheduleProposalForm({ calendar, task, tasks, dependencies, projectId, today }: {
  task: ProjectTask;
  tasks: ProjectTask[];
  dependencies: TaskDependency[];
  projectId: string;
  calendar?:Calendar;
  today: string;
}) {
  const [state, action, pending] = useActionState<TaskActionState, FormData>(submitScheduleProposal, undefined);
  const overdue = isOverdue({
    id: task.id, name: task.title, start: task.start_date, end: task.end_date,
    status: task.status, progress: task.progress_pct,
  }, today);
  const [finish, setFinish] = useState(overdue ? today : task.end_date);
  const [mode, setMode] = useState<ScheduleMode>("shift");
  const preview = calculateScheduleProposal(tasks, dependencies, task.id, finish, mode,calendar);
  return <details className="border-t border-line">
    <summary className="cursor-pointer px-4 py-3 text-sm font-medium text-navy-700">
      {overdue ? "Overdue - propose revised finish" : "Propose revised finish"}
    </summary>
    <form action={action} className="space-y-3 px-4 pb-4">
      <input type="hidden" name="projectId" value={projectId} />
      <input type="hidden" name="taskId" value={task.id} />
      <label className={label}>Proposed finish date
        <input name="proposedFinish" type="date" required min={task.start_date} value={finish}
          onChange={(event) => setFinish(event.target.value)} className={input} />
      </label>
      <label className={label}>Method
        <select name="mode" value={mode} onChange={(event) => setMode(event.target.value as ScheduleMode)} className={input}>
          <option value="shift">Shift later tasks (keep durations)</option>
          <option value="compress">Compress later tasks (try to hold the finish)</option>
        </select>
      </label>
      <label className={label}>Reason
        <textarea name="reason" required minLength={4} maxLength={500} rows={2}
          placeholder="Explain the delay or revised estimate" className={input} />
      </label>
      {preview.ok ? <>
        <p className="rounded-md bg-surface px-3 py-2 text-sm">
          Project finish: <strong>{preview.finishBefore}</strong> → <strong>{preview.finishAfter}</strong>
        </p>
        <ChangePreview changes={preview.changes} tasks={tasks} />
      </>
        : <p role="status" className="text-sm text-warn">{preview.error}</p>}
      <button disabled={pending || !preview.ok} className="rounded-md bg-navy-900 px-4 py-2 text-sm font-semibold text-white disabled:opacity-60">
        {pending ? "Submitting..." : "Submit for owner approval"}
      </button>
      <ActionResult state={state} />
    </form>
  </details>;
}

function ProposalDecisionForm({ proposal, projectId }: { proposal: TaskProposal; projectId: string }) {
  const [state, action, pending] = useActionState<TaskActionState, FormData>(decideScheduleProposal, undefined);
  return <form action={action} className="mt-3 space-y-2">
    <input type="hidden" name="projectId" value={projectId} />
    <input type="hidden" name="proposalId" value={proposal.id} />
    <label className={label}>Decision note
      <input name="notes" maxLength={500} className={input} />
    </label>
    <div className="flex flex-wrap gap-2">
      <button name="decision" value="approved" disabled={pending} className="rounded-md bg-ok px-3 py-2 text-sm font-semibold text-white disabled:opacity-60">Approve dates</button>
      <button name="decision" value="rejected" disabled={pending} className="rounded-md border border-line px-3 py-2 text-sm font-semibold text-ink disabled:opacity-60">Reject</button>
    </div>
    <ActionResult state={state} />
  </form>;
}

export function TaskPlanning({ calendar, projectId, tasks, dependencies, proposals, members, today, canManage, canUpdate, canPropose, isOwner, milestones }: {
  projectId: string;
  tasks: ProjectTask[];
  dependencies: TaskDependency[];
  proposals: TaskProposal[];
  members: { id: string; name: string; email: string }[];
  calendar?:Calendar;
  today: string;
  canManage: boolean;
  canUpdate: boolean;
  canPropose: boolean;
  isOwner: boolean;
  milestones: { id: string; name: string }[];
}) {
  const childCounts = new Map<string, number>();
  for (const task of tasks) if (task.parent_task_id) childCounts.set(task.parent_task_id, (childCounts.get(task.parent_task_id) ?? 0) + 1);
  const taskNames = new Map(tasks.map((task) => [task.id, task.title]));
  const orderedTasks = tasks.filter((task) => task.parent_task_id === null).flatMap((parent) => [
    parent,
    ...tasks.filter((task) => task.parent_task_id === parent.id),
  ]);
  const pendingProposals = proposals.filter((proposal) => proposal.status === "pending");
  const taskRows = orderedTasks.map((task) => ({
    id: task.id,
    name: `${task.parent_task_id ? "Subtask: " : ""}${task.title}`,
    start: task.start_date,
    end: task.end_date,
    progress: task.progress_pct,
    status: task.status,
  }));

  return <section className="mt-6 space-y-6">
    <Gantt title="Task and subtask schedule" today={today} rows={taskRows} />
    <section className="rounded-lg border border-line bg-white">
      <header className="px-5 py-4">
        <h2 className="font-semibold">Tasks and subtasks</h2>
        <p className="mt-1 text-sm text-ink-soft">Parent progress is weighted by each subtask&apos;s calendar duration. Schedule changes require company-owner approval.</p>
      </header>
      {canManage && <TaskCreateForm projectId={projectId} tasks={tasks} members={members} />}
      {tasks.length === 0 ? <p className="px-5 py-6 text-sm text-ink-soft">No tasks yet.</p> : <ul className="divide-y divide-line">
        {orderedTasks.map((task) => {
          const hasChildren = (childCounts.get(task.id) ?? 0) > 0;
          const predecessorNames = dependencies.filter((dependency) => dependency.task_id === task.id)
            .map((dependency) => (taskNames.get(dependency.depends_on_task_id) ?? "Task")+" · "+(dependency.link_type??"FS")+" +"+(dependency.lag_days??0)+"d");
          return <li key={task.id} className={task.parent_task_id ? "bg-surface/50" : ""}>
            <div className={`flex flex-wrap items-start justify-between gap-3 px-5 py-3 ${task.parent_task_id ? "pl-10" : ""}`}>
              <div>
                <p className="font-semibold text-ink">{task.parent_task_id ? "Subtask: " : ""}{task.title}</p>
                {task.measured&&<a className="text-sm font-semibold text-navy-700 underline" href={`/projects/${projectId}/site?tab=measure`}>Progress from inspected quantities →</a>}
                <p className="text-xs text-ink-soft">
                  {members.find((member) => member.id === task.owner_user_id)?.name
                    || members.find((member) => member.id === task.owner_user_id)?.email
                    || "Assigned member"} · {task.start_date} – {task.end_date}
                  {predecessorNames.length > 0 && ` · Links ${predecessorNames.join(", ")}`}
                </p>
              </div>
              <p className="text-sm capitalize text-ink-soft">{task.status.replaceAll("_", " ")} · {task.progress_pct}%</p>
            </div>
            {canUpdate && <details className="border-t border-line">
              <summary className="cursor-pointer px-5 py-2 text-sm text-navy-700">Edit task</summary>
              <TaskEditForm task={task} projectId={projectId} members={members} hasChildren={hasChildren} />
            </details>}
            {canManage && <details className="border-t border-line">
              <summary className="cursor-pointer px-5 py-2 text-sm text-navy-700">Milestone, dates and delete</summary>
              <SmallForm key={task.milestone_id} action={setTaskMilestone} projectId={projectId}>
                <input type="hidden" name="taskId" value={task.id} />
                <label className={label}>Counts toward milestone
                  <select name="milestoneId" defaultValue={task.milestone_id ?? ""} className={input}>
                    <option value="">None</option>{milestones.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
                  </select>
                </label>
                <button className={smallButton}>Save link</button>
              </SmallForm>
              {isOwner && !hasChildren && <SmallForm key={task.start_date + task.end_date} action={correctTaskDates} projectId={projectId}>
                <input type="hidden" name="taskId" value={task.id} />
                <label className={label}>Correct start<input type="date" name="startDate" required defaultValue={task.start_date} className={input} /></label>
                <label className={label}>Correct finish<input type="date" name="endDate" required defaultValue={task.end_date} className={input} /></label>
                <button className={smallButton}>Fix dates</button>
              </SmallForm>}
              {!task.measured&&<SmallForm action={deleteProjectTask} projectId={projectId}>
                <input type="hidden" name="taskId" value={task.id} />
                <button className="text-sm font-semibold text-crit underline" onClick={(event) => {
                  if (!confirm(`Delete ${task.title}${hasChildren ? " and its subtasks" : ""}?`)) event.preventDefault();
                }}>Delete task</button>
              </SmallForm>}
            </details>}
            {canPropose && !hasChildren && task.status !== "completed" && <ScheduleProposalForm calendar={calendar}
              task={task} tasks={tasks} dependencies={dependencies} projectId={projectId} today={today} />}
          </li>;
        })}
      </ul>}
      {canManage && dependencies.map((d) => <SmallForm key={d.task_id + d.depends_on_task_id} action={removeTaskDependency}
        projectId={projectId} className="flex justify-between gap-3 border-t border-line px-5 py-2 text-sm">
        <input type="hidden" name="taskId" value={d.task_id} />
        <input type="hidden" name="predecessorId" value={d.depends_on_task_id} />
        <span>{taskNames.get(d.depends_on_task_id)} → {taskNames.get(d.task_id)} · {d.link_type} +{d.lag_days}d</span>
        <button className="font-semibold text-crit underline">Remove</button>
      </SmallForm>)}
      {canManage && tasks.length > 1 && <DependencyForm projectId={projectId} tasks={tasks} dependencies={dependencies} />}
    </section>
    <section className="rounded-lg border border-line bg-white">
      <header className="px-5 py-4">
        <h2 className="font-semibold">Schedule approval</h2>
        <p className="mt-1 text-sm text-ink-soft">Approving applies every proposed task date together and records an audit entry.</p>
      </header>
      {proposals.length === 0 ? <p className="px-5 pb-5 text-sm text-ink-soft">No schedule proposals.</p> : <ul className="divide-y divide-line">
        {proposals.map((proposal) => <li key={proposal.id} className="space-y-3 px-5 py-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div><p className="font-medium">{taskNames.get(proposal.source_task_id) ?? "Task"} · finish {proposal.proposed_finish} · {proposal.mode}</p>
              <p className="text-sm text-ink-soft">{proposal.reason}</p></div>
            <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${proposal.status === "pending" ? "bg-warn-bg text-warn" : proposal.status === "approved" ? "bg-ok-bg text-ok" : "bg-surface text-ink-soft"}`}>
              {proposal.status}
            </span>
          </div>
          <ChangePreview changes={proposal.changes} tasks={tasks} />
          {proposal.decision_notes && <p className="text-sm text-ink-soft">Decision note: {proposal.decision_notes}</p>}
          {isOwner && proposal.status === "pending" && <ProposalDecisionForm proposal={proposal} projectId={projectId} />}
        </li>)}
      </ul>}
      {pendingProposals.length > 0 && !isOwner && <p className="border-t border-line px-5 py-3 text-xs text-ink-faint">Pending proposals can only be approved or rejected by a company owner.</p>}
    </section>
  </section>;
}
