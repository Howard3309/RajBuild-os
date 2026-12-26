import { useId, useState, useRef, useEffect } from "react";
import {
  range,
  stamp,
  date,
  downstream,
  type Row,
  type Job,
} from "@/lib/control/schedule";
import { pretty } from "@/lib/control/metrics";
import { type Core, Box } from "./shared";
export function Gantt({
  core: c,
  rows,
  editable,
  selected,
  onClick,
  move,
}: {
  core: Core;
  rows: Row[];
  editable: boolean;
  selected: string;
  onClick: (j: Job) => void;
  move?: (j: Job, s: string) => void;
}) {
  const [drag, pick] = useState<{
    id: string;
    from: number;
    delta: number;
  } | null>(null);
  const [start, end] = move
    ? range(
        c.period,
        c.focus,
        Math.min(...rows.map((r) => r.begin)),
        Math.max(...rows.map((r) => r.end), ...c.forecast.map((r) => r.end)),
      )
    : c.span;
  const ticks = {
    Hour: 12,
    Day: 24,
    Week: 7,
    Month: 8,
    Quarter: 12,
    Project: 10,
  }[c.period];
  const width =
    ticks * (c.period === "Day" ? 54 : c.period === "Week" ? 137 : 108);
  const x = (t: number) =>
    Math.max(0, Math.min(width, ((t - start) / (end - start)) * width));
  const projections = new Map(c.forecast.map((r) => [r.job.id, r]));
  const [only, filter] = useState(false);
  const shown = rows.filter(
    (t) =>
      !only ||
      (t.end > start && t.begin < end) ||
      ((projections.get(t.job.id)?.begin ?? Infinity) < end &&
        (projections.get(t.job.id)?.end ?? -Infinity) > start),
  );
  const viewport = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (move || !selected || !viewport.current) return;
    const root = viewport.current;
    const chosen = root.querySelector<HTMLElement>("[data-inspecting]");
    if (!chosen) return;
    const area = root.getBoundingClientRect();
    const item = chosen.getBoundingClientRect();
    if (item.bottom > area.bottom || item.top < area.top + 42)
      root.scrollTop += item.top - area.top - 92;
    const bar = chosen.querySelector(
      "button.bar,button[aria-label^='Inspect forecast']",
    );
    if (bar) {
      const rect = bar.getBoundingClientRect();
      const fixed =
        chosen.firstElementChild?.getBoundingClientRect().width ?? 0;
      if (rect.left < area.left + fixed || rect.left > area.right - 30)
        root.scrollLeft += rect.left - area.left - fixed - 20;
    }
  }, [move, selected, start, end, only]);
  const affected = downstream(rows, selected);
  const toTime = (dx: number) => Math.round((dx * (end - start)) / width);
  return (
    <>
      <div className="mb-2 flex flex-wrap justify-between gap-2">
        <span className="sub">
          Programme in navy · Forecast in green or red · {pretty(start)} to{" "}
          {pretty(end)}
        </span>
        <label>
          <input
            type="checkbox"
            checked={only}
            onChange={(e) => filter(e.target.checked)}
          />{" "}
          In this window only
        </label>
      </div>
      {drag && (
        <div className="tag">
          Move to{" "}
          {pretty(
            rows.find((t) => t.job.id === drag.id)!.begin + toTime(drag.delta),
          )}{" "}
          IST
        </div>
      )}
      <div
        ref={viewport}
        className="over rb-timeline rounded-lg border border-line"
      >
        <div style={{ width: "calc(" + width + "px + var(--label-width))" }}>
          <div className="sticky top-0 z-20 flex h-10 bg-surface text-xs font-semibold">
            <div className="sticky left-0 z-10 w-[var(--label-width)] shrink-0 border-r border-line bg-surface p-3">
              Work breakdown
            </div>
            {Array.from({ length: ticks }, (_, i) => {
              const at = Math.round(start + (i * (end - start)) / ticks);
              return (
                <div
                  key={i}
                  className="border-r border-line px-1 py-3 text-center"
                  style={{ width: width / ticks }}
                >
                  {["Hour", "Day"].includes(c.period)
                    ? stamp(at).slice(11)
                    : date(at)}
                </div>
              );
            })}
          </div>
          {shown.map((r) => {
            const live = projections.get(r.job.id);
            const offset = r.job.id === drag?.id ? drag.delta : 0;
            const title = r.code + " " + r.job.title;
            return (
              <div
                key={r.job.id}
                data-inspecting={r.job.id === selected || undefined}
                className="flex h-[64px] border-t border-line"
              >
                <div
                  className={
                    "sticky left-0 z-10 w-[var(--label-width)] border-r border-line pr-2 pt-2 " +
                    (r.job.id === selected
                      ? "bg-warn-bg"
                      : affected.has(r.job.id)
                        ? "bg-ok-bg"
                        : "bg-white")
                  }
                  style={{ paddingLeft: 8 + Math.min(r.depth, 6) * 10 }}
                >
                  <button
                    style={{ padding: 0, color: "#163459", background: "none" }}
                    className="block max-w-full truncate text-left"
                    title={title}
                    onClick={() => onClick(r.job)}
                  >
                    {title}
                  </button>
                  <span className="block text-[11px] text-ink-soft">
                    {pretty(r.begin).slice(5)} → {pretty(r.end).slice(5)}
                  </span>
                </div>
                <div
                  className="relative overflow-hidden"
                  style={{
                    width,
                    background:
                      "repeating-linear-gradient(to right,#f8fafc 0,#f8fafc " +
                      (width / ticks - 1) +
                      "px,#dfe5ed " +
                      (width / ticks - 1) +
                      "px,#dfe5ed " +
                      width / ticks +
                      "px)",
                  }}
                >
                  {c.now >= start && c.now < end && (
                    <div
                      className="absolute inset-y-0 border-l-2 border-amber-500"
                      style={{ left: x(c.now) }}
                    />
                  )}
                  {r.end > start && r.begin < end && (
                    <button
                      type="button"
                      aria-label={
                        (editable ? "Move " : "Inspect ") + r.job.title
                      }
                      title={
                        title + " · " + pretty(r.begin) + " → " + pretty(r.end)
                      }
                      className="bar"
                      style={{
                        top: 11,
                        left: x(r.begin) + offset,
                        width: x(r.end) - x(r.begin),
                        background: r.job.group
                          ? "#8695ac"
                          : selected === r.job.id
                            ? "#c98014"
                            : "#213e68",
                        cursor: editable && !r.job.group ? "grab" : "pointer",
                      }}
                      onPointerDown={(e) => {
                        if (!editable || r.job.group) return;
                        e.currentTarget.setPointerCapture(e.pointerId);
                        pick({ id: r.job.id, from: e.clientX, delta: 0 });
                      }}
                      onPointerMove={(e) => {
                        if (drag?.id === r.job.id)
                          pick({ ...drag, delta: e.clientX - drag.from });
                      }}
                      onPointerCancel={() => pick(null)}
                      onPointerUp={(e) => {
                        if (drag?.id === r.job.id) {
                          const dx = e.clientX - drag.from;
                          pick(null);
                          if (Math.abs(dx) >= 2)
                            move?.(r.job, stamp(r.begin + toTime(dx)));
                          else onClick(r.job);
                        } else onClick(r.job);
                      }}
                      onClick={(e) => {
                        if (e.detail === 0) onClick(r.job);
                      }}
                    />
                  )}
                  {live && live.end > start && live.begin < end && (
                    <button
                      type="button"
                      aria-label={"Inspect forecast " + r.job.title}
                      onClick={() => onClick(r.job)}
                      title={
                        "Forecast " +
                        pretty(live.end) +
                        " · " +
                        Math.round(live.progress) +
                        "%"
                      }
                      className="absolute top-9 h-3 min-w-1 rounded-sm"
                      style={{
                        padding: 0,
                        minHeight: "12px",
                        left: x(live.begin),
                        width: x(live.end) - x(live.begin),
                        background: live.end > r.end ? "#c64b32" : "#238066",
                      }}
                    />
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </>
  );
}
export function Network({
  rows,
  forecast,
  selected,
  choose,
  scenario = false,
}: {
  rows: Row[];
  forecast: Row[];
  selected: string;
  choose: (id: string) => void;
  scenario?: boolean;
}) {
  const marker = useId().replace(/:/g, "");
  const leaves = rows.filter((r) => !r.job.group);
  const late = new Map(forecast.map((f) => [f.job.id, f.end]));
  const active =
    leaves.find((r) => r.job.id === selected) ??
    leaves.find((r) => (late.get(r.job.id) ?? 0) > r.end) ??
    leaves[0];
  if (!active) return null;
  const affected = downstream(rows, active.job.id);
  const graph = new Map<string, { x: number; y: number }>();
  const cols = new Map<number, number>();
  let pending = leaves;
  while (pending.length) {
    const next: Row[] = [];
    for (const row of pending) {
      if (row.pre.some((l) => !graph.has(l.from))) {
        next.push(row);
        continue;
      }
      const x = Math.max(0, ...row.pre.map((l) => graph.get(l.from)!.x + 244)),
        y = cols.get(x) ?? 0;
      graph.set(row.job.id, { x, y });
      cols.set(x, y + 84);
    }
    if (next.length === pending.length) break;
    pending = next;
  }
  return (
    <Box
      title="Dependency network & delay propagation"
      hint={
        scenario
          ? "Simulated impact versus the current forecast. Red marks a later finish caused by the extra work. Amber marks successors with no additional delay."
          : "Select a node to trace successors. Amber shows exposure. Red means the live forecast finishes later than planned."
      }
    >
      <p className="mb-3 text-sm">
        <strong>{active.job.title}</strong> · {affected.size - 1} downstream ·{" "}
        {
          leaves.filter(
            (r) => affected.has(r.job.id) && (late.get(r.job.id) ?? 0) > r.end,
          ).length
        }{" "}
        {scenario ? "shifted in simulation" : "late"} including selected
        activity
      </p>
      <div className="over rounded-lg bg-surface">
        <svg
          role="group"
          aria-label="Activity dependency graph"
          width={Math.max(...cols.keys()) + 212}
          height={Math.max(...cols.values()) + 12}
        >
          <defs>
            <marker
              id={marker}
              viewBox="0 0 10 10"
              refX="9"
              refY="5"
              markerWidth="6"
              markerHeight="6"
              orient="auto-start-reverse"
            >
              <path d="M0 0L10 5L0 10Z" fill="#546787" />
            </marker>
          </defs>
          {leaves.flatMap((row) =>
            row.pre.map((l, i) => {
              const a = graph.get(l.from)!,
                b = graph.get(row.job.id)!;
              return (
                <g key={row.job.id + i}>
                  <path
                    d={
                      "M" +
                      (a.x + 190) +
                      " " +
                      (a.y + 38) +
                      "H" +
                      (a.x + 212) +
                      "V" +
                      (b.y + 38) +
                      "H" +
                      (b.x + 10)
                    }
                    fill="none"
                    stroke={affected.has(l.from) ? "#b35a0c" : "#7790ae"}
                    markerEnd={"url(#" + marker + ")"}
                  />
                  <text x={b.x - 23} y={b.y + 32} fontSize="10">
                    {l.type}
                  </text>
                  <title>{l.type + " · " + l.lag + " min"}</title>
                </g>
              );
            }),
          )}
          {leaves.map((row) => {
            const pos = graph.get(row.job.id)!,
              exposed = affected.has(row.job.id),
              delta = (late.get(row.job.id) ?? row.end) - row.end;
            return (
              <g
                key={row.job.id}
                role="button"
                tabIndex={0}
                aria-label={"Trace " + row.job.title}
                onKeyDown={(e) => {
                  if (e.key === "Enter") choose(row.job.id);
                }}
                onClick={() => choose(row.job.id)}
                transform={
                  "translate(" + (pos.x + 10) + " " + (pos.y + 10) + ")"
                }
                className="cursor-pointer"
              >
                <title>{row.job.title}</title>
                <rect
                  width={180}
                  height={58}
                  rx="7"
                  fill={delta > 0 ? "#ffede7" : exposed ? "#fff2cd" : "#fff"}
                  stroke={
                    active === row ? "#153659" : exposed ? "#d8a744" : "#c6d3de"
                  }
                  strokeWidth={active === row ? 2 : 1}
                />
                <text x={10} y={22} fontSize="12" fontWeight="600">
                  {(row.code + " " + row.job.title).slice(0, 24)}
                </text>
                <text x={10} y={43} fontSize="11">
                  {stamp(row.end).slice(5).replace("T", " ")}{" "}
                  {delta > 0 ? " · +" + delta + " min" : ""}
                </text>
              </g>
            );
          })}
        </svg>
      </div>
    </Box>
  );
}
