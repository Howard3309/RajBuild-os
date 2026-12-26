"use client";
import { useState } from "react";
import Link from "next/link";
import { Box, Grid } from "../projects/[id]/site/Boxes";
import { pp } from "@/lib/control/metrics";
export type Project = {
  id: string;
  name: string;
  targetEndDate: string | null;
  forecast?: string | null;
  risk?: string;
};
export type Summary = {
  project_id: string;
  revision: number;
  planned_finish: string;
  running: number | null;
  paused: number | null;
  planned: number | null;
  achieved: number | null;
  committed: number | null;
  met: number | null;
};
export function PortfolioTable({
  projects,
  summaries,
  sample = false,
}: {
  projects: Project[];
  summaries: Summary[];
  sample?: boolean;
}) {
  const [filter, change] = useState("All"),
    [query, search] = useState("");
  const byId = new Map(summaries.map((s) => [s.project_id, s]));
  const rows = projects.map((p) => {
    const s = byId.get(p.id);
    const late =
      !!p.targetEndDate &&
      !!s &&
      s.planned_finish.slice(0, 10) > p.targetEndDate;
    const warn =
      late ||
      ["At risk", "Late", "Check links", "Check dates"].includes(
        p.risk ?? "",
      ) ||
      !!s?.paused;
    return { p, s, warn, late };
  });
  const visible = rows.filter(
    ({ p, s, warn }) =>
      p.name.toLowerCase().includes(query.trim().toLowerCase()) &&
      (filter === "All" ||
        (filter === "Needs attention"
          ? warn
          : filter === "Running"
            ? !!s?.running
            : filter === "Unpublished"
              ? !s
              : !!s?.paused)),
  );
  const total = (key: "met" | "committed" | "achieved" | "planned") =>
    visible.reduce((n, r) => n + (r.s?.[key] ?? 0), 0);
  return (
    <Box
      title="Executive portfolio monitoring"
      hint="The approved project schedule supplies the forecast. The execution plan supplies published finishes, running work and commitments. PPC covers the last seven closed days."
    >
      <div className="mb-3 flex flex-wrap gap-2">
        <input
          type="search"
          aria-label="Find project"
          placeholder="Find project"
          value={query}
          onChange={(e) => search(e.target.value)}
          className="min-w-0 max-w-full rounded-md border border-line px-3 py-2"
        />
        {["All", "Needs attention", "Running", "Paused", "Unpublished"].map(
          (f) => (
            <button
              key={f}
              aria-pressed={filter === f}
              onClick={() => change(f)}
              className={
                "cursor-pointer rounded-md px-3 py-2 text-sm font-semibold " +
                (filter === f
                  ? "bg-navy-900 text-white"
                  : "bg-surface text-navy-900")
              }
            >
              {f}
            </button>
          ),
        )}
      </div>
      <dl className="mb-4 grid grid-cols-2 gap-2 md:grid-cols-4">
        {Object.entries({
          "Visible projects": visible.length,
          "Needs attention": visible.filter((r) => r.warn).length,
          "Met today": total("achieved") + " / " + total("planned"),
          "7-day PPC": pp(total("met"), total("committed")),
        }).map(([k, v]) => (
          <div key={k} className="rounded-lg bg-surface p-3">
            <dt className="text-xs text-ink-soft">{k}</dt>
            <dd className="text-xl font-bold">{v}</dd>
          </div>
        ))}
      </dl>
      <Grid
        headers={[
          "Project",
          "Health",
          "Target",
          "Forecast",
          "Planned finish",
          "Running / paused",
          "Met today",
          "7-day PPC",
        ]}
        rows={visible.map(({ p, s, late, warn }) => [
          sample ? (
            p.name
          ) : (
            <Link
              key="project"
              className="font-bold underline"
              href={"/projects/" + p.id + "/control?tab=visuals"}
            >
              {p.name}
            </Link>
          ),
          <span
            key="risk"
            className={warn ? "font-bold text-warn" : "text-ink"}
          >
            {late ? "Plan late" : s?.paused ? "Paused work" : (p.risk ?? "—")}
          </span>,
          p.targetEndDate ?? "—",
          p.forecast ?? "—",
          s ? (
            <span key="plan" className={late ? "text-crit" : ""}>
              {s.planned_finish.slice(0, 10)} · R{s.revision}
            </span>
          ) : (
            "Unpublished"
          ),
          (s?.running ?? 0) + " / " + (s?.paused ?? 0),
          (s?.achieved ?? 0) + " / " + (s?.planned ?? 0),
          <div key="ppc">
            {pp(s?.met ?? 0, s?.committed ?? 0)}
            {!!s?.committed && (
              <progress
                aria-label={p.name + " PPC"}
                className="block h-2 w-24 accent-teal-700"
                max={s.committed}
                value={s.met ?? 0}
              />
            )}
          </div>,
        ])}
        empty="No matching projects."
      />
    </Box>
  );
}
