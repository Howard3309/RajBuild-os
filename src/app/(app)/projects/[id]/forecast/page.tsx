import Link from "next/link";
import { notFound } from "next/navigation";
import { PageHeader } from "@/components/ui";
import { requireSession } from "@/lib/session";
import { can } from "@/lib/permissions";
import { listProjects } from "@/lib/projects";
import { indiaToday } from "@/lib/schedule";
import { monitor, tracking } from "@/lib/monitoring";
import { earnedValue, reconcile } from "@/lib/forecast";
import { formatINR, formatINRCompact } from "@/lib/money";
import { scores, detectRisks, stockGaps } from "@/lib/intelligence";
import type { Answers } from "@/lib/analyst";
import { Box, Grid } from "../site/Boxes";
import { readForecast } from "./data";
import { Analyst, Cash, Chart, Matching, Save } from "./Tools";

const index = (v: number | null) => (v === null ? "—" : v.toFixed(2));
const money = (v: number | null) => (v === null ? "—" : formatINR(v));
function Tiles({ values }: { values: Record<string, string> }) {
  return (
    <dl className="mb-5 grid grid-cols-2 gap-2 lg:grid-cols-4">
      {Object.entries(values).map(([k, v]) => (
        <div key={k} className="rounded-lg border border-line bg-white p-4">
          <dt className="text-xs font-medium text-ink-soft">{k}</dt>
          <dd className="mt-1 break-words text-lg font-bold tracking-tight">
            {v}
          </dd>
        </div>
      ))}
    </dl>
  );
}
export default async function Forecast({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ version?: string }>;
}) {
  const s = await requireSession(),
    { id } = await params;
  if (s.mode !== "live" || !can(s.grants, "projects.view", id)) notFound();
  const project = (await listProjects(s)).find((p) => p.id === id);
  if (!project) notFound();
  const today = indiaToday(),
    root = "/projects/" + id;
  const data = await readForecast(s, id, Number((await searchParams).version));
  const {
    access,
    baseline: base,
    tasks,
    events,
    calendar,
    matching,
    scopes,
    briefs,
  } = data;
  const schedule = monitor(tasks, data.links, today, calendar);
  const curve = base ? tracking(base, tasks, events, today) : null;
  const finance =
    base && access.finance
      ? earnedValue(
          base,
          tasks,
          events,
          today,
          data.allocation,
          data.ledger,
          project.contractValuePaise,
        )
      : null;
  const risks = detectRisks(
    schedule,
    today,
    calendar,
    project.targetEndDate,
    data.dpr
      ? {
          report: data.dpr.site_progress_pct,
          reportedOn: data.dpr.report_date,
          official: project.progressPct,
        }
      : null,
    data.materials,
  );
  const gaps = stockGaps(data.materials, today);
  const ranked = access.quality
    ? scores(scopes, tasks, data.reviews, today)
    : [];
  const name = (contractor: string) =>
    scopes.find((x) => x.contractor_id === contractor)?.contractors?.name ??
    "Unknown contractor";
  const cashScope = access.labour
    ? "Approved invoices and direct wages"
    : "Invoice-only scenario. Wages excluded by access";
  const alerts = risks.filter((r) => r.link === "#monitoring");
  const facts: Answers = {
    schedule:
      (schedule
        ? "Forecast " +
          schedule.finish +
          " · " +
          schedule.critical +
          " critical tasks. "
        : "No valid schedule. ") +
      alerts
        .slice(0, 4)
        .map((a) => a.title + ". " + a.detail)
        .join("\n"),
    progress:
      "Official " +
      project.progressPct +
      "%. " +
      (curve
        ? "Baseline plan " +
          curve.current.planned +
          "%, reported " +
          curve.current.actual +
          "%. "
        : "No locked schedule. ") +
      (risks.find((r) => r.title === "Progress discrepancy")?.detail ?? ""),
  };
  if (finance) {
    facts.costs =
      cashScope +
      ". Budget " +
      money(finance.budget) +
      ", planned " +
      money(finance.pv) +
      ", earned " +
      money(finance.ev) +
      ", actual " +
      money(finance.cost) +
      ". CPI " +
      index(finance.cpi) +
      " · SPI " +
      index(finance.spi) +
      ".";
    facts.profit =
      cashScope +
      ". " +
      (finance.eac === null
        ? "Positive earned value and cost are required for EAC."
        : "EAC " +
          money(finance.eac) +
          " against budget " +
          money(finance.budget) +
          ". Profit " +
          money(finance.profit) +
          " · Margin " +
          (finance.margin === null
            ? "unavailable"
            : finance.margin.toFixed(1) + "%"));
    facts.cash =
      cashScope +
      ". Paid " +
      money(finance.paid) +
      ", payable " +
      money(finance.due) +
      ", estimated remaining work " +
      money(finance.remaining) +
      ".";
  }
  if (access.stock)
    facts.inventory = gaps.length
      ? gaps
          .slice(0, 5)
          .map(
            (m) =>
              m.item?.name +
              " · " +
              Number(m.shortage.toFixed(3)) +
              " " +
              m.item?.unit +
              " short by " +
              m.needed_on,
          )
          .join("\n")
      : "No forecast shortage against registered requirements.";
  if (access.quality)
    facts.contractors = ranked.length
      ? ranked
          .slice(0, 5)
          .map(
            (r) =>
              name(r.id) +
              " · " +
              (r.score === null ? "Insufficient data" : r.score + "/100"),
          )
          .join("\n")
      : "No contractor-linked tasks.";
  if (access.manage)
    facts.reports =
      [briefs.find((b) => b.days === 1), briefs.find((b) => b.days === 7)]
        .filter((b) => !!b)
        .map(
          (b) =>
            (b.days === 1 ? "Daily · " : "Weekly · ") +
            b.body +
            (b.escalated ? " · Escalated" : ""),
        )
        .join("\n") || "No completed summaries yet.";
  if (matching)
    facts.orders =
      matching.orders
        .map((o) => ({ o, check: reconcile(o, matching) }))
        .filter((row) => row.check.flags.length)
        .slice(0, 6)
        .map(({ o, check }) => o.po_number + " · " + check.flags.join(", "))
        .join("\n") || "No open matching exceptions.";
  return (
    <div className="min-w-0 [&_button]:cursor-pointer">
      <PageHeader
        title="Forecast & alerts"
        subtitle={project.code + " · " + project.name + " · " + today + " IST"}
        action={
          <Link className="text-sm font-semibold underline" href={root}>
            Back to project
          </Link>
        }
      />
      <div className="mb-5 flex flex-wrap gap-4 text-sm font-semibold text-navy-700 underline">
        <a href="#risks">Risk register</a>
        <a href="#curves">S-curves</a>
        {access.finance && <a href="#finance">Earned value & cash</a>}
        {matching && <a href="#orders">Order matching</a>}
        {access.manage && <a href="#briefs">Management briefs</a>}
      </div>
      <Tiles
        values={{
          "Forecast handover": schedule?.finish ?? "—",
          "Critical activities": String(schedule?.critical ?? "—"),
          "Open alerts": String(risks.length),
          "Official progress": project.progressPct + "%",
        }}
      />
      {access.analyst && (
        <Box
          title="Ask about this project"
          hint="A local text classifier selects the closest supported topic and retrieves current project figures. Questions stay on this device."
        >
          <Analyst facts={facts} />
        </Box>
      )}
      <div id="risks">
        <Box
          title="Risk register"
          hint="Checks overdue and blocked tasks, projected slippage, and gaps of at least 10 percentage points. Restricted site and stock data appear only with access."
        >
          {!schedule && (
            <p className="mb-3 text-warn">
              Add tasks or resolve schedule conflicts before forecasting
              handover.
            </p>
          )}
          <Grid
            headers={["Priority", "Signal", "Evidence"]}
            rows={risks.map((r) => [
              <span
                key="priority"
                className={
                  r.severity === "critical"
                    ? "font-semibold text-crit"
                    : "font-semibold text-warn"
                }
              >
                {r.severity}
              </span>,
              <Link
                key="task"
                className="font-semibold underline"
                href={root + r.link}
              >
                {r.title}
              </Link>,
              r.detail,
            ])}
            empty="No alerts from available records."
          />
        </Box>
      </div>
      <div id="curves" className="mb-4 flex flex-wrap items-center gap-3">
        <h2 className="font-bold">Schedule baseline</h2>
        {data.versions.map((v) => (
          <Link
            key={v.version}
            href={"?version=" + v.version}
            className={
              "rounded-md border border-line px-3 py-2 text-sm " +
              (base?.version === v.version
                ? "bg-navy-900 text-white"
                : "bg-white")
            }
          >
            V{v.version} · {v.label}
          </Link>
        ))}
        {!base && (
          <Link
            href={root + "#monitoring"}
            className="text-sm font-semibold underline"
          >
            Lock a schedule baseline to start tracking
          </Link>
        )}
      </div>
      {curve && (
        <div className={finance ? "grid min-w-0 gap-x-4 xl:grid-cols-2" : ""}>
          <Box
            title="Physical S-curve"
            hint="Progress weighted by baseline working days."
          >
            <Chart
              key={"p" + base?.version}
              points={curve.points.map((p) => ({
                day: p.day,
                planned: p.planned,
                earned: p.actual,
                actual: null,
              }))}
              today={today}
            />
          </Box>
          {finance && (
            <Box
              title="Financial S-curve"
              hint="Planned and earned BOQ value against cumulative approved costs."
            >
              <Chart
                key={"f" + base?.version}
                money
                points={finance.points}
                today={today}
              />
            </Box>
          )}
        </div>
      )}
      {access.finance && (
        <div id="finance">
          <Box
            title="Earned value & profitability"
            hint={
              cashScope +
              ". Costs use taxable bill amounts by invoice date and authorised gross wages by period end. Net payments are tracked separately."
            }
          >
            {!finance ? (
              <p>
                Both a schedule baseline and a positive BOQ budget are required.
              </p>
            ) : (
              <>
                <div className="mb-4 rounded-lg bg-surface p-4 text-sm leading-6">
                  <strong>
                    {data.lock
                      ? "Budget locked on " + data.lock.locked_at.slice(0, 10)
                      : "Provisional · current revised BOQ"}
                  </strong>
                  <p>
                    BOQ amounts are split across linked baseline activities by
                    duration. {formatINR(finance.shared)} without a matching
                    activity is spread over all baseline work.
                  </p>
                  {finance.scopeChange > 0 && (
                    <p className="text-warn">
                      {finance.scopeChange} activities changed scope. Added work
                      is excluded and removed work retains its last progress.
                    </p>
                  )}
                  {access.lock && !data.lock && base && (
                    <details>
                      <summary className="cursor-pointer font-semibold underline">
                        Freeze budget for V{base.version}
                      </summary>
                      <p>
                        This permanently fixes the current BOQ and task
                        allocations for this baseline. Use a new baseline for
                        later revisions.
                      </p>
                      <Save
                        project={id}
                        operation="lock"
                        label="Confirm budget lock"
                      >
                        <input
                          type="hidden"
                          name="version"
                          value={base.version}
                        />
                      </Save>
                    </details>
                  )}
                </div>
                <Tiles
                  values={{
                    "Budget at completion": money(finance.budget),
                    "Planned value": money(finance.pv),
                    "Earned value": money(finance.ev),
                    "Actual cost": money(finance.cost),
                    "Cost index · CPI": index(finance.cpi),
                    "Schedule index · SPI": index(finance.spi),
                    "Cost variance": money(finance.ev - finance.cost),
                    "Schedule variance": money(finance.ev - finance.pv),
                    "Estimate at completion": money(finance.eac),
                    "Estimate to complete": money(finance.remaining),
                    "Forecast profit": money(finance.profit),
                    "Forecast margin":
                      finance.margin === null
                        ? "—"
                        : finance.margin.toFixed(1) + "%",
                  }}
                />
                <p className="text-xs leading-5 text-ink-soft">
                  CPI compares earned value with actual cost. SPI compares it
                  with planned value. Below 1 signals underperformance. EAC
                  divides budget by CPI, assuming current efficiency continues.
                  Profit uses contract value less EAC. A dash means the required
                  data is missing or a ratio is undefined.
                </p>
              </>
            )}
          </Box>
          {finance && (
            <Box
              title="12-week cash forecast"
              hint={
                "Recorded net payments " +
                formatINRCompact(finance.paid) +
                " · " +
                cashScope
              }
            >
              <Cash
                key={base?.version}
                today={today}
                finish={schedule?.finish ?? project.targetEndDate ?? today}
                values={{
                  remaining: finance.remaining,
                  due: finance.due,
                  contract: finance.contract,
                  ev: finance.ev,
                  budget: finance.budget,
                }}
              />
            </Box>
          )}
        </div>
      )}
      {matching && (
        <div id="orders">
          <Box
            title="Order, delivery & invoice matching"
            hint="Confirm the item identity when linking a receipt. Compare request quantities against receipts by line and PO amount against pre-tax invoices. This review does not approve or block payment."
          >
            <Matching project={id} data={matching} />
          </Box>
        </div>
      )}
      {access.stock && (
        <Box
          title="Forecast material shortages"
          hint="On-hand stock is allocated once in need-date order. Future deliveries are excluded until received."
        >
          <Grid
            headers={["Material", "Task", "Need by", "Lead time", "Shortfall"]}
            rows={gaps.map((g) => [
              g.item?.name,
              g.task?.title,
              g.needed_on,
              g.lead < 0 ? -g.lead + "d late" : g.lead + "d",
              Number(g.shortage.toFixed(3)) + " " + g.item?.unit,
            ])}
            empty="No uncovered material requirements."
          />
        </Box>
      )}
      {access.quality && (
        <Box
          title="Contractor performance"
          hint="60% on-time delivery and 40% accepted inspections. Overdue open tasks count as late. A score needs both a due task with known outcome and a decided inspection."
        >
          <Grid
            headers={["Contractor", "Activities", "On time", "Passed", "Score"]}
            rows={ranked.map((r) => [
              name(r.id),
              r.tasks,
              r.delivered + " / " + r.due,
              r.passed + " / " + r.decisions,
              r.score === null ? "Awaiting data" : r.score + "/100",
            ])}
            empty="Link a contractor to an activity to start scoring."
          />
        </Box>
      )}
      {access.manage && (
        <div id="briefs">
          <Box
            title="Management briefs"
            hint="Scheduled at 06:00 IST for active projects. Mondays include the previous week. Persistent risks, missed handover dates and tasks overdue by two days escalate to the owner in Notifications."
          >
            <Grid
              headers={["Period end", "Type", "Schedule", "Summary"]}
              rows={briefs.map((b) => [
                b.period_end,
                b.days === 1 ? "Daily" : "Weekly",
                b.escalated ? "Escalated" : b.risk ? "At risk" : "On track",
                b.body,
              ])}
              empty="No scheduled briefs recorded yet."
            />
          </Box>
        </div>
      )}
    </div>
  );
}
