"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import { isOverdue, shortDate, timeline, type TimelineRow } from "@/lib/schedule";

const filters = ["All", "Overdue", "Blocked", "Completed"] as const;
function blocked(row: TimelineRow) {
  return row.status === "blocked" || row.status === "on_hold";
}

export function Gantt({ rows, today, title }: { rows: TimelineRow[]; today: string; title: string }) {
  const viewport = useRef<HTMLDivElement>(null);
  const labelCell = useRef<HTMLDivElement>(null);
  const [zoom, setZoom] = useState(1);
  const [filter, setFilter] = useState<typeof filters[number]>("All");
  const tests = {
    All: () => true,
    Overdue: (r: TimelineRow) => isOverdue(r,today),
    Blocked: blocked,
    Completed: (r: TimelineRow) => r.status === "completed",
  };
  const visible = rows.filter(tests[filter]);
  const axis = timeline(rows,today,zoom);
  return <section id="schedule" className="mb-6 min-w-0 scroll-mt-5 overflow-hidden rounded-lg border border-line bg-white">
    <header className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
      <div>
        <h2 className="font-semibold">{title}</h2>
        <p className="mt-1 text-xs text-ink-soft">Gantt chart · {shortDate(today)} IST · {rows.filter(r => !r.start && !r.end).length} unscheduled</p>
      </div>
      <div className="flex items-center gap-4">
      {axis && axis.today !== null && visible.length > 0 && <button type="button"
        className="text-sm font-medium text-navy-700 underline underline-offset-2"
        onClick={() => {
          const el = viewport.current;
          if (!el || !labelCell.current || axis.today === null) return;
          const fixed = labelCell.current.offsetWidth;
          el.scrollLeft = (el.scrollWidth - fixed) * axis.today / 100 - (el.clientWidth - fixed) / 2;
        }}>Go to today</button>}
      <label className="text-sm text-ink-soft">Zoom
        <select value={zoom} onChange={e => setZoom(Number(e.target.value))} className="ml-2 rounded border border-line bg-white px-3 py-1.5 text-ink">
          <option value={1}>Fit</option><option value={2}>2×</option><option value={4}>4×</option>
        </select>
      </label>
      </div>
    </header>
    <div className="flex flex-wrap gap-2 px-5 pb-4">
      {filters.map(f => <button type="button" key={f} aria-pressed={filter===f} onClick={() => setFilter(f)}
        className={`rounded-full px-3 py-1.5 text-xs font-medium ${filter===f ? "bg-navy-900 text-white" : "bg-surface text-ink-soft hover:bg-slate-200"}`}>
        {f === "Blocked" ? "Blocked / on hold" : f} · {rows.filter(tests[f]).length}
      </button>)}
    </div>
    {visible.length === 0 ? <p className="border-t border-line px-5 py-6 text-sm text-ink-soft">
      {rows.length ? "No items match this filter." : "No milestones have been scheduled."}
    </p> : <div ref={viewport} className="max-h-[34rem] overflow-auto border-y border-line" tabIndex={0} role="region" aria-label={title}>
      <div style={{minWidth: 200 + 600 * zoom}}>
        <div className="sticky top-0 z-20 flex border-b border-line bg-surface text-xs font-medium text-ink-soft">
          <div ref={labelCell} className="sticky left-0 z-10 w-48 shrink-0 border-r border-line bg-surface px-4 py-3">Schedule · progress</div>
          <div className="relative flex-1 overflow-hidden">
            {axis?.ticks.map(t => <span className="absolute top-3 whitespace-nowrap pl-2" key={t.left} style={{left:t.left+"%"}}>{t.label}</span>)}
            {!axis && <span className="absolute left-4 top-3">Dates pending</span>}
          </div>
        </div>
        {visible.map(r => {
          const pos = axis?.position(r);
          const late = isOverdue(r,today);
          const color = r.status==="completed" ? "bg-ok" : blocked(r) ? "bg-crit" : late ? "bg-warn" : "bg-navy-700";
          const dates = [r.start && shortDate(r.start), r.end && shortDate(r.end)].filter(Boolean).join(" – ");
          return <div key={r.id} className="flex border-b border-line last:border-0">
            <div className="sticky left-0 z-10 w-48 shrink-0 border-r border-line bg-white px-4 py-3">
              <div className="break-words text-sm font-semibold">{r.href ? <Link href={r.href} className="text-navy-700 underline underline-offset-2">{r.name}</Link> : r.name}</div>
              <p className="text-xs text-ink-soft">{!r.start && r.end ? "Due " : r.start && !r.end ? "Start " : ""}{dates || "No dates"}</p>
              <p className={`mt-1 text-xs font-semibold capitalize ${blocked(r) ? "text-crit" : late ? "text-warn" : "text-ink-soft"}`}>
                {r.status.replaceAll("_"," ")}{r.progress !== null && ` · ${r.progress}%`}{late && " · Overdue"}
              </p>
            </div>
            <div className="relative flex flex-1 items-center overflow-hidden" aria-hidden="true">
              {axis?.ticks.map(t => <span key={t.left} className="absolute inset-y-0 border-l border-line" style={{left:t.left+"%"}} />)}
              {pos ? pos.width ? <div title={r.name + " · " + dates} className={`absolute h-6 min-w-1 overflow-hidden rounded ${color}`}
                style={{left:pos.left+"%",width:pos.width+"%"}}>
                <div className="absolute inset-0 bg-white/75" />
                <div className={`absolute inset-y-0 left-0 ${color}`} style={{width:(r.progress ?? 0)+"%"}} />
              </div> : <span title={dates} className={`absolute size-3 -translate-x-1/2 rotate-45 rounded-sm ${color}`} style={{left:pos.left+"%"}} />
              : <span className="relative ml-4 bg-white text-xs text-ink-faint">Dates pending</span>}
              {axis && axis.today !== null && <span title="Today" className="absolute inset-y-0 border-l-2 border-dashed border-orange-600" style={{left:axis.today+"%"}} />}
            </div>
          </div>;
        })}
      </div>
    </div>}
    <footer className="flex flex-wrap items-center gap-x-5 gap-y-2 px-5 py-3 text-xs text-ink-soft">
      <span><span className="mr-2 inline-block h-2 w-8 rounded-sm bg-navy-300"><span className="block h-full w-1/2 bg-navy-700"/></span>Progress within planned dates</span>
      <span>◆ Single date</span>{axis && axis.today !== null && <span className="border-l-2 border-dashed border-orange-600 pl-2">Today</span>}
    </footer>
  </section>;
}
