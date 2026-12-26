import { useState } from "react";
import {
  Box,
  Grid,
  Pick,
  Stats,
  titleOf,
  values,
  type Core,
  formClass,
} from "./shared";
import {
  elapsed,
  hourly,
  num,
  pretty,
  resourceTime,
  type Commitment,
} from "@/lib/control/metrics";
import { DAY, hm, minute, workClock } from "@/lib/control/schedule";

export function Pace({ goals, c }: { goals: Commitment[]; c: Core }) {
  const [selected, choose] = useState("");
  const focus = goals.find((t) => t.job === selected) ?? goals[0];
  const clock = workClock(c.data.plan);
  return (
    <Box
      title="Production pace"
      hint="Output per elapsed working hour excludes shift breaks. The forecast assumes this pace continues. Reported quantities await the separate site verification process."
    >
      <Grid
        headers={[
          "Activity",
          "Target",
          "Expected now",
          "Reported",
          "Per hour",
          "Required/h",
          "End of day",
          "Projected finish",
        ]}
        rows={goals.map((g) => {
          const job = c.rows.find((t) => t.job.id === g.job)?.job;
          const unit = " " + (job?.unit ?? "");
          let finish = g.done >= g.target ? "Met" : "—";
          if (job && g.done < g.target && g.rate > 0 && g.day === c.today) {
            try {
              finish = pretty(
                clock.move(
                  job,
                  c.now,
                  Math.ceil((60 * (g.target - g.done)) / g.rate),
                ),
              );
            } catch {
              finish = "Beyond scheduling horizon";
            }
          }
          return [
            <button
              key="job"
              className={focus === g ? "" : "minor"}
              onClick={() => choose(g.job)}
            >
              {job?.title}
            </button>,
            g.target + unit,
            num(g.expected),
            g.done,
            g.used ? num(g.rate) : "—",
            g.required === null ? "—" : num(g.required),
            <strong
              key="estimate"
              className={g.delayed ? "text-crit" : "text-ok"}
            >
              {g.forecast === null ? "—" : num(g.forecast)}
            </strong>,
            finish,
          ];
        })}
        empty="Add a target in Daily plan to track production."
      />
      {focus && (
        <>
          <h3 className="mt-5 font-bold">
            Hourly targets · {titleOf(c, focus.job)}
          </h3>
          <div className="over mt-2 flex items-end gap-3 py-2">
            {hourly(focus, c.now).map((h) => {
              const minutes = elapsed(focus.slots, h.a, h.a + 60),
                ceiling = Math.max(
                  (focus.target * 60) / focus.total,
                  h.actual,
                  0.001,
                );
              return (
                <div
                  className="min-w-20 rounded bg-surface px-2 py-3 text-center text-xs"
                  key={h.a}
                  title={minutes + " working minutes"}
                >
                  <p>
                    {h.future ? "—" : num(h.actual)} / {num(h.expected)}
                  </p>
                  <div className="mx-auto my-2 flex h-20 items-end justify-center gap-1">
                    <div
                      className="w-4 rounded-t bg-navy-300"
                      style={{ height: (h.expected / ceiling) * 100 + "%" }}
                    />
                    <div
                      className="w-4 rounded-t bg-ok"
                      style={{ height: (h.actual / ceiling) * 100 + "%" }}
                    />
                  </div>
                  {hm(h.a)}
                </div>
              );
            })}
          </div>
          <p className="sub">
            Green is reported output. Blue is the full hour’s target. Labels
            show actual / planned.
          </p>
        </>
      )}
    </Box>
  );
}
export function Live({ c }: { c: Core }) {
  const [selected, choose] = useState("");
  const jobs = c.rows.filter((r) => !r.job.group);
  const active =
    jobs.find((t) => t.job.id === selected) ??
    jobs.find((r) => c.runs.get(r.job.id)?.state === "start") ??
    jobs[0];
  const day = minute(c.today),
    today = c.goals.filter((g) => g.day === c.today);
  const late = today.filter((g) => g.delayed);
  const live = Array.from(c.runs.values());
  const current = active ? c.runs.get(active.job.id) : undefined;
  const source = c.data.tasks.find((t) => t.id === active?.job.source);
  const recorded = (kind: "start" | "complete") =>
    c.data.events.some((e) => e.kind === kind && e.activity === active?.job.id);
  const state = current?.state,
    running = state === "start" || state === "resume";
  const [left, right] = c.span;
  const recent = c.data.events
    .filter((e) => {
      const at = Date.parse(e.recorded_at) / 60000 + 330;
      return at >= left && at < right;
    })
    .reverse();
  const plant = c.data.resources.filter((r) => r.type === "equipment");
  const people = c.data.resources.filter((r) => r.type === "worker");
  function clockPanel(worker: boolean) {
    const resources = worker ? people : plant;
    if (worker && !c.data.hr) return null;
    return (
      <Box
        title={worker ? "Worker check-in & check-out" : "Equipment clock"}
        hint={
          "Today · " +
          (worker
            ? "Operational log. Confirm payroll attendance separately."
            : "Idle time runs from Idle until Resume or Stop.")
        }
      >
        <Grid
          headers={["Resource", "State", "Active min", "Idle min", "Control"]}
          rows={resources.map((r) => {
            const t = resourceTime(c.data.events, r.id, day, day + DAY, c.now);
            const off = !t.state || ["off", "out"].includes(t.state);
            const can = worker ? c.data.hr : c.canLog;
            return [
              r.code + " · " + r.name,
              <span key="s" className="tag">
                {t.state ?? "Off"}
                {t.last && !off ? " · " + titleOf(c, t.last.activity) : ""}
              </span>,
              t.active,
              worker ? "—" : t.idle,
              can && c.data.revision && !c.data.closed ? (
                <fieldset
                  key="buttons"
                  disabled={c.busy}
                  className="flex flex-wrap gap-2"
                >
                  {off ? (
                    <button
                      disabled={!r.available}
                      onClick={() =>
                        c.log(worker ? "in" : "on", {
                          resource: r.id,
                          activity: active?.job.id,
                        })
                      }
                    >
                      {worker
                        ? "Check in"
                        : r.available
                          ? "Start machine"
                          : "Unavailable"}
                    </button>
                  ) : (
                    <>
                      {!worker && (
                        <button
                          className="minor"
                          onClick={() =>
                            c.log(t.state === "idle" ? "run" : "idle", {
                              resource: r.id,
                            })
                          }
                        >
                          {t.state === "idle" ? "Resume machine" : "Idle"}
                        </button>
                      )}
                      <button
                        className="danger"
                        onClick={() =>
                          c.log(worker ? "out" : "off", { resource: r.id })
                        }
                      >
                        {worker ? "Check out" : "Stop"}
                      </button>
                    </>
                  )}
                </fieldset>
              ) : (
                "—"
              ),
            ];
          })}
          empty={
            worker
              ? "Register workers under Labour."
              : "Register equipment in Site execution & resources."
          }
        />
      </Box>
    );
  }
  return (
    <>
      <Stats
        items={{
          "Running now": live.filter((r) =>
            ["start", "resume"].includes(r.state!),
          ).length,
          Paused: live.filter((r) => r.state === "pause").length,
          "Off pace today": late.length,
          "Completed today": c.data.events.filter(
            (e) => e.kind === "complete" && e.day === c.today,
          ).length,
        }}
      />
      {late.length > 0 && (
        <div role="alert" className="note">
          Below 90% of expected production after the first working hour ·{" "}
          {late.map((g) => titleOf(c, g.job)).join(" · ")}
        </div>
      )}
      <Box
        title={"Live operations · " + c.today}
        hint="Clock entries use server time in India. Choose the activity before starting a crew or machine. Live controls always apply to today."
      >
        {active && current ? (
          <div>
            <label>
              Current activity
              <select
                value={active.job.id}
                onChange={(e) => choose(e.target.value)}
              >
                {jobs.map((r) => (
                  <option key={r.job.id} value={r.job.id}>
                    {r.code} · {r.job.title} · {c.runs.get(r.job.id)?.state}
                  </option>
                ))}
              </select>
            </label>
            <div className="my-3 flex flex-wrap gap-2">
              <span className="tag">
                Planned {pretty(active.begin)} → {pretty(active.end)}
              </span>
              <span className="tag">
                Actual start{" "}
                {recorded("start") && current.started
                  ? pretty(current.started)
                  : (source?.actual_start ?? "—")}
              </span>
              <span className="tag">
                Actual finish{" "}
                {recorded("complete") && current.finished
                  ? pretty(current.finished)
                  : (source?.actual_finish ?? "—")}
              </span>
              <span className="tag">
                {num(current.quantity)} {active.job.unit} reported
              </span>
            </div>
            {c.canLog && (
              <fieldset
                disabled={c.busy}
                key={active.job.id}
                className="space-y-3"
              >
                <div className={formClass}>
                  {state === "planned" && !current.finished && (
                    <button
                      onClick={() =>
                        c.log("start", { activity: active.job.id })
                      }
                    >
                      Start activity
                    </button>
                  )}
                  {state === "pause" && (
                    <button
                      onClick={() =>
                        c.log("resume", { activity: active.job.id })
                      }
                    >
                      Resume activity
                    </button>
                  )}
                  {(running || state === "pause") && (
                    <button
                      className="good"
                      onClick={() => {
                        if (
                          confirm(
                            "Complete this execution activity? Verified task progress remains separate.",
                          )
                        )
                          void c.log("complete", { activity: active.job.id });
                      }}
                    >
                      Complete activity
                    </button>
                  )}
                </div>
                {running && (
                  <>
                    <form
                      className={formClass}
                      onSubmit={async (e) => {
                        e.preventDefault();
                        const form = e.currentTarget,
                          f = values(form);
                        if (
                          await c.log("output", {
                            activity: active.job.id,
                            qty: Number(f.qty),
                            note: f.note,
                          })
                        )
                          form.reset();
                      }}
                    >
                      <label>
                        Incremental output ({active.job.unit})
                        <input
                          name="qty"
                          type="number"
                          step=".001"
                          min=".001"
                          required
                        />
                      </label>
                      <label>
                        Work note
                        <input name="note" maxLength={1000} />
                      </label>
                      <button>Log quantity</button>
                    </form>
                    <form
                      className={formClass}
                      onSubmit={(e) => {
                        e.preventDefault();
                        const f = values(e.currentTarget);
                        void c.log("pause", {
                          activity: active.job.id,
                          note: f.note,
                          reason: f.reason,
                        });
                      }}
                    >
                      <Reason />
                      <label>
                        Cause
                        <input name="note" required minLength={2} />
                      </label>
                      <button className="danger">Pause activity</button>
                    </form>
                  </>
                )}
              </fieldset>
            )}
          </div>
        ) : (
          <p>No published activities yet.</p>
        )}
      </Box>
      <Pace c={c} goals={today} />
      {clockPanel(true)}
      {clockPanel(false)}
      {c.canLog && (
        <Box title="Shift handover">
          <form
            className={formClass}
            onSubmit={async (e) => {
              e.preventDefault();
              const form = e.currentTarget;
              if (await c.log("handover", values(form))) form.reset();
            }}
          >
            <label>
              Outgoing shift
              <select name="reason">
                {c.data.plan.shifts.map((s) => (
                  <option key={s.name}>{s.name}</option>
                ))}
              </select>
            </label>
            <Pick rows={c.rows} />
            <label>
              Incoming lead
              <input required name="responsible" maxLength={120} />
            </label>
            <label className="grow">
              Progress, hazards and next steps
              <textarea name="note" required minLength={2} maxLength={2000} />
            </label>
            <button>Record handover</button>
          </form>
        </Box>
      )}
      <Box
        title={"Activity feed · " + c.period}
        hint="Newest first. Change the time window to review earlier records."
      >
        <Grid
          headers={[
            "IST",
            "Event",
            "Activity",
            "Resource / lead",
            "Quantity or details",
          ]}
          rows={recent.map((e) => [
            pretty(Math.floor(Date.parse(e.recorded_at) / 60000) + 330),
            e.kind,
            titleOf(c, e.activity),
            c.data.resources.find((r) => r.id === e.resource)?.name ??
              (e.responsible || "—"),
            [e.qty, e.reason, e.note].filter(Boolean).join(" · "),
          ])}
        />
      </Box>
    </>
  );
}
export const reasons = [
  "Material",
  "Labour",
  "Drawings",
  "Equipment",
  "Weather",
  "Inspection",
  "Access",
  "Other",
];
export function Reason() {
  return (
    <label>
      Reason
      <select name="reason">
        {reasons.map((t) => (
          <option key={t}>{t}</option>
        ))}
      </select>
    </label>
  );
}
