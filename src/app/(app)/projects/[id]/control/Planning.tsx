import { useState } from "react";
import { DAY, date, minute, monday, wall } from "@/lib/control/schedule";
import {
  num,
  pp,
  weekStats,
  achievement,
  workWindows,
  elapsed,
  pretty,
  type Entry,
  type Commitment,
} from "@/lib/control/metrics";
import {
  type Core,
  Box,
  Grid,
  Stats,
  Pick,
  formClass,
  values,
  titleOf,
} from "./shared";
import { Pace, Reason, reasons } from "./Live";

const checks = [
  "Drawings approved",
  "Materials ready",
  "Crew assigned",
  "Equipment available",
  "Access & permits",
  "Inspections cleared",
];
function unresolved(events: Entry[]) {
  const closed = new Set(
    events.filter((e) => e.kind === "resolve").map((e) => e.related),
  );
  return events.filter(
    (e) =>
      ["action", "constraint", "recovery"].includes(e.kind) &&
      !closed.has(e.id),
  );
}
function locked(c: Core, day: string) {
  return c.data.events.some(
    (e) => e.kind === "freeze" && e.day === monday(day),
  );
}
function Readiness({ c, inventory }: { c: Core; inventory: boolean }) {
  const tomorrow = date(minute(c.today) + DAY);
  const todo = c.rows.filter(
    (r) =>
      !r.job.group &&
      (c.goals.some((g) => g.job === r.job.id && g.day === tomorrow) ||
        (r.begin < minute(tomorrow) + DAY && r.end > minute(tomorrow))) &&
      !c.runs.get(r.job.id)?.finished,
  );
  const blockers = unresolved(c.data.events).filter(
    (e) => e.kind === "constraint",
  );
  return (
    <Box
      title={"Tomorrow’s readiness · " + tomorrow}
      hint={
        "A supervisor confirms six checks. Open constraints, incomplete finish-to-start predecessors and unavailable resources also appear here. " +
        (inventory
          ? "Stock shortages are checked against recorded requirements."
          : "Confirm stock with the inventory manager.")
      }
    >
      {!todo.length && <p>No activities scheduled for tomorrow.</p>}
      {todo.map((r) => {
        const already = c.data.events.findLast(
          (e) =>
            e.kind === "ready" && e.activity === r.job.id && e.day === tomorrow,
        );
        const passed = already?.note.split("|") ?? [];
        const flags = [
          ...r.pre
            .filter(
              (l) =>
                l.type === "FS" && l.lag >= 0 && !c.runs.get(l.from)?.finished,
            )
            .map((l) => "Waiting for " + titleOf(c, l.from)),
          ...blockers
            .filter((e) => !e.activity || e.activity === r.job.id)
            .map((e) => e.note),
          ...c.data.resources
            .filter((o) => r.job.resources.includes(o.id) && !o.available)
            .map((o) => o.code + " unavailable"),
        ];
        if (c.data.shortages.includes(r.job.id))
          flags.push("Material shortage");
        if (!workWindows(c.data.plan, r.job, tomorrow).length)
          flags.push("Nonworking date");
        const missing = checks.filter((v) => !passed.includes(v));
        return (
          <details
            key={r.job.id + already?.id}
            className="border-b border-line py-2"
          >
            <summary>
              {r.job.title} ·{" "}
              {flags.length || missing.length ? (
                <span className="text-warn">
                  {missing.length} unchecked · {flags.length} blockers
                </span>
              ) : (
                <span className="text-ok">Ready</span>
              )}
            </summary>
            {flags.map((v, i) => (
              <p key={i} className="text-crit">
                {v}
              </p>
            ))}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void c.log("ready", {
                  activity: r.job.id,
                  day: tomorrow,
                  note:
                    new FormData(e.currentTarget).getAll("check").join("|") ||
                    "None confirmed",
                });
              }}
            >
              <fieldset
                disabled={!c.canLog || c.busy}
                className="my-3 grid gap-2 sm:grid-cols-2"
              >
                {checks.map((v) => (
                  <label key={v}>
                    <input
                      type="checkbox"
                      name="check"
                      value={v}
                      defaultChecked={passed.includes(v)}
                    />{" "}
                    {v}
                  </label>
                ))}
                {c.canLog && <button>Record checks</button>}
              </fieldset>
            </form>
          </details>
        );
      })}
    </Box>
  );
}
export function Daily({ c, inventory }: { c: Core; inventory: boolean }) {
  const [error, fail] = useState("");
  const day = c.day,
    goals = c.goals.filter((g) => g.day === day),
    frozen = locked(c, day);
  const previous = c.goals.filter(
    (g) =>
      g.day < day &&
      g.done < g.target &&
      !c.data.events.some((e) => e.kind === "plan" && e.related === g.id),
  );
  const tasks = c.rows.filter((r) => !r.job.group);
  async function commit(
    id: string,
    qty: number,
    lead: string,
    related?: string,
  ) {
    const job = tasks.find((r) => r.job.id === id)?.job;
    if (!job) return;
    const windows = workWindows(c.data.plan, job, day);
    if (!windows.length) {
      fail(
        "No working hours for this activity on " +
          day +
          ". Check shifts, holidays or availability.",
      );
      return;
    }
    fail("");
    return c.log("plan", {
      activity: id,
      qty: num(qty),
      day,
      windows,
      responsible: lead,
      related,
    });
  }
  const writable = c.data.manager && c.canLog && !frozen && day >= c.today;
  const noon = minute(day) + 720;
  const reviewed = goals.filter((g) => elapsed(g.slots, 0, 720) > 0);
  const hitNoon = reviewed.filter(
    (g) =>
      g.outputs
        .filter((e) => wall(e.recorded_at) < noon)
        .reduce((n, e) => n + Number(e.qty), 0) >=
      (g.target * elapsed(g.slots, 0, 720)) / g.total,
  );
  return (
    <>
      <Stats
        items={{
          Commitments: goals.length,
          "Daily achievement": achievement(goals),
          "Targets met": pp(
            goals.filter((g) => g.done >= g.target).length,
            goals.length,
          ),
          "On pace at 12 PM":
            c.now >= noon ? pp(hitNoon.length, reviewed.length) : "Pending",
        }}
      />
      <Box
        title={"Morning board · " + day + (frozen ? " · Frozen" : "")}
        hint="One commitment per activity and day. Saving again revises the target until freeze. Achievement averages each activity’s capped completion ratio."
      >
        {writable && (
          <form
            className={formClass + " mb-4"}
            onSubmit={async (e) => {
              e.preventDefault();
              const form = e.currentTarget,
                f = values(form);
              if (await commit(f.activity, Number(f.qty), f.responsible))
                form.reset();
            }}
          >
            <Pick rows={tasks} required />
            <label>
              Daily quantity
              <input name="qty" type="number" step=".001" min=".001" required />
            </label>
            <label>
              Responsible lead
              <input name="responsible" maxLength={120} required />
            </label>
            <button disabled={c.busy}>Commit quantity</button>
          </form>
        )}
        {error && (
          <p role="alert" className="note">
            {error}
          </p>
        )}
        <Grid
          headers={[
            "Activity",
            "Lead",
            "Target",
            "At noon / plan",
            "Achieved",
            "Left",
          ]}
          rows={goals.map((g) => {
            const done = g.outputs
              .filter((e) => wall(e.recorded_at) < noon)
              .reduce((n, e) => n + Number(e.qty), 0);
            return [
              titleOf(c, g.job),
              g.entry.responsible,
              g.target + " " + tasks.find((r) => r.job.id === g.job)?.job.unit,
              (c.now >= noon ? num(done) : "—") +
                " / " +
                num((g.target * elapsed(g.slots, 0, 720)) / g.total),
              pp(g.done, g.target),
              num(Math.max(0, g.target - g.done)),
            ];
          })}
        />
        <details className="mt-2">
          <summary>
            Unfinished commitments from earlier days · {previous.length}
          </summary>
          {previous.map((g) => (
            <div
              className="mb-2 flex flex-wrap items-center justify-between gap-2"
              key={g.id}
            >
              <span>
                {g.day} · {titleOf(c, g.job)} · {num(g.target - g.done)}{" "}
                outstanding
              </span>
              {writable && (
                <button
                  className="minor"
                  disabled={
                    c.busy ||
                    g.day >= c.today ||
                    goals.some((a) => a.job === g.job)
                  }
                  onClick={() =>
                    commit(g.job, g.target - g.done, g.entry.responsible, g.id)
                  }
                >
                  Carry to {day}
                </button>
              )}
            </div>
          ))}
          <p className="sub">
            Select a later open day without an existing target for that
            activity. Closed-day commitments keep their original result.
          </p>
        </details>
      </Box>
      <Pace goals={goals} c={c} />
      <Readiness c={c} inventory={inventory} />
    </>
  );
}

function Analysis({ c, start, end }: { c: Core; start: number; end: number }) {
  const reasonsInWindow = c.data.events.filter(
    (e) =>
      ["delay", "pause"].includes(e.kind) &&
      wall(e.recorded_at) >= start &&
      wall(e.recorded_at) < end,
  );
  const series = reasons
    .map((name) => ({
      name,
      count: reasonsInWindow.filter((e) => e.reason === name).length,
    }))
    .filter((g) => g.count)
    .sort((a, b) => b.count - a.count);
  return (
    <Box
      title="Delay reasons"
      hint="Counts each recorded pause and delay event in the review period."
    >
      {series.length === 0 && <p>No delay reasons recorded.</p>}
      {series.map((g) => (
        <div
          key={g.name}
          className="my-3 grid grid-cols-[6rem_1fr_4rem] items-center gap-3"
        >
          <span>{g.name}</span>
          <div className="h-3 rounded bg-surface">
            <div
              className="h-full rounded bg-brass"
              style={{ width: pp(g.count, reasonsInWindow.length) }}
            />
          </div>
          <span>
            {g.count} · {pp(g.count, reasonsInWindow.length)}
          </span>
        </div>
      ))}
    </Box>
  );
}
function NoteForm({
  c,
  kind,
}: {
  c: Core;
  kind: "meeting" | "action" | "delay" | "constraint" | "recovery";
}) {
  const actions = ["action", "constraint", "recovery"].includes(kind);
  return (
    <form
      className={formClass + " my-3"}
      onSubmit={async (e) => {
        e.preventDefault();
        const form = e.currentTarget,
          f = values(form);
        if (await c.log(kind, f)) form.reset();
      }}
    >
      {kind !== "meeting" && <Pick rows={c.rows} required={kind === "delay"} />}
      {kind === "delay" && <Reason />}
      {kind === "recovery" && (
        <label>
          Recovery week begins
          <input
            name="reason"
            type="date"
            required
            readOnly
            value={monday(c.day)}
          />
        </label>
      )}
      {actions && (
        <>
          <label>
            Owner
            <input name="responsible" maxLength={120} required />
          </label>
          <label>
            Deadline
            <input
              type="date"
              name="due"
              required
              defaultValue={date(minute(monday(c.day)) + 6 * DAY)}
            />
          </label>
        </>
      )}
      <label className="grow">
        {kind === "meeting" ? "Meeting minutes" : "Details"}
        <textarea name="note" required minLength={2} maxLength={2000} />
      </label>
      <button disabled={c.busy}>Record {kind}</button>
    </form>
  );
}
function Actions({ c, items }: { c: Core; items: Entry[] }) {
  return (
    <Grid
      headers={["Type", "Activity / details", "Owner", "Due", "Resolution"]}
      rows={items.map((e) => [
        e.kind,
        <div key="d">
          <strong>{titleOf(c, e.activity)}</strong>
          <p>{e.note}</p>
          {e.reason && <p className="sub">{e.reason}</p>}
        </div>,
        e.responsible,
        <span
          key="due"
          className={e.due && e.due < c.today ? "font-bold text-crit" : ""}
        >
          {e.due}
        </span>,
        c.canLog ? (
          <form
            className="min-w-40"
            key="close"
            onSubmit={(ev) => {
              ev.preventDefault();
              void c.log("resolve", {
                related: e.id,
                note: values(ev.currentTarget).note,
              });
            }}
          >
            <input
              name="note"
              aria-label="Resolution"
              minLength={2}
              placeholder="Resolution"
              required
            />
            <button className="minor mt-1">Close</button>
          </form>
        ) : (
          "Open"
        ),
      ])}
      empty="No open actions."
    />
  );
}
export function Weekly({ c }: { c: Core }) {
  const week = monday(c.day),
    start = minute(week),
    finish = start + 7 * DAY,
    stats = weekStats(c.goals, week, c.now);
  const releases = c.goals.filter((g) => g.day >= week && g.day < date(finish));
  const frozen = locked(c, week);
  const compare = Array.from({ length: 6 }, (_, i) =>
    date(start - i * 7 * DAY),
  );
  const output = (g: Commitment) => num(g.done) + " / " + g.target;
  return (
    <>
      <Stats
        items={{
          "Week beginning": week,
          "Frozen promises": stats.count,
          "PPC · full week": stats.ppc,
          "PPC · due so far": stats.toDate,
        }}
      />
      <Box
        title="Weekly commitments"
        hint="PPC counts daily commitments met in full divided by all frozen commitments. A late carry-forward never changes an earlier result."
      >
        {c.data.manager && c.canLog && !frozen && (
          <button
            className="mb-3"
            disabled={!stats.planned || finish <= minute(c.today) || c.busy}
            onClick={() => {
              if (
                confirm(
                  "Permanently freeze the daily commitments for this week?",
                )
              )
                void c.log("freeze", { day: week });
            }}
          >
            Freeze week
          </button>
        )}
        <Grid
          headers={["Day", "Activity", "Lead", "Actual / target", "Result"]}
          rows={releases.map((g) => [
            g.day,
            titleOf(c, g.job),
            g.entry.responsible,
            output(g),
            g.done >= g.target
              ? "Met"
              : minute(g.day) + Math.max(...g.slots.map((s) => s[1])) <= c.now
                ? "Missed"
                : "Open",
          ])}
          empty="Choose days in Daily plan and add commitments before freezing."
        />
      </Box>
      <Box title="Week-over-week performance">
        <Grid
          headers={[
            "Monday",
            "Planned",
            "Frozen",
            "Met",
            "PPC",
            "Daily target achievement",
          ]}
          rows={compare.map((day) => {
            const w = weekStats(c.goals, day, c.now);
            return [
              day,
              w.planned,
              w.count,
              w.met,
              w.ppc,
              achievement(c.goals.filter((g) => monday(g.day) === day)),
            ];
          })}
        />
      </Box>
      <Analysis c={c} start={start} end={finish} />
      <Box
        title="Recovery plan"
        hint="Assign corrective work, owners and deadlines. Review and publish any changes to the execution schedule under Programme."
      >
        {c.canLog && c.data.manager && <NoteForm c={c} kind="recovery" />}
        <Actions
          c={c}
          items={unresolved(c.data.events).filter(
            (e) => e.kind === "recovery" && e.reason === week,
          )}
        />
      </Box>
    </>
  );
}
export function Register({ c }: { c: Core }) {
  const [kind, select] = useState<
    "constraint" | "action" | "meeting" | "delay"
  >("constraint");
  return (
    <>
      <Box title="Constraints, meetings & action tracking">
        {c.canLog && (
          <>
            <div className="flex flex-wrap gap-1">
              {(["constraint", "action", "meeting", "delay"] as const).map(
                (k) => (
                  <button
                    className={kind === k ? "" : "minor"}
                    onClick={() => select(k)}
                    key={k}
                  >
                    {k === "meeting"
                      ? "Meeting minutes"
                      : k[0].toUpperCase() + k.slice(1)}
                  </button>
                ),
              )}
            </div>
            <NoteForm key={kind} kind={kind} c={c} />
          </>
        )}
        <Actions c={c} items={unresolved(c.data.events)} />
      </Box>
      <Analysis c={c} start={c.span[0]} end={c.span[1]} />
      <Box title={"Minutes, handovers & resolutions · " + c.period}>
        <Grid
          headers={["Recorded", "Type", "Lead / shift", "Record"]}
          rows={c.data.events
            .filter(
              (e) =>
                ["meeting", "handover", "resolve", "delay"].includes(e.kind) &&
                wall(e.recorded_at) >= c.span[0] &&
                wall(e.recorded_at) < c.span[1],
            )
            .reverse()
            .map((e) => [
              pretty(wall(e.recorded_at)),
              e.kind,
              [e.responsible, e.reason].filter(Boolean).join(" · "),
              <div className="min-w-48 whitespace-pre-wrap" key="note">
                {e.related && (
                  <strong>
                    {c.data.events.find((x) => x.id === e.related)?.note}
                    <br />
                  </strong>
                )}
                {e.note}
              </div>,
            ])}
        />
      </Box>
    </>
  );
}
