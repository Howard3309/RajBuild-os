import { useState, useMemo, useEffect } from "react";
import { type Core } from "./shared";
import { type Plan, wall, solve, range } from "@/lib/control/schedule";
import { initialProgramme, liveRuns, pretty } from "@/lib/control/metrics";
import { projectBounds, progressAt } from "@/lib/control/visuals";

import { publishedRevision } from "./actions";
import { Visuals } from "./Visuals";

export function Monitoring({ c }: { c: Core }) {
  const { data } = c;
  const cutoff = c.span[1];
  const past = cutoff <= c.now;
  const version = past
    ? data.versions.findLast((v) => wall(v.published_at) < cutoff)?.revision
    : data.revision;
  const [saved, show] = useState<{
    id: string;
    version: number;
    plan?: Plan;
  }>();
  const older = version !== undefined && version !== data.revision;
  useEffect(() => {
    if (!older || !version) return;
    let cancel = false;
    publishedRevision(data.id, version)
      .then((plan) => {
        if (!cancel) show({ id: data.id, version, plan });
      })
      .catch(() => {
        if (!cancel) show({ id: data.id, version });
      });
    return () => {
      cancel = true;
    };
  }, [data.id, version, older]);
  const loading = older && (saved?.id !== data.id || saved.version !== version);
  const preview = useMemo(() => {
    if (
      loading ||
      (!past && data.revision) ||
      (!data.tasks.length && !data.revision)
    )
      return;
    if (older && !saved?.plan) return;
    try {
      if (past)
        return progressAt(data, cutoff, older ? saved?.plan : undefined);
      const plan = initialProgramme(data.tasks, data.links, data.calendar);
      const runs = liveRuns(plan, data.events, data.tasks);
      return {
        plan,
        runs,
        rows: solve(plan),
        forecast: solve(plan, runs, c.now),
        events: data.events,
        snap: undefined,
      };
    } catch {
      return null;
    }
  }, [data, cutoff, older, loading, saved, past, c.now]);
  if (loading) return <p role="status">Loading revision {version}…</p>;
  if (older && !saved?.plan)
    return (
      <p className="note">
        The historical revision could not be loaded. Select a different period
        or reload.
      </p>
    );
  if (past && data.revision && version === undefined)
    return (
      <p className="note">
        This period ends before the first publication. Choose a later period or
        Project.
      </p>
    );
  if (preview === null)
    return (
      <p className="note">
        Check task links and dates in Programme to build this view.
      </p>
    );
  let view = c;
  if (preview) {
    const bound = projectBounds(data, preview.rows, preview.forecast, c.now);
    view = {
      ...c,
      ...preview,
      now: past ? cutoff : c.now,
      data: {
        ...data,
        revision: version ?? 0,
        plan: preview.plan,
        events: preview.events,
      },
      span:
        c.period === "Project" ? range("Project", c.focus, ...bound) : c.span,
    };
  }
  return (
    <>
      {!data.revision && data.tasks.length > 0 && (
        <p className="note">
          Read-only preview from existing project tasks. Publish a programme to
          capture daily history and site events.
        </p>
      )}
      {past && (
        <p className="note">
          Through {pretty(cutoff - 1)} IST ·{" "}
          {version ? "Revision " + version : "Task preview"} ·{" "}
          {preview?.snap
            ? "Approved progress from " + preview.snap.day
            : "No earlier approved snapshot. Showing recorded site work only."}{" "}
          Milestone status and target dates are current.
        </p>
      )}
      <Visuals c={view} />
    </>
  );
}
