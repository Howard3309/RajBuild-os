import { useEffect, useState, useMemo } from "react";
import { Box, Grid, Stats, type Core } from "./shared";
import { resourceTime, num, pp, pretty } from "@/lib/control/metrics";
import {
  date,
  wall,
  minute,
  stamp,
  DAY,
  type Row,
} from "@/lib/control/schedule";
import {
  buckets,
  countdown,
  monthly,
  productivity,
} from "@/lib/control/visuals";
import { ScheduleView } from "./ScheduleView";
import { historyPoints } from "./actions";

function heat(v: number, text: string) {
  const bg =
    v >= 1
      ? "#146651"
      : v >= 0.75
        ? "#afe1cc"
        : v >= 0.5
          ? "#cee7f2"
          : v > 0
            ? "#ffe1a2"
            : "#eff2f6";
  return (
    <div
      className="heat"
      style={{ background: bg, color: v >= 1 ? "white" : "#142b43" }}
    >
      {text}
    </div>
  );
}
function Building({
  c,
  chooseJob,
}: {
  c: Core;
  chooseJob: (id: string) => void;
}) {
  const [filter, choose] = useState("");
  const jobs = c.forecast.filter((r) => !r.job.group),
    trade = (r: Row) => r.job.trade || "Other";
  const byPlace = new Map<string, Row[]>();
  for (const r of jobs) {
    const key = r.job.location ?? "",
      rows = byPlace.get(key) ?? [];
    rows.push(r);
    byPlace.set(key, rows);
  }
  const buildings = new Map<string, Map<string, typeof c.data.locations>>();
  for (const l of c.data.locations) {
    const key = [l.tower, l.block].filter(Boolean).join(" / ") || "Site",
      floors = buildings.get(key) ?? new Map<string, typeof c.data.locations>();
    const units = floors.get(l.floor_name) ?? [];
    units.push(l);
    floors.set(l.floor_name, units);
    buildings.set(key, floors);
  }
  const cell = (rows: Row[]) => {
    if (!rows.length) return "—";
    const v = rows.reduce((n, r) => n + r.progress, 0) / rows.length / 100;
    return (
      <details>
        <summary>{heat(v, pp(v, 1))}</summary>
        {rows.map((r) => (
          <button
            className="minor my-1"
            key={r.job.id}
            onClick={() => chooseJob(r.job.id)}
          >
            {r.job.title} · {Math.round(r.progress)}%
          </button>
        ))}
      </details>
    );
  };
  const trades = Array.from(new Set(jobs.map(trade))).sort();
  const shown = trades.filter((t) => !filter || filter === t);
  return (
    <Box
      title="Building elevations"
      hint="Average completion at the selected cutoff. Expand a unit or trade and choose an activity to inspect it on the Gantt."
    >
      <div className="mb-4 flex flex-wrap items-center gap-2 text-xs">
        {[0, 0.25, 0.5, 0.75, 1].map((v, i) => (
          <span key={i}>
            {heat(v, ["0%", "1–49%", "50–74%", "75–99%", "100%"][i])}
          </span>
        ))}
        <span>— No assigned work</span>
      </div>
      <label>
        Trade
        <select
          aria-label="Trade"
          value={filter}
          onChange={(e) => choose(e.target.value)}
        >
          <option value="">All trades</option>
          {trades.map((t) => (
            <option key={t}>{t}</option>
          ))}
        </select>
      </label>
      <div className="sub my-2">
        {byPlace.get("")?.length ?? 0} activities without a location. Assign
        locations in Programme.
      </div>
      {!buildings.size && (
        <p>Add towers, floors and units in Site execution.</p>
      )}
      {Array.from(buildings, ([name, floors]) => {
        const levels = Array.from(floors).sort(([a], [b]) =>
          b.localeCompare(a, "en", { numeric: true }),
        );
        return (
          <div className="my-5" key={name}>
            <h3 className="mb-3 font-bold">{name}</h3>
            <div className="rb-elevation over">
              <div className="rb-roof" aria-hidden="true" />
              {levels.map(([floor, units]) => (
                <section
                  aria-label={name + " " + (floor || "Shared")}
                  className="rb-floor"
                  key={floor}
                >
                  <h4>{floor || "Shared"}</h4>
                  {[...units]
                    .sort((x, y) =>
                      x.unit_name.localeCompare(y.unit_name, "en", {
                        numeric: true,
                      }),
                    )
                    .map((l) => (
                      <div key={l.id} className="rb-unit">
                        <b>{l.unit_name || "Common area"}</b>
                        {cell(
                          (byPlace.get(l.id) ?? []).filter(
                            (r) => !filter || trade(r) === filter,
                          ),
                        )}
                      </div>
                    ))}
                </section>
              ))}
            </div>
            <h4 className="my-3 font-semibold">Floor by trade</h4>
            <Grid
              headers={["Floor", ...shown]}
              rows={levels.map(([floor, units]) => [
                floor || "Shared",
                ...shown.map((t) =>
                  cell(
                    units
                      .flatMap((l) => byPlace.get(l.id) ?? [])
                      .filter((r) => trade(r) === t),
                  ),
                ),
              ])}
            />
          </div>
        );
      })}
    </Box>
  );
}
type Point = { label: string; value: number; at?: number };
function Trend({
  points,
  label,
  format = String,
  goal,
  select,
}: {
  points: Point[];
  label: string;
  format?: (n: number) => string;
  goal?: number;
  select?: (at: number) => void;
}) {
  const [hover, highlight] = useState<number | null>(null);
  if (!points.length)
    return <p className="sub">No observations in this period.</p>;
  const vals = points.map((p) => p.value);
  if (goal !== undefined) vals.push(goal);
  const lo = Math.min(...vals),
    hi = Math.max(...vals);
  const time = (i: number) => points[i].at ?? i;
  const first = time(0),
    last = time(points.length - 1);
  const active = hover !== null && points[hover] ? hover : points.length - 1;
  const x = (i: number) =>
    last === first ? 300 : 12 + (576 * (time(i) - first)) / (last - first);
  const y = (v: number) => (hi === lo ? 64 : 110 - (94 * (v - lo)) / (hi - lo));
  const current = points[active];
  const line = points.map((p, i) => x(i) + "," + y(p.value)).join(" ");
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
        <span className="font-semibold">
          {label} · {format(lo)} to {format(hi)}
        </span>
        <span className="rounded-md bg-teal-50 px-3 py-1 font-semibold text-teal-900">
          {current.label} · {format(current.value)}
        </span>
      </div>
      <svg
        className="my-2 max-h-56 w-full"
        viewBox="0 0 600 128"
        role="group"
        aria-label={label}
        onMouseLeave={() => highlight(null)}
      >
        {[16, 63, 110].map((v) => (
          <line key={v} x1={12} x2={588} y1={v} y2={v} stroke="#d6e1eb" />
        ))}
        {goal !== undefined && (
          <line
            x1={12}
            x2={588}
            y1={y(goal)}
            y2={y(goal)}
            stroke="#a4591e"
            strokeWidth={2}
            strokeDasharray="6 4"
          />
        )}
        <polygon
          points={x(0) + ",118 " + line + " " + x(points.length - 1) + ",118"}
          fill="#0f766e"
          opacity=".07"
        />
        <polyline
          points={line}
          fill="none"
          stroke="#0e756e"
          strokeWidth="2.5"
        />
        <line
          x1={x(active)}
          x2={x(active)}
          y1="6"
          y2="118"
          stroke="#426a83"
          strokeDasharray="3 3"
        />
        {points.map((p, i) => (
          <g
            key={i}
            onMouseEnter={() => highlight(i)}
            onFocus={() => highlight(i)}
            tabIndex={0}
            role={select ? "button" : "img"}
            aria-label={p.label + " · " + format(p.value)}
            onClick={() => {
              highlight(i);
              if (p.at !== undefined) select?.(p.at);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" && p.at !== undefined) select?.(p.at);
            }}
          >
            <circle
              cx={x(i)}
              cy={y(p.value)}
              r={i === active ? 5 : 3}
              fill={i === active ? "#112e52" : "#0e756e"}
              stroke="white"
            />
            <circle
              cx={x(i)}
              cy={y(p.value)}
              r={10}
              fill="transparent"
              className={select ? "cursor-pointer" : ""}
            >
              <title>{p.label + " · " + format(p.value)}</title>
            </circle>
          </g>
        ))}
      </svg>
      <div className="sub flex flex-wrap justify-between gap-2">
        <span>{points[0].label}</span>
        {goal !== undefined && (
          <span className="text-amber-800">┄ Target {format(goal)}</span>
        )}
        <span>{points.at(-1)!.label}</span>
      </div>
      <details>
        <summary>Observations</summary>
        <Grid
          headers={["Period", label]}
          rows={points.map((p) => [p.label, format(p.value)])}
        />
      </details>
    </>
  );
}

function ResourceGrid({ c }: { c: Core }) {
  const [filter, set] = useState("All");
  const {
    data,
    now,
    period,
    span: [a, b],
  } = c;
  const slots = buckets(c.span, period);
  const logs = useMemo(() => {
    const map = new Map<string, Core["data"]["events"]>();
    for (const e of data.events)
      if (e.resource) {
        const list = map.get(e.resource) ?? [];
        list.push(e);
        map.set(e.resource, list);
      }
    return map;
  }, [data.events]);
  return (
    <Box
      title="Labour and equipment heatmaps"
      hint="Each cell shows active hours. Colour indicates the fraction of elapsed time active. Amber idle labels show machine downtime."
    >
      <div className="mb-3 flex flex-wrap gap-1">
        {["All", "Labour", "Equipment"]
          .filter((v) => data.hr || v !== "Labour")
          .map((label) => (
            <button
              key={label}
              className={label === filter ? "" : "minor"}
              aria-pressed={label === filter}
              onClick={() => set(label)}
            >
              {label}
            </button>
          ))}
      </div>
      <Grid
        headers={[
          "Resource",
          "Active h",
          "Idle h",
          ...slots.map((s) => s.label),
        ]}
        rows={data.resources
          .filter(
            (r) =>
              (r.type !== "worker" || data.hr) &&
              (filter === "All" ||
                r.type === (filter === "Labour" ? "worker" : "equipment")),
          )
          .map((r) => {
            const entries = logs.get(r.id) ?? [],
              t = resourceTime(entries, r.id, a, b, now);
            return [
              <span key="name">
                <b>{r.name}</b>
                <br />
                {r.code} · {r.type}
              </span>,
              num(t.active / 60),
              r.type === "worker" ? "—" : num(t.idle / 60),
              ...slots.map((s) => {
                if (s.start >= now) return "—";
                const q = resourceTime(entries, r.id, s.start, s.end, now);
                return (
                  <div key={s.start}>
                    {heat(
                      q.active / (Math.min(now, s.end) - s.start),
                      num(q.active / 60) + "h",
                    )}
                    {q.idle > 0 && (
                      <p className="text-xs font-semibold text-amber-800">
                        {num(q.idle / 60)}h idle
                      </p>
                    )}
                  </div>
                );
              }),
            ];
          })}
        empty="No visible resources for this selection."
      />
      {!data.hr && (
        <p className="sub">
          Labour visibility requires labour management access.
        </p>
      )}
    </Box>
  );
}

type Forecast = { day: string; finish: string };
function History({ c, observations }: { c: Core; observations?: Forecast[] }) {
  const {
    data,
    span: [a, b],
    now,
  } = c;
  const start = date(a),
    end = date(b - DAY);
  const latest = data.history.at(-1)?.day;
  const available = data.history.some((s) => s.day >= start && s.day <= end);
  const [load, retry] = useState(0);
  const key = [data.id, start, end, latest, load].join("/");
  const [archive, set] = useState<{ key: string; points?: Forecast[] }>();
  useEffect(() => {
    if (observations || !available) return;
    let cancelled = false;
    historyPoints(data.id, start, end)
      .then((points) => {
        if (!cancelled) set({ key, points });
      })
      .catch(() => {
        if (!cancelled) set({ key });
      });
    return () => {
      cancelled = true;
    };
  }, [key, data.id, start, end, observations, available]);
  const saved =
    observations?.filter((p) => p.day >= start && p.day <= end) ??
    (archive?.key === key ? archive.points : undefined);
  const points = (available ? (saved ?? []) : []).map((p) => ({
    label: p.day,
    value: minute(p.finish),
    at: minute(p.day),
  }));
  const finishes = c.forecast.filter((r) => !r.job.group).map((r) => r.end);
  if (finishes.length && now >= a && now < b)
    points.push({
      label: "Today",
      value: minute(date(Math.max(...finishes))),
      at: now,
    });
  const target = data.target ? minute(data.target) : undefined;
  const drill = (at: number) => {
    c.setFocus(stamp(at));
    c.setPeriod("Day");
  };
  return (
    <Box
      title="Forecast history"
      hint="The most recent 90 daily closes in this window use their own saved schedule and quantities. Select a point to review that day."
    >
      {available && !saved && (
        <p role="status">
          {archive?.key === key ? (
            <button className="minor" onClick={() => retry((v) => v + 1)}>
              Retry forecast history
            </button>
          ) : (
            "Loading daily forecasts…"
          )}
        </p>
      )}
      {saved && <p className="sub">{saved.length} closed days loaded</p>}
      <Trend
        label="Projected finish"
        points={points}
        goal={target}
        format={date}
        select={drill}
      />
      <h3 className="my-3 font-semibold">Published finish dates</h3>
      <Trend
        label="Plan"
        format={date}
        goal={target}
        points={data.versions
          .filter((v) => wall(v.published_at) >= a && wall(v.published_at) < b)
          .map((v) => ({
            at: wall(v.published_at),
            label: "R" + v.revision + " · " + date(wall(v.published_at)),
            value: minute(date(minute(v.planned_finish))),
          }))}
      />
    </Box>
  );
}

export function Visuals({
  c,
  observations,
}: {
  c: Core;
  observations?: Forecast[];
}) {
  const {
    data,
    span: [a, b],
    now,
  } = c;
  const activities = c.rows.filter((r) => !r.job.group);
  const live = c.forecast.filter((r) => !r.job.group);
  const [selected, choose] = useState("");
  const lastOutput = data.events.findLast(
    (e) =>
      e.kind === "output" && e.activity && !c.runs.get(e.activity)?.finished,
  );
  const row =
    activities.find((r) => r.job.id === selected) ??
    activities.find((r) => r.job.id === lastOutput?.activity) ??
    activities.find((r) =>
      ["start", "resume", "pause"].includes(c.runs.get(r.job.id)?.state ?? ""),
    ) ??
    activities.find((r) => !c.runs.get(r.job.id)?.finished) ??
    activities[0];
  const job = row?.job;
  const slot = buckets(c.span, c.period);
  const trend = job ? productivity(data.plan, job, data.events, slot, now) : [];
  const finish = live.length ? Math.max(...live.map((r) => r.end)) : null;
  const months = monthly(data.history, c.span);
  const late = live.filter((r, i) => r.end > activities[i].end);
  const [scope, selectScope] = useState("All");
  const milestones = [
    ...data.milestones,
    ...(data.target
      ? [
          {
            id: "target",
            name: "Project handover",
            due_date: data.target,
            status: data.closed ? "completed" : "open",
          },
        ]
      : []),
  ].sort((x, y) => (x.due_date ?? "9999").localeCompare(y.due_date ?? "9999"));
  const asOf = now >= b ? date(b - 1) : c.today;
  const atRisk = milestones.filter(
    (m) => m.status !== "completed" && m.due_date && m.due_date < asOf,
  );
  const visibleMilestones = milestones.filter(
    (m) =>
      scope === "All" ||
      (scope === "Overdue"
        ? atRisk.includes(m)
        : m.due_date && m.due_date >= date(a) && m.due_date <= date(b - 1)),
  );
  const inspect = (id: string) => {
    choose(id);
    document.getElementById("tracking")?.scrollIntoView({ block: "start" });
  };
  return (
    <div className="rb-monitor">
      <div className="mb-4 rounded-xl bg-navy-900 p-4 text-white">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-bold">Visual monitoring</h2>
          <span className="text-sm text-navy-300">
            {pretty(a)} – {pretty(b - 1)} IST
          </span>
        </div>
        <nav aria-label="Visual reports" className="mt-3 flex flex-wrap gap-2">
          {Object.entries({
            tracking: "Gantt & delays",
            building: "Building",
            resources: "Resources",
            production: "Productivity",
            history: "Forecasts",
            milestones: "Milestones",
            snapshots: "Monthly",
          }).map(([id, label]) => (
            <a
              key={id}
              href={"#" + id}
              className="rounded-md bg-white/10 px-3 py-2 font-semibold hover:bg-white/20"
            >
              {label}
            </a>
          ))}
        </nav>
      </div>
      <Stats
        items={{
          "Handover forecast": finish ? pretty(finish) : "—",
          "Completed activities":
            live.filter((r) => r.progress >= 100).length + " / " + live.length,
          "Late finishes": (
            <span className={late.length ? "text-crit" : ""}>
              {late.length}
            </span>
          ),
          "Overdue milestones": atRisk.length,
        }}
      />
      <div id="tracking">
        <ScheduleView c={c} selected={job?.id ?? ""} choose={choose} />
      </div>
      <div id="building">
        <Building c={c} chooseJob={inspect} />
      </div>
      <div id="resources">
        <ResourceGrid c={c} />
      </div>
      <div id="production">
        <Box
          title="Productivity trend"
          hint="Reported quantity per working hour between activity start and finish. Includes zero-output intervals. Select a point for a closer view."
        >
          <label className="mb-3">
            Activity
            <select
              value={job?.id ?? ""}
              onChange={(e) => choose(e.target.value)}
            >
              {activities.map((r) => (
                <option key={r.job.id} value={r.job.id}>
                  {r.job.title}
                </option>
              ))}
            </select>
          </label>
          <Trend
            label={(job?.unit ?? "Units") + " / h"}
            points={trend.flatMap((p) =>
              p.value === null
                ? []
                : [{ label: p.label, value: p.value, at: p.at }],
            )}
            select={(at) => {
              c.setFocus(stamp(at));
              c.setPeriod(
                c.period === "Hour" || c.period === "Day" ? "Hour" : "Day",
              );
            }}
          />
          {trend.some((t) => t.value === null) && (
            <p className="note">
              {num(
                trend
                  .filter((t) => t.value === null)
                  .reduce((n, t) => n + t.qty, 0),
              )}{" "}
              {job?.unit} reported in intervals without elapsed working time.
              Rate unavailable for those intervals.
            </p>
          )}
        </Box>
      </div>
      <div id="history">
        <History c={c} observations={observations} />
      </div>
      <div id="milestones">
        <Box
          title="Milestone countdowns"
          hint={
            "Calendar days from " +
            asOf +
            " using currently recorded milestone status."
          }
        >
          <div className="mb-3 flex flex-wrap gap-1">
            {["All", "In period", "Overdue"].map((v) => (
              <button
                key={v}
                className={scope === v ? "" : "minor"}
                onClick={() => selectScope(v)}
              >
                {v}
              </button>
            ))}
          </div>
          <Grid
            headers={["Milestone", "Due", "Status", "Countdown"]}
            rows={visibleMilestones.map((m) => [
              m.name,
              m.due_date ?? "—",
              m.status,
              <b
                key="days"
                className={atRisk.includes(m) ? "text-crit" : "text-ok"}
              >
                {m.status === "completed"
                  ? "Done"
                  : m.due_date
                    ? countdown(m.due_date, asOf)
                    : "—"}
              </b>,
            ])}
            empty="No milestones in this selection."
          />
        </Box>
      </div>
      <div id="snapshots">
        <Box
          title="Monthly performance snapshots"
          hint="Months in view through the selected cutoff. Progress and completions use each month’s latest available close. PPC uses all frozen commitments for that month."
        >
          <Grid
            headers={[
              "Month",
              "Days",
              "Through",
              "Approved progress",
              "Live completions",
              "Met / frozen",
              "PPC",
              "Revision",
            ]}
            rows={months.map((s) => [
              <button
                key="month"
                className="minor"
                onClick={() => {
                  c.setPeriod("Month");
                  c.setFocus(s.month + "-01T00:00");
                }}
              >
                {s.month}
              </button>,
              s.count,
              s.last.day,
              heat(s.last.progress / 100, s.last.progress + "%"),
              s.last.completed + " / " + s.last.total,
              s.delivered + " / " + s.frozen,
              s.ppc,
              s.last.revision,
            ])}
            empty="No saved closes for this month. Choose Project to see earlier snapshots."
          />
        </Box>
      </div>
    </div>
  );
}
