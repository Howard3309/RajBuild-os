"use client";
import { useActionState, useState, type ReactNode } from "react";
import { formatINR, formatINRCompact, formatPaymentINR } from "@/lib/money";
import { isoDay, dayOf } from "@/lib/schedule";
import {
  cashFlow,
  reconcile,
  type Financials,
  type MatchData,
  type Point,
} from "@/lib/forecast";
import { answer, type Answers, type Topic } from "@/lib/analyst";
import { saveForecast } from "./actions";
import { Grid } from "../site/Boxes";

const button =
  "rounded-md bg-navy-900 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50";
const field =
  "max-w-full min-w-0 rounded-md border border-line bg-white px-3 py-2 text-sm";
export function Chart({
  points,
  today,
  money = false,
}: {
  points: Point[];
  today: string;
  money?: boolean;
}) {
  const [selection, choose] = useState<number | null>(null);
  const index = Math.min(
    selection ??
      Math.max(
        0,
        points.findIndex((p) => p.day === dayOf(today)),
      ),
    points.length - 1,
  );
  const point = points[index],
    start = points[0].day,
    days = Math.max(1, points.at(-1)!.day - start);
  const series = [
    {
      key: "planned",
      label: money ? "Planned value" : "Planned",
      color: "#43557b",
    },
    {
      key: "earned",
      label: money ? "Earned value" : "Reported",
      color: "#08765c",
    },
    ...(money
      ? [{ key: "actual" as const, label: "Actual cost", color: "#a4500b" }]
      : []),
  ] as const;
  const limit = Math.max(
    1,
    ...points.flatMap((p) => [p.planned, p.earned ?? 0, p.actual ?? 0]),
  );
  const x = (d: number) => 94 + ((d - start) / days) * 620,
    y = (value: number) => 208 - (184 * value) / limit;
  const label = (v: number | null) =>
    v === null ? "—" : money ? formatINRCompact(v) : Math.round(v) + "%";
  return (
    <div>
      <div className="flex flex-wrap items-center gap-3 text-xs font-semibold">
        <span>{isoDay(point.day)}</span>
        {series.map((item) => (
          <span style={{ color: item.color }} key={item.key}>
            {item.label}{" "}
            {money && point[item.key] !== null
              ? formatINR(point[item.key]!)
              : label(point[item.key])}
          </span>
        ))}
      </div>
      <svg
        className="my-2 w-full"
        viewBox="0 0 740 242"
        role="img"
        aria-label={money ? "Financial S-curve" : "Physical S-curve"}
        onPointerMove={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          const day =
            start +
            ((((e.clientX - r.left) * 740) / r.width - 94) / 620) * days;
          choose(
            points.reduce(
              (best, p, i) =>
                Math.abs(p.day - day) < Math.abs(points[best].day - day)
                  ? i
                  : best,
              0,
            ),
          );
        }}
      >
        {[0, 0.25, 0.5, 0.75, 1].map((f) => (
          <g key={f}>
            <path stroke="#dce2ea" d={"M94 " + y(limit * f) + "H714"} />
            <text fontSize="14" textAnchor="end" x="86" y={y(limit * f) + 4}>
              {label(limit * f)}
            </text>
          </g>
        ))}
        {[0, 0.5, 1].map((f) => (
          <text
            key={f}
            fontSize="14"
            x={x(start + days * f)}
            textAnchor={f === 1 ? "end" : "middle"}
            y="234"
          >
            {isoDay(Math.round(start + days * f))}
          </text>
        ))}
        <path
          stroke="#7e8ca1"
          strokeDasharray="4 4"
          d={"M" + x(point.day) + " 24V208"}
        />
        {series.map(({ key, color }) => (
          <g key={key}>
            <polyline
              stroke={color}
              strokeWidth="3.5"
              strokeDasharray={key === "planned" ? "7 4" : undefined}
              fill="none"
              points={points
                .filter((p) => p[key] !== null)
                .map((p) => x(p.day) + "," + y(p[key]!))
                .join(" ")}
            />
            {point[key] !== null && (
              <circle
                cx={x(point.day)}
                cy={y(point[key]!)}
                r="5"
                fill={color}
              />
            )}
          </g>
        ))}
      </svg>
      <input
        aria-label={money ? "Financial curve date" : "Physical curve date"}
        className="w-full accent-navy-900"
        type="range"
        min={0}
        max={points.length - 1}
        value={index}
        onChange={(e) => choose(Number(e.target.value))}
      />
      <button
        className="text-xs text-navy-700 underline"
        onClick={() => choose(null)}
      >
        Back to today
      </button>
    </div>
  );
}

export function Cash({
  today,
  finish,
  values: v,
}: {
  today: string;
  finish: string;
  values: Pick<Financials, "contract" | "ev" | "budget" | "due" | "remaining">;
}) {
  const [lag, setLag] = useState(30);
  const [collection, setCollection] = useState("");
  const [estimate, setEstimate] = useState("");
  const revenue =
    collection === ""
      ? v.contract === null
        ? null
        : Math.round(v.contract * ((v.budget - v.ev) / v.budget))
      : Math.round(Number(collection) * 100);
  const cost =
    estimate === "" ? v.remaining : Math.round(Number(estimate) * 100);
  const valid = (value: number | null) =>
    value !== null && value >= 0 && Number.isSafeInteger(value);
  const periods =
    valid(revenue) && valid(cost)
      ? cashFlow(today, finish, cost!, v.due, revenue!, lag)
      : [];
  return (
    <>
      <div className="mb-4 grid gap-3 text-sm font-semibold sm:grid-cols-3">
        <label>
          Future collections (₹)
          <input
            className={field + " mt-1 block w-full"}
            type="number"
            step=".01"
            min={0}
            placeholder={
              revenue === null
                ? "Enter expected receipts"
                : String(revenue / 100)
            }
            value={collection}
            onChange={(e) => setCollection(e.target.value)}
          />
        </label>
        <label>
          Remaining work cost (₹)
          <input
            className={field + " mt-1 block w-full"}
            type="number"
            min={0}
            step=".01"
            placeholder={
              cost === null ? "Enter remaining cost" : String(cost / 100)
            }
            value={estimate}
            onChange={(e) => setEstimate(e.target.value)}
          />
        </label>
        <label>
          Collection lag
          <select
            value={lag}
            onChange={(e) => setLag(Number(e.target.value))}
            className={field + " mt-1 block w-full"}
          >
            {[0, 15, 30, 45, 60, 90].map((n) => (
              <option key={n} value={n}>
                {n} days
              </option>
            ))}
          </select>
        </label>
      </div>
      {periods.length > 0 && (
        <p className="mb-3 text-sm">
          Peak funding gap{" "}
          <b>{formatINR(-Math.min(0, ...periods.map((w) => w.net)))}</b> ·
          Closing net <b>{formatINR(periods.at(-1)!.net)}</b>
        </p>
      )}
      <Grid
        headers={["Week starting", "Cash in", "Cash out", "Net to date"]}
        rows={periods.map((w) => [
          w.week,
          formatINR(w.incoming),
          formatINR(w.out),
          <span
            key="n"
            className={w.net < 0 ? "font-semibold text-crit" : "text-ok"}
          >
            {formatINR(w.net)}
          </span>,
        ])}
        empty="Enter the missing non-negative assumptions to see the cash forecast."
      />
      <p className="mt-3 text-xs leading-5 text-ink-soft">
        Scenario only, starting from zero cash. The default collection estimate
        uses the remaining share of contract value. Adjust for unpaid client
        balances. Remaining cost and collections spread evenly to {finish}, with
        collection lag added. Week one includes {formatPaymentINR(v.due)} of
        approved net payables. No separate future tax or retention flows. Inputs
        reset on refresh.
      </p>
    </>
  );
}
export function Save({
  project,
  operation,
  children,
  label,
  order,
}: {
  project: string;
  operation: string;
  children: ReactNode;
  label: string;
  order?: string;
}) {
  const [message, save, busy] = useActionState(saveForecast, "");
  return (
    <form action={save} className="my-2 flex flex-wrap items-center gap-2">
      <input type="hidden" name="project" value={project} />
      <input type="hidden" name="operation" value={operation} />
      {order && <input type="hidden" name="order" value={order} />}
      {children}
      <button className={button} disabled={busy}>
        {busy ? "Saving…" : label}
      </button>
      <span
        role="status"
        className={
          message === "Saved" ? "text-xs text-ok" : "text-xs text-crit"
        }
      >
        {message}
      </span>
    </form>
  );
}
export function Matching({
  data: d,
  project,
}: {
  data: MatchData;
  project: string;
}) {
  const [id, setId] = useState("");
  const order = d.orders.find((o) => o.id === id) ?? d.orders[0];
  if (!order) return <p>No issued purchase orders yet.</p>;
  const { links, lines, total, flags, difference } = reconcile(order, d);
  const availableReceipts = d.receipts.filter(
    (r) => !d.links.some((e) => e.receipt_id === r.id),
  );
  const invoices = d.bills.filter(
    (b) =>
      b.vendor_id === order.vendor_id &&
      b.status !== "REJECTED" &&
      !d.links.some((e) => e.bill_id === b.id),
  );
  const describe = (id: string) => {
    const r = d.receipts.find((r) => r.id === id),
      item = d.items.find((i) => i.id === r?.item_id);
    return r
      ? [
          r.reference || r.id.slice(0, 8),
          item?.name,
          r.quantity + " " + item?.unit,
          r.created_at.slice(0, 10),
        ].join(" · ")
      : "Missing receipt";
  };
  return (
    <div className="space-y-4 text-sm">
      <select
        className={field}
        aria-label="Purchase order"
        value={order.id}
        onChange={(e) => setId(e.target.value)}
      >
        {d.orders.map((o) => (
          <option key={o.id} value={o.id}>
            {o.po_number} ·{" "}
            {reconcile(o, d).flags.length ? "Review" : "Matched"}
          </option>
        ))}
      </select>
      <div className="rounded-md bg-surface p-4 leading-6">
        <strong className={flags.length ? "text-warn" : "text-ok"}>
          {flags.join(" · ") || "Matched"}
        </strong>
        <p>
          Order {formatPaymentINR(order.amount_paise)} · Taxable bills{" "}
          {formatPaymentINR(total)} · Difference {formatPaymentINR(difference)}
        </p>
      </div>
      <Grid
        headers={["Request line", "Ordered", "Received"]}
        rows={lines.map((l) => [
          l.description,
          l.quantity + " " + l.unit,
          l.received + " " + l.unit,
        ])}
      />
      <div key={order.id}>
        <h3 className="font-semibold">
          Link a whole receipt to its request line
        </h3>
        {availableReceipts.length && lines.length ? (
          <Save
            project={project}
            order={order.id}
            operation="receipt"
            label="Link receipt"
          >
            <select
              className={field}
              required
              name="line"
              aria-label="Request line"
              defaultValue=""
            >
              <option value="">Choose line</option>
              {lines.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.description} · {l.unit}
                </option>
              ))}
            </select>
            <select
              className={field}
              required
              name="receipt"
              aria-label="Receipt"
              defaultValue=""
            >
              <option value="">Choose receipt</option>
              {availableReceipts.map((r) => (
                <option key={r.id} value={r.id}>
                  {describe(r.id)}
                </option>
              ))}
            </select>
          </Save>
        ) : (
          <p className="my-2 text-ink-soft">
            No unlinked receipts or order lines.
          </p>
        )}
        <h3 className="mt-4 font-semibold">Link an invoice from this vendor</h3>
        {invoices.length ? (
          <Save
            project={project}
            order={order.id}
            operation="bill"
            label="Link invoice"
          >
            <select
              className={field}
              required
              name="bill"
              aria-label="Invoice"
              defaultValue=""
            >
              <option value="">Choose invoice</option>
              {invoices.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.bill_number} · {formatPaymentINR(b.taxable_paise)}
                </option>
              ))}
            </select>
          </Save>
        ) : (
          <p className="my-2 text-ink-soft">
            No unlinked invoices for this vendor.
          </p>
        )}
      </div>
      {links.map((e) => {
        const bill = d.bills.find((b) => b.id === e.bill_id);
        return (
          <div
            className="flex flex-wrap items-center justify-between gap-2 border-t border-line"
            key={e.id}
          >
            <span>
              {e.receipt_id
                ? describe(e.receipt_id) +
                  " → " +
                  lines.find((l) => l.id === e.line_id)?.description
                : bill?.bill_number +
                  " · " +
                  bill?.status +
                  " · " +
                  formatPaymentINR(bill?.taxable_paise ?? 0)}
            </span>
            <Save
              project={project}
              order={order.id}
              operation="unlink"
              label="Unlink"
            >
              <input name="link" value={e.id} type="hidden" />
            </Save>
          </div>
        );
      })}
    </div>
  );
}
const prompts: Record<Topic, string> = {
  schedule: "What is delaying handover?",
  progress: "How far behind plan is progress?",
  costs: "What is our CPI and SPI?",
  profit: "Will we make a profit?",
  cash: "What payments are due?",
  inventory: "Which materials will run out?",
  contractors: "Which contractor has the lowest score?",
  orders: "Which purchase orders do not match?",
  reports: "Summarise the latest weekly report",
};
export function Analyst({ facts }: { facts: Answers }) {
  const [q, set] = useState(""),
    [result, show] = useState("");
  return (
    <div>
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          show(answer(q, facts));
        }}
      >
        <input
          className={field + " flex-1"}
          value={q}
          required
          maxLength={320}
          aria-label="Management question"
          placeholder="Ask about this project"
          onChange={(e) => set(e.target.value)}
        />
        <button className={button}>Ask</button>
      </form>
      <div className="mt-3 flex flex-wrap gap-2">
        {(Object.keys(facts) as Topic[]).map((t) => (
          <button
            key={t}
            onClick={() => {
              set(prompts[t]);
              show(answer(prompts[t], facts));
            }}
            className="rounded-full bg-surface px-3 py-2 text-xs text-navy-700 hover:underline"
          >
            {prompts[t]}
          </button>
        ))}
      </div>
      {result && (
        <p
          role="status"
          className="mt-3 whitespace-pre-line rounded-md bg-navy-900 p-4 text-sm leading-6 text-white"
        >
          {result}
        </p>
      )}
    </div>
  );
}
