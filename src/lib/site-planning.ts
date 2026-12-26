import { dayOf, isoDay } from "./schedule";
import { workCalendar, type Calendar } from "./work-calendar";
export type Task = {
  id: string;
  title: string;
  start_date: string;
  end_date: string;
  status: string;
  progress_pct: number;
  parent_task_id: string | null;
};
export type Location = {
  id: string;
  tower: string;
  block: string;
  floor_name: string;
  unit_name: string;
};
export const pathName = (l: Location) =>
  [l.tower, l.block, l.floor_name, l.unit_name].filter(Boolean).join(" / ");
export type Booking = {
  id: string;
  task_id: string;
  worker_id: string | null;
  equipment_id: string | null;
  work_date: string;
  hours: number;
  actual_hours: number | null;
};
export type Requirement = {
  id: string;
  task_id: string;
  item_id: string;
  quantity: number;
  needed_on: string;
};
export type Item = {
  id: string;
  sku: string;
  name: string;
  unit: string;
  balance: number;
};
export type Movement = { task_id: string; item_id: string; quantity: number };
export function materialPlan(
  req: Requirement[],
  items: Item[],
  issues: Movement[],
  tasks: Task[],
) {
  const stock = new Map(items.map((i) => [i.id, Number(i.balance)]));
  const used = new Map<string, number>();
  for (const m of issues) {
    const key = m.task_id + ":" + m.item_id;
    used.set(key, (used.get(key) ?? 0) - Number(m.quantity));
  }
  return [...req]
    .sort(
      (a, b) =>
        a.needed_on.localeCompare(b.needed_on) || a.id.localeCompare(b.id),
    )
    .map((r) => {
      const item = items.find((i) => i.id === r.item_id),
        task = tasks.find((t) => t.id === r.task_id);
      const actual = used.get(r.task_id + ":" + r.item_id) ?? 0;
      const need =
        task?.status === "completed" ? 0 : Math.max(0, r.quantity - actual);
      const available = stock.get(r.item_id) ?? 0;
      stock.set(r.item_id, Math.max(0, available - need));
      return {
        ...r,
        item,
        task,
        actual,
        need,
        shortage: Math.max(0, need - available),
        variance: actual - (r.quantity * (task?.progress_pct ?? 0)) / 100,
      };
    });
}
export function weeks(
  start: string,
  calendar: Calendar,
  bookings: Booking[],
  tasks: Task[],
) {
  const cal = workCalendar(calendar);
  return Array.from({ length: 4 }, (_, i) => {
    const first = isoDay(dayOf(start) + 7 * i),
      last = isoDay(dayOf(first) + 6);
    const days = Math.max(0, cal.end(last) - cal.start(first) + 1);
    const slots = bookings.filter(
      (b) => first <= b.work_date && b.work_date <= last,
    );
    const open = tasks.filter(
      (t) =>
        t.status !== "completed" && t.start_date <= last && t.end_date >= first,
    );
    return {
      first,
      last,
      days,
      slots,
      open,
      labour: slots.reduce(
        (n, b) => n + (b.worker_id ? Number(b.hours) : 0),
        0,
      ),
      plant: slots.reduce(
        (n, b) => n + (b.equipment_id ? Number(b.hours) : 0),
        0,
      ),
    };
  });
}
export function productivity(qty: number, hours: number) {
  return hours > 0 ? qty / hours : null;
}
