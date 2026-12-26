import { useState } from "react";
import { Box, Grid, Stats, type Core } from "./shared";
import { resourceTime, num, pp, pretty } from "@/lib/control/metrics";
import {
  date,
  wall,
  minute,
  DAY,
  stamp,
  workClock,
  type Row,
} from "@/lib/control/schedule";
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
function Building({ c }: { c: Core }) {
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
          <p className="sub" key={r.job.id}>
            {r.job.title} · {Math.round(r.progress)}%
          </p>
        ))}
      </details>
    );
  };
  const trades = Array.from(new Set(jobs.map(trade))).sort();
  return (
    <Box
      title="Building elevations"
      hint="Current activity progress, averaged per unit. Choose a percentage for the breakdown. Green marks completion."
    >
      <label>
        Trade
        <select value={filter} onChange={(e) => choose(e.target.value)}>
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
        const cols = Array.from(
          new Set(
            levels.flatMap(([, ls]) => ls.map((l) => l.unit_name || "Floor")),
          ),
        ).sort();
        return (
          <div className="my-4" key={name}>
            <h3 className="mb-2 font-bold">{name}</h3>
            <Grid
              headers={["Floor", ...cols]}
              rows={levels.map(([floor, units]) => [
                floor,
                ...cols.map((u) =>
                  cell(
                    units
                      .filter((l) => (l.unit_name || "Floor") === u)
                      .flatMap((l) => byPlace.get(l.id) ?? [])
                      .filter((r) => !filter || trade(r) === filter),
                  ),
                ),
              ])}
            />
            <h4 className="my-3 font-semibold">Floor by trade</h4>
            <Grid
              headers={["Floor", ...trades]}
              rows={levels.map(([floor, units]) => [
                floor,
                ...trades.map((t) =>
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

type Point = { label: string; value: number };
function Trend({
  points,
  label,
  format = String,
}: {
  points: Point[];
  label: string;
  format?: (n: number) => string;
}) {
  if (!points.length)
    return <p className="sub">No observations in this period.</p>;
  const lo = Math.min(...points.map((p) => p.value)),
    hi = Math.max(...points.map((p) => p.value));
  const coords = points.map((p, i) => [
    points.length === 1 ? 300 : 12 + (576 * i) / (points.length - 1),
    hi === lo ? 65 : 111 - ((p.value - lo) * 94) / (hi - lo),
  ]);
  return (
    <>
      <div className="sub flex justify-between">
        <span>
          {label} · {format(lo)} to {format(hi)}
        </span>
        <b>Latest {format(points.at(-1)!.value)}</b>
      </div>
      <svg
        className="w-full"
        viewBox="0 0 600 128"
        aria-label={label}
        role="img"
      >
        {[17, 64, 111].map((y) => (
          <line key={y} x1={12} y1={y} x2={588} y2={y} stroke="#d5e0e8" />
        ))}
        <polyline
          points={coords.map((p) => p.join(",")).join(" ")}
          fill="none"
          stroke="#126b71"
          strokeWidth={3}
        />
        {coords.map(([x, y], i) => (
          <circle key={i} cx={x} cy={y} r={4} fill="#18395e">
            <title>
              {points[i].label} · {format(points[i].value)}
            </title>
          </circle>
        ))}
      </svg>
      <div className="sub flex justify-between">
        <span>{points[0].label}</span>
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

export function Visuals({ c }: { c: Core }) {
  const {
    data,
    span: [a, b],
    now,
  } = c;
  const [selected, pick] = useState("");
  const [past, setPast] = useState<{ day: string; finish: string }[]>([]),
    [status, setStatus] = useState("");
  const activities = c.rows.filter((r) => !r.job.group),
    job =
      activities.find((r) => r.job.id === selected)?.job ?? activities[0]?.job;
  const step =
    c.period === "Hour"
      ? 10
      : c.period === "Day"
        ? 60
        : Math.max(1, Math.ceil((b - a) / (31 * DAY))) * DAY;
  const slots = Array.from({ length: Math.ceil((b - a) / step) }, (_, i) => {
    const start = a + step * i,
      end = Math.min(b, start + step);
    return {
      start,
      end,
      label:
        step < DAY
          ? stamp(start).slice(11)
          : date(start).slice(5) +
            (step > DAY ? " to " + date(end - 1).slice(5) : ""),
    };
  });
  const outputs = data.events.filter(
    (e) => e.kind === "output" && e.activity === job?.id,
  );
  const clock = workClock(data.plan);
  const productivity = job
    ? slots.flatMap(({ start, end, label }) => {
        const minutes = clock.between(job, start, Math.min(end, now));
        if (!minutes) return [];
        const value = num(
          (outputs.reduce(
            (n, e) =>
              n +
              (wall(e.recorded_at) >= start && wall(e.recorded_at) < end
                ? Number(e.qty)
                : 0),
            0,
          ) *
            60) /
            minutes,
        );
        return [{ label, value }];
      })
    : [];
  const outlook = c.forecast.filter((r) => !r.job.group);
  const finish = outlook.length ? Math.max(...outlook.map((t) => t.end)) : null;
  const months = new Map<
    string,
    {
      last: (typeof data.history)[number];
      count: number;
      frozen: number;
      delivered: number;
    }
  >();
  for (const s of data.history) {
    const m = s.day.slice(0, 7),
      prev = months.get(m);
    months.set(m, {
      last: s,
      count: (prev?.count ?? 0) + 1,
      frozen: (prev?.frozen ?? 0) + s.frozen,
      delivered: (prev?.delivered ?? 0) + s.delivered,
    });
  }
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
  ].sort((x, y) => (x.due_date ?? "").localeCompare(y.due_date ?? ""));
  const countdown = (due: string) => {
    const n = (minute(due) - minute(c.today)) / DAY;
    return n === 0 ? "Today" : n < 0 ? -n + "d overdue" : n + "d left";
  };
  const history = past
    .filter((p) => minute(p.day) >= a && minute(p.day) < b)
    .map((p) => ({ label: p.day, value: minute(p.finish) }));
  if (finish && now >= a && now < b)
    history.push({ label: "Today", value: minute(date(finish)) });
  return (
    <>
      <Stats
        items={{
          "Current forecast": finish ? pretty(finish) : "—",
          Target: data.target ?? "—",
          "Activity completions":
            outlook.filter((r) => r.progress >= 100).length +
            " / " +
            outlook.length,
          "Current warnings": outlook.filter((r) => r.issues.length).length,
        }}
      />
      <Box title="Milestone countdowns" hint="Calendar days from today">
        <Grid
          headers={["Milestone", "Due", "Status", "Countdown"]}
          rows={milestones.map((m) => [
            m.name,
            m.due_date,
            m.status,
            m.status === "completed"
              ? "Done"
              : m.due_date
                ? countdown(m.due_date)
                : "—",
          ])}
        />
      </Box>
      <Building c={c} />
      <Box
        title="Labour and equipment heatmaps"
        hint={
          "Recorded active hours from " +
          pretty(a) +
          " to " +
          pretty(b) +
          ". Colour shows active share of elapsed time in each column. Equipment idle hours appear separately."
        }
      >
        <Grid
          headers={[
            "Resource",
            "Active h",
            "Idle h",
            ...slots.map((s) => s.label),
          ]}
          rows={data.resources.map((r) => {
            const logs = data.events.filter((e) => e.resource === r.id),
              t = resourceTime(logs, r.id, a, b, now);
            return [
              r.name + " · " + r.code + " · " + r.type,
              num(t.active / 60),
              r.type === "worker" ? "—" : num(t.idle / 60),
              ...slots.map((s) => {
                if (s.start >= now) return "—";
                const q = resourceTime(logs, r.id, s.start, s.end, now);
                return heat(
                  q.active / (Math.min(now, s.end) - s.start),
                  num(q.active / 60) + "h",
                );
              }),
            ];
          })}
          empty="Add resources in Site execution or Labour."
        />
        {!data.hr && (
          <p className="sub">
            Labour visibility requires labour management access.
          </p>
        )}
      </Box>
      <Box
        title="Productivity trend"
        hint="Output per elapsed shift hour in the selected period, including zero-output working intervals."
      >
        <label className="mb-3">
          Activity
          <select value={job?.id ?? ""} onChange={(e) => pick(e.target.value)}>
            {activities.map((r) => (
              <option key={r.job.id} value={r.job.id}>
                {r.job.title}
              </option>
            ))}
          </select>
        </label>
        <Trend points={productivity} label={(job?.unit ?? "Units") + " / h"} />
      </Box>
      <Box
        title="Forecast history"
        hint="Load up to 90 closed days reconstructed from saved revisions, recorded quantities and daily progress. The live estimate appears when today is selected."
      >
        <button
          className="minor my-3"
          disabled={status === "Loading…"}
          onClick={async () => {
            setStatus("Loading…");
            try {
              const pts = await historyPoints(data.id);
              setPast(pts);
              setStatus(pts.length + " closed days loaded");
            } catch {
              setStatus("Unable to load history. Retry.");
            }
          }}
        >
          Load daily forecasts
        </button>{" "}
        {status}
        <Trend label="Projected finish" points={history} format={date} />
        <h3 className="my-3 font-semibold">Published finish dates</h3>
        <Trend
          label="Plan"
          format={date}
          points={data.versions
            .filter(
              (v) => wall(v.published_at) >= a && wall(v.published_at) < b,
            )
            .map((v) => ({
              label: "R" + v.revision + " · " + date(wall(v.published_at)),
              value: minute(v.planned_finish),
            }))}
        />
      </Box>
      <Box
        title="Monthly performance snapshots"
        hint="Each month uses the latest recorded day for progress and completion counts. PPC covers all frozen commitments in the recorded days."
      >
        <Grid
          headers={[
            "Month",
            "Days",
            "Through",
            "Approved progress",
            "Live completions",
            "PPC",
            "Revision",
          ]}
          rows={Array.from(months, ([m, s]) => [
            m,
            s.count,
            s.last.day,
            s.last.progress + "%",
            s.last.completed + " / " + s.last.total,
            pp(s.delivered, s.frozen),
            s.last.revision,
          ]).reverse()}
          empty="Snapshots begin after the first published day closes."
        />
      </Box>
    </>
  );
}
