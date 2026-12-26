import { useMemo, useState } from "react";
import { type Core, Box } from "./shared";
import { stamp } from "@/lib/control/schedule";
import { pretty } from "@/lib/control/metrics";
import { delayImpact } from "@/lib/control/visuals";
import { Gantt, Network } from "./Timeline";
export function ScheduleView({
  c,
  selected,
  choose,
}: {
  c: Core;
  selected: string;
  choose: (id: string) => void;
}) {
  const [delay, set] = useState(0);
  const row = c.rows.find((r) => r.job.id === selected);
  const current = c.forecast.find((r) => r.job.id === selected);
  const completed = !!current && current.progress >= 100;
  const impact = useMemo(() => {
    if (completed || !row || !delay) return null;
    try {
      return delayImpact(
        c.data.plan,
        c.runs,
        c.forecast,
        c.now,
        selected,
        delay,
      );
    } catch {
      return null;
    }
  }, [c.data.plan, c.runs, c.forecast, c.now, completed, selected, row, delay]);
  if (!row || !current)
    return (
      <p className="note">
        Add project activities or load a schedule in Programme to see the Gantt
        and dependency network.
      </p>
    );
  const delta = current.end - row.end;
  return (
    <>
      <Box
        title="Tracking Gantt"
        hint="Select an activity to inspect timing and trace its successors. Schedule edits stay in Programme."
      >
        <div className="mb-4 flex flex-wrap items-end gap-3">
          <label className="grow">
            Inspect activity
            <select value={selected} onChange={(e) => choose(e.target.value)}>
              {c.rows
                .filter((r) => !r.job.group)
                .map((r) => (
                  <option value={r.job.id} key={r.job.id}>
                    {r.code} · {r.job.title}
                  </option>
                ))}
            </select>
          </label>
          <button
            className="minor"
            onClick={() => {
              c.setFocus(stamp(row.begin));
              c.setPeriod("Day");
            }}
          >
            Show start
          </button>
          <button
            className="minor"
            onClick={() => {
              c.setFocus(stamp(current.end - 1));
              c.setPeriod("Hour");
            }}
          >
            Zoom to finish
          </button>
          <button onClick={() => c.setPeriod("Project")}>Fit project</button>
        </div>
        <p className="mb-3 rounded-lg bg-surface p-3 tabular-nums">
          <strong>
            {row.job.title} · {Math.round(current.progress)}%
          </strong>{" "}
          · Planned finish {pretty(row.end)} ·{" "}
          {completed ? "Finished" : "Forecast"} {pretty(current.end)} ·{" "}
          <b className={delta > 0 ? "text-crit" : "text-ok"}>
            {delta
              ? Math.abs(delta) + " min " + (delta > 0 ? "late" : "early")
              : "On time"}
          </b>
        </p>
        <Gantt
          core={c}
          rows={c.rows}
          editable={false}
          selected={selected}
          onClick={(j) => {
            if (j.group) {
              const group = c.rows.find((r) => r.job.id === j.id);
              const leaf = c.rows.find(
                (r) => !r.job.group && r.code.startsWith(group?.code + "."),
              );
              if (leaf) choose(leaf.job.id);
            } else choose(j.id);
          }}
        />
      </Box>
      <Box
        title="Delay simulator"
        hint="Add working time to the selected activity to see which finishes move after float, breaks and other dependencies. This simulation never changes the published programme."
      >
        <div className="flex flex-wrap items-end gap-3">
          <label className="grow">
            Extra working time for {row.job.title}
            <select
              value={completed ? 0 : delay}
              onChange={(e) => set(Number(e.target.value))}
              disabled={completed}
            >
              <option value={0}>Current forecast</option>
              {[15, 30, 60, 120, 240, 480, 960, 2400].map((n) => (
                <option key={n} value={n}>
                  {n < 60 ? n + " minutes" : n / 60 + " hours"}
                </option>
              ))}
            </select>
          </label>
          <button className="minor" onClick={() => set(0)}>
            Reset simulation
          </button>
        </div>
        {completed && (
          <p className="sub">Select unfinished work to simulate a delay.</p>
        )}
        {!!delay && !completed && !impact && (
          <p className="note">
            The scenario exceeds the available working calendar.
          </p>
        )}
        {impact && (
          <div role="status" className="mt-3 rounded-md bg-amber-50 p-3">
            <b>
              {impact.shifted.length} successor finishes move · Handover{" "}
              {pretty(impact.finish)} ·{" "}
              {impact.delta ? "+" + impact.delta + " elapsed min" : "No change"}
            </b>
            <p>{impact.shifted.map((t) => t.job.title).join(" · ")}</p>
          </div>
        )}
      </Box>
      <Network
        rows={impact ? c.forecast : c.rows}
        forecast={impact?.result ?? c.forecast}
        selected={selected}
        choose={choose}
        scenario={!!impact}
      />
    </>
  );
}
