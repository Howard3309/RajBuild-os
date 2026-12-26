import Link from "next/link";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { allOptions } from "@/lib/pagination";
import { daily, workCalendar } from "@/lib/work-calendar";
import {
  weeks,
  materialPlan,
  productivity,
  type Task,
} from "@/lib/site-planning";
import { Box, Grid, Select, num } from "./Boxes";
import { Form } from "./Forms";

export async function Resources({
  company,
  id,
  tasks,
  hr,
  manager,
  contracts,
  stock,
  start,
  today,
}: {
  company: string;
  id: string;
  tasks: Task[];
  hr: boolean;
  manager: boolean;
  contracts: boolean;
  stock: boolean;
  start: string;
  today: string;
}) {
  const db = await createSupabaseServerClient(),
    key = { company_id: company, project_id: id };
  const [
    people,
    equipment,
    slots,
    calendar,
    requirements,
    items,
    issues,
    output,
  ] = await Promise.all([
    hr
      ? allOptions((a, b) =>
          db
            .from("workers")
            .select("id,code,name", { count: "exact" })
            .match(key)
            .order("code")
            .order("id")
            .range(a, b),
        )
      : [],
    allOptions((a, b) =>
      db
        .from("site_equipment")
        .select("id,code,name,capacity,available", { count: "exact" })
        .match(key)
        .order("code")
        .order("id")
        .range(a, b),
    ),
    allOptions((a, b) =>
      db
        .from("resource_bookings")
        .select(
          "id,task_id,worker_id,equipment_id,work_date,hours,actual_hours",
          { count: "exact" },
        )
        .match(key)
        .order("work_date")
        .order("id")
        .range(a, b),
    ),
    db
      .from("schedule_calendars")
      .select("weekdays,holidays")
      .match(key)
      .maybeSingle(),
    stock
      ? allOptions((a, b) =>
          db
            .from("material_requirements")
            .select("id,task_id,item_id,quantity,needed_on", { count: "exact" })
            .match(key)
            .order("id")
            .range(a, b),
        )
      : [],
    stock
      ? allOptions((a, b) =>
          db
            .from("inventory_balances")
            .select("id,sku,name,unit,balance", { count: "exact" })
            .match(key)
            .order("id")
            .range(a, b),
        )
      : [],
    stock
      ? allOptions((a, b) =>
          db
            .from("stock_movements")
            .select("id,item_id,quantity,task_id", { count: "exact" })
            .match(key)
            .not("task_id", "is", null)
            .order("id")
            .range(a, b),
        )
      : [],
    contracts
      ? allOptions<{
          contractor: string;
          task_id: string;
          verified: number;
          hours: number;
          unit: string;
        }>((a, b) =>
          db
            .rpc(
              "contractor_output",
              { cid: company, pid: id },
              { count: "exact" },
            )
            .order("task_id")
            .range(a, b),
        )
      : [],
  ]);
  if (calendar.error) throw Error("Could not load working calendar");
  const cal = calendar.data ?? daily,
    axis = workCalendar(cal);
  const plan = weeks(start, cal, slots, tasks),
    materials = materialPlan(requirements, items, issues, tasks);
  const active = tasks
    .filter((t) => t.status !== "completed")
    .map((t) => ({
      id: t.id,
      title: t.title + " · " + t.start_date + " – " + t.end_date,
    }));
  const resources = [
    ...people.map((w) => ({
      id: "w:" + w.id,
      title: w.code + " · " + w.name,
      capacity: 8,
      available: true,
    })),
    ...equipment.map((e) => ({
      id: "e:" + e.id,
      title: e.code + " · " + e.name,
      capacity: Number(e.capacity),
      available: e.available,
    })),
  ];
  const keyOf = (b: (typeof slots)[number]) =>
    b.worker_id ? "w:" + b.worker_id : "e:" + b.equipment_id;
  const eligible = resources.filter(
    (r) => r.available && (r.id.startsWith("w:") ? hr : manager),
  );
  const booked = new Set(slots.map(keyOf));
  const loads = [
    ...resources,
    ...[...booked]
      .filter((k) => !resources.some((r) => r.id === k))
      .map((k) => ({
        id: k,
        title: "Worker " + k.slice(2, 10),
        capacity: 8,
        available: true,
      })),
  ];
  return (
    <>
      <Box
        title="Four-week look-ahead"
        hint="Approved task dates, planned hours and outstanding material needs. The selected start date controls the four weekly columns."
      >
        <form className="mb-4 flex items-end gap-3">
          <input name="tab" type="hidden" value="resources" />
          <label>
            From
            <input required type="date" name="date" defaultValue={start} />
          </label>
          <button className="rounded bg-navy-900 px-4 py-2 font-semibold text-white">
            Show 28 days
          </button>
        </form>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {plan.map((w, i) => {
            const needs = materials.filter(
              (r) =>
                w.first <= r.needed_on && r.needed_on <= w.last && r.need > 0,
            );
            return (
              <article key={w.first} className="rounded-lg bg-surface p-4">
                <p className="text-xs font-bold uppercase tracking-wide text-ink-faint">
                  Week {i + 1} · {w.days} working days
                </p>
                <h3 className="mt-1 font-semibold">
                  {w.first} – {w.last.slice(5)}
                </h3>
                <p className="my-2 text-lg font-bold">
                  {w.open.length} activities
                </p>
                {(hr || manager || contracts || !stock) && (
                  <p>
                    {num(w.labour)} labour h · {num(w.plant)} plant h
                  </p>
                )}
                <details className="mt-3">
                  <summary className="font-semibold">Task plan</summary>
                  {w.open.map((t) => (
                    <p key={t.id} className="mt-1">
                      {t.title} · {t.status.replaceAll("_", " ")} ·{" "}
                      {t.progress_pct}%
                    </p>
                  ))}
                </details>
                {stock && (
                  <div className="mt-2">
                    {needs.map((n) => (
                      <p
                        key={n.id}
                        className={n.shortage > 0 ? "text-crit" : ""}
                      >
                        {n.item?.name} · {num(n.need)} {n.item?.unit}
                        {n.shortage > 0 ? " · short " + num(n.shortage) : ""}
                      </p>
                    ))}
                  </div>
                )}
              </article>
            );
          })}
        </div>
      </Box>
      {manager && (
        <Box title="Equipment register">
          <Form project={id} op="equipment" label="Register equipment">
            <label>
              Asset code
              <input name="code" required maxLength={40} />
            </label>
            <label>
              Equipment name
              <input name="name" required maxLength={120} />
            </label>
            <label>
              Daily capacity (h)
              <input
                type="number"
                name="capacity"
                min=".25"
                max="24"
                step=".01"
                required
                defaultValue="8"
              />
            </label>
          </Form>
          <div className="mt-4">
            <Grid
              headers={["Code", "Name", "Hours/day", "Availability", "Action"]}
              rows={equipment.map((e) => [
                e.code,
                e.name,
                e.capacity,
                e.available ? "Available" : "Out of service",
                <Form
                  key={e.id}
                  project={id}
                  op="toggle"
                  label={e.available ? "Mark unavailable" : "Restore"}
                >
                  <input type="hidden" name="machine" value={e.id} />
                  <input
                    type="hidden"
                    name="available"
                    value={e.available ? "no" : "yes"}
                  />
                </Form>,
              ])}
            />
          </div>
        </Box>
      )}
      {(hr || manager) && (
        <Box
          title="Allocate resources"
          hint="Workers have eight planned hours per working day. Levelling fills the earliest free hours from the selected day through the scheduled task finish. No partial allocation is saved."
        >
          {eligible.length && active.length ? (
            <Form project={id} op="book" label="Reserve hours">
              <Select
                name="resource"
                label="Worker or equipment"
                options={eligible}
              />
              <Select name="task_id" label="Activity" options={active} />
              <label>
                First day
                <input
                  type="date"
                  name="first_day"
                  defaultValue={start}
                  required
                />
              </label>
              <label>
                Total hours
                <input
                  type="number"
                  name="requested"
                  required
                  min=".01"
                  max="10000"
                  step=".01"
                  defaultValue="8"
                />
              </label>
              <label>
                <input type="checkbox" name="level" defaultChecked /> Level
                across working days
              </label>
            </Form>
          ) : (
            <p>
              Set up an open activity and an available resource first.{" "}
              {hr && (
                <Link className="underline" href="/labour">
                  Register workers
                </Link>
              )}
            </p>
          )}
        </Box>
      )}
      {!!loads.length && (
        <Box
          title="Weekly workload"
          hint="Booked hours against working capacity. Unavailable machines with bookings need reassignment."
        >
          <Grid
            headers={["Resource", ...plan.map((w) => w.first)]}
            rows={loads.map((r) => [
              r.title,
              ...plan.map((w) => {
                const used = w.slots
                    .filter((b) => keyOf(b) === r.id)
                    .reduce((n, b) => n + Number(b.hours), 0),
                  max = r.available ? w.days * r.capacity : 0;
                return (
                  <div className="min-w-28" key={w.first}>
                    <span className={used > max ? "font-bold text-crit" : ""}>
                      {num(used)} / {num(max)} h
                    </span>
                    <div className="mt-1 h-2 overflow-hidden rounded bg-line">
                      <div
                        className={
                          "h-full " + (used > max ? "bg-crit" : "bg-ok")
                        }
                        style={{
                          width:
                            (used ? Math.min(100, (used / max) * 100) : 0) +
                            "%",
                        }}
                      />
                    </div>
                  </div>
                );
              }),
            ])}
          />
        </Box>
      )}
      {!!slots.length && (
        <Box
          title="Bookings and actual hours"
          hint="Log worked hours after recording attendance. Cancel unused bookings to free capacity."
        >
          <Grid
            headers={[
              "Date",
              "Resource",
              "Activity",
              "Planned",
              "Actual",
              "Record",
            ]}
            rows={slots.map((b) => {
              const t = tasks.find((t) => t.id === b.task_id),
                r = loads.find((r) => r.id === keyOf(b));
              const invalid =
                !t ||
                b.work_date < t.start_date ||
                b.work_date > t.end_date ||
                axis.end(b.work_date) < axis.start(b.work_date) ||
                !r?.available;
              return [
                b.work_date,
                r?.title,
                <span key="task" className={invalid ? "text-crit" : ""}>
                  {t?.title}
                  {invalid ? " · Review allocation" : ""}
                </span>,
                b.hours,
                b.actual_hours ?? "—",
                b.actual_hours === null && (b.worker_id ? hr : manager) ? (
                  <div key="actions" className="flex min-w-56 gap-2">
                    {b.work_date <= today && (
                      <Form op="hours" project={id} label="Log">
                        <input type="hidden" name="booking" value={b.id} />
                        <input
                          aria-label="Actual hours"
                          className="w-20"
                          name="worked"
                          type="number"
                          step=".01"
                          min="0"
                          max="24"
                          required
                        />
                      </Form>
                    )}
                    <Form op="hours" project={id} label="Cancel">
                      <input type="hidden" name="booking" value={b.id} />
                      <input type="hidden" name="worked" value="cancel" />
                    </Form>
                  </div>
                ) : (
                  "—"
                ),
              ];
            })}
          />
        </Box>
      )}
      {stock && (
        <Box
          title="Material plan and consumption"
          hint="Compare task issues with planned quantity × task progress. Shortage uses on-hand stock in need-date order. An issue deducts physical stock immediately."
        >
          {active.length && items.length ? (
            <Form op="require" project={id} label="Plan material">
              <Select name="task_id" label="Activity" options={active} />
              <Select
                name="item_id"
                label="Stock item"
                options={items.map((i) => ({
                  id: i.id,
                  title: i.sku + " · " + i.name + " (" + i.unit + ")",
                }))}
              />
              <label>
                Planned quantity
                <input
                  name="quantity"
                  type="number"
                  min=".001"
                  step=".001"
                  required
                />
              </label>
              <label>
                Needed by
                <input
                  required
                  name="needed_on"
                  type="date"
                  defaultValue={start}
                />
              </label>
            </Form>
          ) : (
            <p>
              Add an open task and{" "}
              <Link className="underline" href="/inventory">
                inventory item
              </Link>{" "}
              to start.
            </p>
          )}
          <div className="mt-5">
            <Grid
              headers={[
                "Activity",
                "Item",
                "Due",
                "Plan",
                "Issued",
                "Variance",
                "Shortage",
                "Issue from stock",
              ]}
              rows={materials.map((m) => [
                m.task?.title,
                m.item?.name + " · " + m.item?.unit,
                m.needed_on,
                num(m.quantity),
                num(m.actual),
                <span key="var" className={m.variance > 0 ? "text-crit" : ""}>
                  {num(m.variance)}
                </span>,
                num(m.shortage),
                <Form key={m.id} op="issue" project={id} label="Issue">
                  <input name="task_id" type="hidden" value={m.task_id} />
                  <input type="hidden" name="item_id" value={m.item_id} />
                  <input
                    type="number"
                    name="quantity"
                    required
                    min=".001"
                    step=".001"
                    className="w-24"
                    aria-label="Issue quantity"
                  />
                  <input
                    name="reference"
                    className="w-28"
                    placeholder="Reference"
                    aria-label="Reference"
                  />
                </Form>,
              ])}
            />
          </div>
        </Box>
      )}
      {contracts && (
        <Box
          title="Contractor productivity"
          hint="Accepted output per actual worker-hour on the assigned activity, over its full life."
        >
          <Grid
            headers={[
              "Contractor",
              "Activity",
              "Output",
              "Labour hours",
              "Output/hour",
            ]}
            rows={output.map((r) => {
              const rate = productivity(r.verified, r.hours);
              return [
                r.contractor,
                tasks.find((t) => t.id === r.task_id)?.title,
                num(r.verified) + " " + r.unit,
                r.hours,
                rate === null ? "Awaiting hours" : num(rate) + " " + r.unit,
              ];
            })}
          />
        </Box>
      )}
    </>
  );
}
