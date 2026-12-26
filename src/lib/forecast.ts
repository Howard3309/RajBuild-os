import {
  type Activity,
  type Baseline,
  type Observation,
  tracking,
} from "./monitoring";
import { dayOf, isoDay } from "./schedule";
import { workCalendar } from "./work-calendar";

export type Head = { id: string; amount: string; tasks: string[] };
export type Posting = { d: string; cost: string; due: string; paid: string };
export type Point = {
  day: number;
  planned: number;
  earned: number | null;
  actual: number | null;
};
export function amount(value: string | number) {
  const n = Number(value);
  if (!Number.isSafeInteger(n) || n < 0)
    throw Error("Amount outside the supported paise range");
  return n;
}
export function costPlan(base: Baseline, heads: Head[]) {
  const cal = workCalendar(base.calendar);
  const parents = new Set(base.tasks.map((t) => t.parent_task_id));
  const leaves = base.tasks.filter((t) => !parents.has(t.id));
  if (!leaves.length || !heads.length) return null;
  const durations = new Map(
    leaves.map((t) => [t.id, cal.span(t.start_date, t.end_date)]),
  );
  const weights = new Map(leaves.map((t) => [t.id, 0]));
  let budget = 0,
    shared = 0;
  for (const h of heads) {
    const value = amount(h.amount);
    budget = amount(budget + value);
    const ids = h.tasks.filter((id) => durations.has(id));
    if (!ids.length) shared += value;
    const group = ids.length ? ids : Array.from(durations.keys());
    const sum = group.reduce((n, id) => n + durations.get(id)!, 0);
    let elapsed = 0,
      assigned = 0;
    // Cumulative rounding keeps the last paise in the plan.
    for (const id of group) {
      elapsed += durations.get(id)!;
      const next = Math.round(value * (elapsed / sum));
      weights.set(id, weights.get(id)! + (next - assigned));
      assigned = next;
    }
  }
  return budget ? { budget, weights, shared } : null;
}
export function earnedValue(
  base: Baseline,
  tasks: Activity[],
  events: Observation[],
  today: string,
  heads: Head[],
  postings: Posting[],
  contract: number | null,
) {
  const plan = costPlan(base, heads);
  if (!plan) return null;
  const { budget, weights, shared } = plan;
  const curve = tracking(base, tasks, events, today, weights);
  const now = dayOf(today);
  const entries = postings
    .filter((p) => p.d <= today)
    .sort((a, b) => a.d.localeCompare(b.d));
  let cost = 0,
    paid = 0,
    due = 0,
    i = 0;
  const points: Point[] = curve.points.map((p) => {
    while (i < entries.length && dayOf(entries[i].d) <= Math.min(now, p.day)) {
      const v = entries[i++];
      cost = amount(cost + amount(v.cost));
      paid = amount(paid + amount(v.paid));
      due = amount(due + amount(v.due));
    }
    return {
      day: p.day,
      planned: p.plannedValue,
      earned: p.earnedValue,
      actual: p.day <= now ? cost : null,
    };
  });
  const current = points.find((p) => p.day === now)!;
  const ev = current.earned ?? 0,
    pv = current.planned;
  const cpi = cost ? ev / cost : null,
    spi = pv ? ev / pv : null;
  const eac =
    cpi && cpi > 0 ? amount(Math.max(cost, Math.round(budget / cpi))) : null;
  const remaining = eac === null ? null : eac - cost;
  const profit = contract && eac !== null ? amount(contract) - eac : null;
  return {
    budget,
    shared,
    points,
    ev,
    pv,
    cost,
    paid,
    due,
    cpi,
    spi,
    eac,
    remaining,
    profit,
    contract,
    margin: profit !== null && contract ? (100 * profit) / contract : null,
    scopeChange: curve.added + curve.missing,
  };
}
export type Financials = NonNullable<ReturnType<typeof earnedValue>>;

// Model future operating cash only. Opening approved payables settle in week one.
// Planned collections trail future production by the scenario's collection lag.
export function cashFlow(
  today: string,
  finish: string,
  remaining: number,
  due: number,
  futureRevenue: number,
  lag: number,
) {
  const start = dayOf(today) + 1,
    days = Math.max(1, dayOf(finish) - start + 1);
  const cumulative = (value: number, day: number) =>
    Math.round(value * (Math.max(0, Math.min(days, day)) / days));
  let net = 0;
  return Array.from({ length: 13 }, (_, i) => {
    const first = i * 7,
      last = i === 12 ? Math.max(84, days + lag) : first + 7;
    const out =
      cumulative(remaining, last) -
      cumulative(remaining, first) +
      (i === 0 ? due : 0);
    const incoming =
      cumulative(futureRevenue, last - lag) -
      cumulative(futureRevenue, first - lag);
    net += incoming - out;
    return {
      week: i === 12 ? "Later" : isoDay(start + first),
      incoming,
      out,
      net,
    };
  });
}

export type Line = {
  id: string;
  request_id: string;
  description: string;
  unit: string;
  quantity: number;
};
export type Order = {
  id: string;
  request_id: string;
  vendor_id: string;
  po_number: string;
  amount_paise: number;
};
export type Evidence = {
  id: string;
  order_id: string;
  line_id: string | null;
  receipt_id: string | null;
  bill_id: string | null;
};
export type Receipt = {
  id: string;
  quantity: number;
  item_id: string;
  reference: string | null;
  created_at: string;
};
export type Bill = {
  id: string;
  vendor_id: string;
  bill_number: string;
  taxable_paise: number;
  status: string;
};
export type MatchData = {
  orders: Order[];
  lines: Line[];
  links: Evidence[];
  receipts: Receipt[];
  bills: Bill[];
  items: { id: string; unit: string; name: string }[];
};
export function reconcile(order: Order, data: MatchData) {
  const links = data.links.filter((e) => e.order_id === order.id);
  const bills = links
    .map((e) => data.bills.find((b) => b.id === e.bill_id))
    .filter((b): b is Bill => !!b);
  const total = bills
    .filter((b) => b.status !== "REJECTED")
    .reduce((n, b) => amount(n + amount(b.taxable_paise)), 0);
  const lines = data.lines
    .filter((l) => l.request_id === order.request_id)
    .map((line) => {
      const received =
        links
          .filter((l) => l.line_id === line.id)
          .reduce(
            (n, l) =>
              n +
              Math.round(
                1000 *
                  Number(
                    data.receipts.find((m) => m.id === l.receipt_id)
                      ?.quantity ?? 0,
                  ),
              ),
            0,
          ) / 1000;
      return { ...line, received };
    });
  const difference = total - amount(order.amount_paise);
  const flags: string[] = [];
  if (!lines.length) flags.push("Missing order lines");
  if (lines.some((l) => l.received < Number(l.quantity)))
    flags.push("Delivery short");
  if (lines.some((l) => l.received > Number(l.quantity)))
    flags.push("Over delivery");
  if (!bills.length) flags.push("No invoice");
  if (
    bills.some(
      (b) => b.vendor_id !== order.vendor_id || b.status === "REJECTED",
    )
  )
    flags.push("Invalid invoice");
  if (bills.some((b) => b.status === "PENDING_APPROVAL"))
    flags.push("Approval pending");
  if (difference) flags.push(difference > 0 ? "Over billed" : "Under billed");
  return { flags, lines, links, total, difference };
}
