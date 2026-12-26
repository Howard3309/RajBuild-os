"use client";
import { useActionState, useId, useState, type ReactNode } from "react";
import { dayOf, isoDay } from "@/lib/schedule";
import {
  monitor,
  tracking,
  type Activity,
  type Baseline,
  type Observation,
} from "@/lib/monitoring";
import type { Calendar, Edge } from "@/lib/work-calendar";
import { saveMonitoring } from "./task-actions";
const field = "rounded border border-line px-3 py-2 bg-white text-sm";
function Edit({
  projectId,
  action,
  children,
  label,
}: {
  projectId: string;
  action: string;
  children: ReactNode;
  label: string;
}) {
  const [state, submit, busy] = useActionState(saveMonitoring, undefined);
  return (
    <form
      action={submit}
      className="flex flex-wrap items-end gap-3 py-2 text-sm"
    >
      <input name="projectId" type="hidden" value={projectId} />
      <input type="hidden" name="action" value={action} />
      {children}
      <button
        disabled={busy}
        className="rounded bg-navy-900 px-4 py-2 font-semibold text-white"
      >
        {busy ? "Saving…" : label}
      </button>
      <span role="status" className={state?.error ? "text-crit" : "text-ok"}>
        {state?.error || state?.message}
      </span>
    </form>
  );
}
function Curve({ data }: { data: ReturnType<typeof tracking> }) {
  const { points, current, missing, added } = data;
  const first = points[0].day,
    last = points[points.length - 1].day;
  const x = (d: number) => 54 + ((d - first) * 680) / (last - first);
  const y = (p: number) => 202 - p * 1.8;
  return (
    <div className="border-t border-line p-5">
      <h3 className="font-semibold">Cumulative progress · S-curve</h3>
      <p className="text-sm text-ink-soft">
        Planned {current.planned}% · Reported {current.actual}%
        {current.actual !== null &&
          " · " +
            (current.actual - current.planned) +
            " percentage points vs plan"}
      </p>
      <svg
        viewBox="0 0 790 245"
        className="w-full max-w-4xl"
        role="img"
        aria-label="Planned and reported cumulative progress over time"
      >
        {[0, 25, 50, 75, 100].map((p) => (
          <g key={p}>
            <text x="43" textAnchor="end" y={y(p) + 4} fontSize="12">
              {p}%
            </text>
            <path d={`M54 ${y(p)}H734`} stroke="#dce3ea" />
          </g>
        ))}
        {[0, 0.25, 0.5, 0.75, 1].map((f) => {
          const d = Math.round(first + (last - first) * f);
          return (
            <text key={f} x={x(d)} textAnchor="middle" y="224" fontSize="12">
              {isoDay(d)}
            </text>
          );
        })}
        <path
          d={`M${x(current.day)} 22V202`}
          stroke="#64748b"
          strokeDasharray="3 4"
        />
        {(["planned", "actual"] as const).map((k) => (
          <polyline
            key={k}
            points={points
              .filter((p) => p[k] !== null)
              .map((p) => x(p.day) + "," + y(p[k]!))
              .join(" ")}
            fill="none"
            stroke={k === "planned" ? "#475569" : "#047857"}
            strokeWidth="3"
            strokeDasharray={k === "planned" ? "6 4" : undefined}
          />
        ))}
        {current.actual !== null && (
          <circle
            cx={x(current.day)}
            cy={y(current.actual)}
            r="5"
            fill="#047857"
          />
        )}
      </svg>
      <p className="text-xs text-ink-soft">
        Dashed line shows planned work spread evenly over baseline working days.
        Green shows recorded progress since capture, weighted by the same fixed
        durations.
      </p>
      {(added > 0 || missing > 0) && (
        <p className="mt-2 text-sm text-warn">
          Scope changed · {added} new activities excluded · {missing} removed or
          regrouped activities. Removed tasks retain their last observation.
        </p>
      )}
    </div>
  );
}
type Props = {
  projectId: string;
  tasks: Activity[];
  links: Edge[];
  today: string;
  target: string | null;
  calendar: Calendar;
  baselines: Baseline[];
  events: Observation[];
  manager: boolean;
  owner: boolean;
};
export function Monitoring({
  projectId,
  tasks,
  links,
  today,
  target,
  calendar,
  baselines,
  events,
  manager,
  owner,
}: Props) {
  const [version, choose] = useState(0);
  const [onlyCritical, filter] = useState(false);
  const marker = useId().replace(/:/g, "");
  const summary = monitor(tasks, links, today, calendar);
  const base = baselines.find((b) => b.version === version) ?? baselines[0];
  const original = new Map(base?.tasks.map((t) => [t.id, t]));
  const rows = summary?.rows.filter((r) => !onlyCritical || r.critical) ?? [];
  const dates = rows.flatMap((t) =>
    [
      t.start,
      t.finish,
      t.start_date,
      t.end_date,
      original.get(t.id)?.start_date,
      original.get(t.id)?.end_date,
    ]
      .filter((s): s is string => !!s)
      .map(dayOf),
  );
  const min = Math.min(...dates, dayOf(today)),
    max = Math.max(...dates, dayOf(today)) + 1;
  const width = 860;
  const pos = (date: string, finish = false) =>
    24 + ((dayOf(date) - min + Number(finish)) * (width - 48)) / (max - min);
  const index = new Map(rows.map((t, i) => [t.id, i]));
  const baselineFinish = base?.tasks.reduce(
    (latest, t) => (t.end_date > latest ? t.end_date : latest),
    "",
  );
  const variance =
    summary && target ? dayOf(summary.finish) - dayOf(target) : null;
  return (
    <section
      id="monitoring"
      className="my-6 min-w-0 rounded-lg border border-line bg-white"
    >
      <header className="flex flex-wrap items-center justify-between gap-3 p-5">
        <div>
          <h2 className="text-lg font-semibold">Schedule health</h2>
          <p className="text-xs text-ink-soft">
            As of {today} IST · {calendar.weekdays.length} working days per week
            · {calendar.holidays.length} holidays
          </p>
        </div>
        {base && (
          <label className="text-sm">
            Compare with{" "}
            <select
              className={field}
              value={base.version}
              onChange={(e) => choose(Number(e.target.value))}
            >
              {baselines.map((b) => (
                <option value={b.version} key={b.version}>
                  V{b.version} · {b.label}
                </option>
              ))}
            </select>
          </label>
        )}
      </header>
      {(manager || owner) && (
        <details className="border-t border-line px-5 py-3">
          <summary className="cursor-pointer text-sm font-semibold">
            Calendar, baselines and actual dates
          </summary>
          {owner && (
            <Edit projectId={projectId} action="baseline" label="Lock baseline">
              <input
                required
                name="label"
                className={field}
                maxLength={100}
                placeholder="Baseline name"
                aria-label="Baseline name"
              />
              <span>Creates a permanent version.</span>
            </Edit>
          )}
          {manager && (
            <>
              <Edit
                projectId={projectId}
                action="calendar"
                label="Save calendar"
              >
                {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map(
                  (d, i) => (
                    <label key={d}>
                      <input
                        name="day"
                        value={i + 1}
                        type="checkbox"
                        defaultChecked={calendar.weekdays.includes(i + 1)}
                      />{" "}
                      {d}
                    </label>
                  ),
                )}
                <label>
                  Holidays, one per line
                  <textarea
                    name="holidays"
                    className={field + " block"}
                    placeholder="YYYY-MM-DD"
                    defaultValue={calendar.holidays.join("\n")}
                  />
                </label>
              </Edit>
              <p className="text-xs text-ink-soft">
                The system records status changes using the current IST date.
                Enter corrections below. Calendar changes affect forecasts and
                proposal calculations. Approved dates stay fixed.
              </p>
              <Edit
                projectId={projectId}
                action="actual"
                label="Record actuals"
              >
                <select
                  aria-label="Started task"
                  className={field}
                  name="taskId"
                  required
                  defaultValue=""
                >
                  <option value="" disabled>
                    Choose started task
                  </option>
                  {summary?.rows
                    .filter((t) => t.status !== "planned")
                    .map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.title} · {t.status}
                      </option>
                    ))}
                </select>
                <label>
                  Actual start
                  <input
                    className={field + " block"}
                    type="date"
                    name="start"
                    required
                    max={today}
                  />
                </label>
                <label>
                  Finish if completed
                  <input
                    className={field + " block"}
                    type="date"
                    name="finish"
                    max={today}
                  />
                </label>
              </Edit>
            </>
          )}
        </details>
      )}
      {!summary ? (
        <p className="p-5 text-sm">
          {tasks.length
            ? "Check missing or circular dependencies before forecasting."
            : "Add tasks to see a forecast."}
        </p>
      ) : (
        <>
          <dl className="grid grid-cols-2 gap-px border-y border-line bg-line lg:grid-cols-5">
            {Object.entries({
              "Forecast handover": summary.finish,
              "Vs target":
                variance === null
                  ? "No target"
                  : variance === 0
                    ? "On time"
                    : Math.abs(variance) +
                      "d " +
                      (variance > 0 ? "late" : "early"),
              "Critical tasks": summary.critical,
              "Past due": summary.overdue,
              Blocked: summary.blocked,
            }).map(([k, v]) => (
              <div key={k} className="bg-surface p-4">
                <dt className="text-xs text-ink-soft">{k}</dt>
                <dd className="text-lg font-semibold">{v}</dd>
              </div>
            ))}
          </dl>
          {base && baselineFinish && (
            <p className="px-5 pt-3 text-sm">
              V{base.version} locked{" "}
              {new Date(base.captured_at).toLocaleDateString("en-GB", {
                timeZone: "Asia/Kolkata",
              })}{" "}
              · Baseline finish {baselineFinish} · Forecast variance{" "}
              {dayOf(summary.finish) - dayOf(baselineFinish)} calendar days
            </p>
          )}
          <p className="px-5 pt-3 text-xs text-ink-soft">
            Forecast assumes remaining work resumes on the next available
            working day, including blocked work. Approved starts are earliest
            release dates. Float is in working days.
          </p>
          {(summary.conflicts > 0 || summary.unknown > 0) && (
            <p className="px-5 pt-2 text-sm text-warn">
              Review forecast · {summary.conflicts} dependency conflicts ·{" "}
              {summary.unknown} completed tasks using scheduled dates because
              actual dates are missing.
            </p>
          )}
          <div className="flex flex-wrap justify-between gap-3 p-5 text-sm">
            <h3 className="font-semibold">Tracking Gantt</h3>
            <label>
              <input
                type="checkbox"
                checked={onlyCritical}
                onChange={(e) => filter(e.target.checked)}
              />{" "}
              Critical only
            </label>
          </div>
          <p className="px-5 pb-3 text-xs text-ink-soft">
            Grey · {base ? "locked baseline" : "current schedule (no baseline)"}
            　 Green · completed　 Blue · forecast　 Red · zero total float　
            Arrows · predecessor links
          </p>
          {rows.length === 0 && (
            <p className="px-5 pb-4 text-sm">No unfinished critical tasks.</p>
          )}
          <div className="overflow-auto max-h-[520px]">
            <div style={{ width: width + 320 }} className="relative flex">
              <div className="sticky left-0 z-10 w-80 shrink-0 border-r border-line bg-white text-xs">
                <div className="flex h-10 items-center justify-between px-3 font-semibold">
                  <span>Activity / actual dates</span>
                  <span>Total / free float</span>
                </div>
                {rows.map((t) => (
                  <div
                    key={t.id}
                    className="flex h-16 items-center justify-between border-t border-line px-3"
                  >
                    <div className="min-w-0">
                      <div title={t.title} className="truncate font-semibold">
                        {t.title}
                      </div>
                      <div>
                        {t.actual_start ?? "—"} → {t.actual_finish ?? "—"}
                      </div>
                      <div className="text-ink-soft">
                        Finish {t.finish} · {t.progress_pct}%{" "}
                        {original.has(t.id) &&
                          " · Δ " +
                            (dayOf(t.finish) -
                              dayOf(original.get(t.id)!.end_date)) +
                            "d"}
                      </div>
                    </div>
                    <span
                      className={
                        "shrink-0 pl-2 " +
                        (t.critical ? "text-crit font-bold" : "")
                      }
                    >
                      {t.status === "completed"
                        ? "Done"
                        : t.total + " / " + t.free}
                    </span>
                  </div>
                ))}
              </div>
              <svg
                width={width}
                height={40 + 64 * rows.length}
                aria-label="Baseline and forecast activity dates with dependency arrows"
              >
                <defs>
                  <marker
                    id={marker}
                    orient="auto"
                    markerWidth="6"
                    markerHeight="6"
                    refX="5"
                    refY="3"
                  >
                    <path d="M0 0L6 3L0 6Z" fill="#475569" />
                  </marker>
                </defs>
                {Array.from({ length: Math.min(7, max - min) }, (_, i) => {
                  const date = isoDay(
                    min +
                      Math.floor((i * (max - min)) / Math.min(7, max - min)),
                  );
                  return (
                    <g key={date}>
                      <text x={pos(date)} y="25" fontSize="12">
                        {date}
                      </text>
                      <path
                        d={`M${pos(date)} 40v${64 * rows.length}`}
                        stroke="#e2e8f0"
                      />
                    </g>
                  );
                })}
                {rows.map((t, i) => {
                  const b = base ? original.get(t.id) : t;
                  return (
                    <g key={t.id} transform={`translate(0,${40 + i * 64})`}>
                      <path d="M0 0H860" stroke="#e2e8f0" />
                      {b ? (
                        <rect
                          x={pos(b.start_date)}
                          width={Math.max(
                            2,
                            pos(b.end_date, true) - pos(b.start_date),
                          )}
                          y="11"
                          height="9"
                          rx="3"
                          fill="#94a3b8"
                        >
                          <title>
                            {b.start_date} – {b.end_date}
                          </title>
                        </rect>
                      ) : (
                        <text x="4" y="17" fontSize="10">
                          New
                        </text>
                      )}
                      <rect
                        x={pos(t.start)}
                        width={Math.max(2, pos(t.finish, true) - pos(t.start))}
                        y="28"
                        height="16"
                        rx="4"
                        fill={
                          t.status === "completed"
                            ? "#047857"
                            : t.critical
                              ? "#bf3e33"
                              : "#2563a6"
                        }
                      >
                        <title>
                          {t.title} · {t.start} – {t.finish}
                        </title>
                      </rect>
                    </g>
                  );
                })}
                <path
                  stroke="#b45309"
                  strokeDasharray="4 4"
                  d={`M${pos(today)} 40v${64 * rows.length}`}
                />
                {rows.flatMap((t, i) =>
                  t.edges.map((e, k) => {
                    const j = index.get(e.to);
                    if (j === undefined) return null;
                    const a = e.kind[0] === "F",
                      b = e.kind[1] === "F";
                    const x = pos(a ? t.finish : t.start, a),
                      z = pos(b ? rows[j].finish : rows[j].start, b);
                    const y = 76 + i * 64,
                      w = 76 + j * 64;
                    return (
                      <path
                        key={i + "-" + k}
                        d={`M${x} ${y}h${a ? 10 : -10}V${w - 12}H${z + (b ? 10 : -10)}V${w}H${z}`}
                        fill="none"
                        stroke="#475569"
                        markerEnd={`url(#${marker})`}
                      >
                        <title>
                          {t.title} → {rows[j].title} · {e.kind}
                        </title>
                      </path>
                    );
                  }),
                )}
              </svg>
            </div>
          </div>
          {base ? (
            <Curve data={tracking(base, tasks, events, today)} />
          ) : (
            <p className="p-5 text-sm">
              An owner can lock the first baseline to start tracking the
              S-curve.
            </p>
          )}
        </>
      )}
    </section>
  );
}
