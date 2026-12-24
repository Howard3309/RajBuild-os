import Link from "next/link";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { SiteChart, type ReportingDay } from "./SiteChart";
import { Panel } from "./ui";

export async function SiteActivity({ companyId, projectId, official, showLink = true }: {
  companyId:string; projectId:string; official:number; showLink?:boolean;
}) {
  const db = await createSupabaseServerClient();
  const {data,error} = await db.rpc("site_reporting_days",{p_company:companyId,p_project:projectId})
    .order("day");
  return <Panel className="mb-6">
    <header className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-5 py-4">
      <div><h2 className="font-semibold">Site progress</h2>
        <p className="text-xs text-ink-soft">Latest 14 reporting days · Official progress {official}%</p></div>
      {showLink && <Link href={`/dprs?project=${projectId}`} className="rounded-md bg-navy-900 px-4 py-2 text-sm font-semibold text-white">Daily reports</Link>}
    </header>
    {error || !Array.isArray(data) ? <p role="alert" className="p-5 text-crit">Could not load daily reports.</p>
      : data.length ? <SiteChart days={data as ReportingDay[]} />
      : <p className="p-5 text-sm text-ink-soft">Log a daily report to start tracking progress, crew size, materials and incidents.</p>}
  </Panel>;
}
