"use client";

import { useEffect, useRef, useState } from "react";
import { shortDate } from "@/lib/schedule";

export type ReportingDay = {
  day:string; progress:number|null; crew:number; concrete:number; steel:number; incidents:number;
};
const measures = [
  ["progress","Completion","%"], ["crew","Crew","people"], ["concrete","Concrete","m³"],
  ["steel","Steel","MT"], ["incidents","Incidents","reported"],
] as const;

export function SiteChart({days}:{days:ReportingDay[]}) {
  const [metric,setMetric] = useState<typeof measures[number][0]>("progress");
  const chart = useRef<HTMLDivElement>(null);
  const latestDay = days.at(-1)?.day;
  useEffect(() => {
    if (chart.current) chart.current.scrollLeft = chart.current.scrollWidth;
  }, [latestDay]);
  const max = metric==="progress" ? 100 : Math.max(1,...days.map(d => Number(d[metric])));
  return <div className="p-5">
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
      {measures.map(([key,label,unit]) => {
        const snapshot = key==="progress" || key==="crew";
        const latest = days.findLast(d => d[key] !== null);
        const amount = snapshot ? latest?.[key] : days.reduce((sum,d) => sum + Number(d[key]),0);
        return <button type="button" key={key} aria-pressed={metric===key} onClick={() => setMetric(key)}
          className={`rounded-md border p-3 text-left ${metric===key ? "border-navy-900 bg-navy-900 text-white" : "border-line hover:bg-surface"}`}>
          <span className="block text-xs font-medium">{label}</span>
          <span className="text-lg font-semibold tabular-nums">{amount == null ? "—" : Number(amount).toLocaleString("en-IN",{maximumFractionDigits:2})}</span>
          <span className="ml-1 text-xs">{unit}</span>
          <span className="block text-xs opacity-80">{snapshot ? latest ? shortDate(latest.day) : "No estimate" : "Period total"}</span>
        </button>;
      })}
    </div>
    <div ref={chart} role="region" tabIndex={0} aria-label={`Daily ${metric}`} className="mt-4 overflow-x-auto">
      <div className="flex gap-2" style={{minWidth:days.length * 73}}>
        {days.map(d => <div key={d.day} className="min-w-0 flex-1 text-center text-xs tabular-nums">
          <div className="flex h-36 flex-col items-center justify-end border-b border-line bg-gradient-to-t from-slate-50 to-white">
            <span className="mb-1 font-medium">{d[metric] === null ? "—" : d[metric]}{metric==="progress" && d.progress !== null && "%"}</span>
            <div className={`w-2/3 max-w-16 rounded-t-sm ${metric==="incidents" ? "bg-crit" : "bg-teal-700"}`}
              style={{height:112 * Number(d[metric]) / max}} />
          </div>
          <time dateTime={d.day} className="mt-2 block text-ink-soft">{shortDate(d.day)}</time>
        </div>)}
      </div>
    </div>
    <p className="mt-3 text-xs text-ink-soft">Each column is a day with reports. Completion and crew use the latest reading that day. A dash means no reading.</p>
  </div>;
}
