import Link from "next/link";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { allOptions } from "@/lib/pagination";
import { pathName, type Task } from "@/lib/site-planning";
import { Box, Grid, Select, num } from "./Boxes";
import { Form, Photo } from "./Forms";

export async function Field({
  tasks,
  company,
  id,
  manager,
  site,
  inspect,
  boq,
  contracts,
  evidence,
  user,
  today,
}: {
  tasks: Task[];
  company: string;
  id: string;
  manager: boolean;
  site: boolean;
  inspect: boolean;
  boq: boolean;
  contracts: boolean;
  evidence: boolean;
  user: string;
  today: string;
}) {
  const db = await createSupabaseServerClient(),
    key = { company_id: company, project_id: id };
  const [places, scopes, heads, companies, entries] = await Promise.all([
    allOptions((a, b) =>
      db
        .from("site_locations")
        .select("id,tower,block,floor_name,unit_name", { count: "exact" })
        .match(key)
        .order("tower")
        .order("block")
        .order("floor_name")
        .order("id")
        .range(a, b),
    ),
    allOptions((a, b) =>
      db
        .from("activity_scopes")
        .select(
          "task_id,location_id,head_id,uom,planned_qty,checklist,contractor_id",
          { count: "exact" },
        )
        .match(key)
        .order("task_id")
        .range(a, b),
    ),
    boq
      ? allOptions<{ id: string; title: string; cost_code: string }>((a, b) =>
          db
            .rpc("boq_register", { p_company: company }, { count: "exact" })
            .eq("project_id", id)
            .order("id")
            .range(a, b),
        )
      : [],
    contracts
      ? allOptions((a, b) =>
          db
            .from("contractors")
            .select("id,name", { count: "exact" })
            .eq("company_id", company)
            .eq("active", true)
            .order("name")
            .order("id")
            .range(a, b),
        )
      : [],
    site || inspect
      ? allOptions((a, b) =>
          db
            .from("site_measurements")
            .select(
              "id,task_id,note,work_date,quantity,photo_path,latitude,longitude,located_at,accuracy_m,decision,review,submitted_by,inspected_by,inspected_at,passed",
              { count: "exact" },
            )
            .match(key)
            .order("submitted_at", { ascending: false })
            .order("id")
            .range(a, b),
        )
      : [],
  ]);
  const used = new Set(scopes.map((s) => s.task_id));
  const eligible = tasks.filter(
    (t) => !used.has(t.id) && t.status === "planned",
  );
  const activities = scopes.map((s) => {
    const t = tasks.find((t) => t.id === s.task_id)!;
    const location = places.find((p) => p.id === s.location_id);
    const head = heads.find((h) => h.id === s.head_id);
    const contractor = companies.find((c) => c.id === s.contractor_id);
    const sum = (decision: string) =>
      entries
        .filter((m) => m.task_id === s.task_id && m.decision === decision)
        .reduce((v, m) => v + Number(m.quantity), 0);
    const verified = sum("verified"),
      pending = sum("pending");
    const left = Math.round((s.planned_qty - verified - pending) * 1000) / 1000;
    return {
      ...s,
      t,
      location,
      head,
      contractor,
      verified,
      pending,
      left,
      id: s.task_id,
      title: [
        t?.title,
        location && pathName(location),
        num(left) + " " + s.uom + " left",
      ].join(" · "),
    };
  });
  if (evidence)
    return (
      <>
        {site && (
          <Box
            title="Report measured work"
            hint="Enter only the new quantity. Pending submissions reserve their quantity until an independent inspector accepts or rejects them."
          >
            {activities.some((a) => a.left > 0) ? (
              <Form project={id} op="measure" label="Send to inspection">
                <Select
                  name="task_id"
                  label="Activity"
                  options={activities.filter((a) => a.left > 0)}
                />
                <label>
                  Work date
                  <input
                    name="work_date"
                    type="date"
                    defaultValue={today}
                    max={today}
                    required
                  />
                </label>
                <label>
                  New quantity
                  <input
                    name="quantity"
                    type="number"
                    min=".001"
                    step=".001"
                    required
                  />
                </label>
                <label>
                  Site note
                  <input name="note" minLength={2} maxLength={1000} required />
                </label>
                <Photo />
              </Form>
            ) : (
              <Link href={"?tab=floors"} className="underline">
                No open measurement balance. Check activity setup.
              </Link>
            )}
          </Box>
        )}
        <Box
          title={
            "Inspections · " +
            entries.filter((m) => m.decision === "pending").length +
            " pending"
          }
        >
          {!entries.length && <p>No measurements submitted yet.</p>}
          {[...entries]
            .sort(
              (a, b) =>
                Number(b.decision === "pending") -
                Number(a.decision === "pending"),
            )
            .map((m) => {
              const a = activities.find((t) => t.id === m.task_id);
              if (!a) return null;
              return (
                <article key={m.id} className="border-t border-line py-4">
                  <div className="flex flex-wrap justify-between gap-2">
                    <h3 className="font-semibold">
                      {m.work_date} · {a.t.title} · {num(m.quantity)} {a.uom}
                    </h3>
                    <span
                      className={
                        m.decision === "verified"
                          ? "text-ok"
                          : m.decision === "pending"
                            ? "text-warn"
                            : "text-crit"
                      }
                    >
                      {m.decision.toUpperCase()}
                    </span>
                  </div>
                  <p className="my-1 text-ink-soft">
                    {a.location && pathName(a.location)} · Submitted by{" "}
                    {m.submitted_by === user
                      ? "you"
                      : m.submitted_by.slice(0, 8)}
                  </p>
                  <p className="break-words">{m.note}</p>
                  {m.photo_path ? (
                    <p className="mt-2">
                      <a
                        target="_blank"
                        rel="noreferrer"
                        className="font-semibold underline"
                        href={"/projects/" + id + "/site/photo/" + m.id}
                      >
                        View private photo
                      </a>{" "}
                      · Device GPS {m.latitude}, {m.longitude} ±
                      {num(m.accuracy_m)} m ·{" "}
                      {new Date(m.located_at).toLocaleString("en-GB", {
                        timeZone: "Asia/Kolkata",
                      })}{" "}
                      IST
                    </p>
                  ) : (
                    <p className="text-xs text-ink-faint">No photo attached</p>
                  )}
                  {m.decision === "pending" ? (
                    inspect && m.submitted_by !== user ? (
                      <div className="mt-3 rounded-lg bg-surface p-4">
                        <Form
                          project={id}
                          op="review"
                          label="Record inspection"
                        >
                          <input type="hidden" name="entry" value={m.id} />
                          <fieldset className="w-full">
                            <legend className="mb-1 font-semibold">
                              Mark passed checks
                            </legend>
                            {a.checklist.map((c: string, i: number) => (
                              <label key={i}>
                                <input
                                  type="checkbox"
                                  name="pass"
                                  value={i + 1}
                                />{" "}
                                {c}
                              </label>
                            ))}
                          </fieldset>
                          <label>
                            Decision
                            <select name="decision" required defaultValue="">
                              <option value="">Choose…</option>
                              <option value="verify">Verify quantity</option>
                              <option value="reject">
                                Reject and release balance
                              </option>
                            </select>
                          </label>
                          <label>
                            Inspection notes
                            <input
                              required
                              minLength={2}
                              maxLength={500}
                              name="notes"
                            />
                          </label>
                        </Form>
                      </div>
                    ) : (
                      <p className="mt-2 text-warn">
                        Waiting for a different authorised inspector.
                      </p>
                    )
                  ) : (
                    <p className="mt-2">
                      Inspector {m.inspected_by?.slice(0, 8)} · {m.review} ·{" "}
                      {m.passed?.length}/{a.checklist.length} checks passed
                    </p>
                  )}
                </article>
              );
            })}
        </Box>
      </>
    );
  const levels = new Map<string, typeof places>();
  for (const p of places) {
    const k = [p.tower, p.block, p.floor_name].filter(Boolean).join(" / ");
    levels.set(k, [...(levels.get(k) ?? []), p]);
  }
  return (
    <>
      <Box
        title="Floor progress"
        hint="Each cell shows a unit or shared area. Progress is the mean of linked task percentages. Red indicates overdue or blocked work."
      >
        {!places.length && (
          <p>Add a tower or location below to start mapping work.</p>
        )}
        {[...levels]
          .sort(([a], [b]) => b.localeCompare(a, "en", { numeric: true }))
          .map(([level, units]) => (
            <div
              key={level}
              className="grid items-start gap-3 border-t border-line py-3 sm:grid-cols-[12rem_1fr]"
            >
              <h3 className="break-words font-semibold">{level}</h3>
              <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
                {units.map((p) => {
                  const list = activities.filter((a) => a.location_id === p.id);
                  const pct = list.length
                    ? Math.floor(
                        list.reduce((n, a) => n + a.t.progress_pct, 0) /
                          list.length,
                      )
                    : null;
                  const late = list.some(
                    (a) =>
                      a.t.status === "blocked" ||
                      (a.t.end_date < today && a.t.status !== "completed"),
                  );
                  return (
                    <details
                      key={p.id}
                      className={
                        "rounded-lg p-3 " +
                        (late
                          ? "bg-crit-bg text-crit"
                          : pct === 100
                            ? "bg-ok-bg text-ok"
                            : pct
                              ? "bg-warn-bg text-warn"
                              : "bg-surface")
                      }
                    >
                      <summary className="break-words font-semibold">
                        {p.unit_name || "Shared"} ·{" "}
                        {pct === null ? "Unassigned" : pct + "%"}
                        {late ? " · At risk" : ""}
                      </summary>
                      {list.map((a) => (
                        <p className="mt-1" key={a.id}>
                          {a.t.title} · {a.t.progress_pct}%
                        </p>
                      ))}
                    </details>
                  );
                })}
              </div>
            </div>
          ))}
      </Box>
      {manager && (
        <Box
          title="Add a location"
          hint="Enter the path from tower down to the level where work is planned. Leave trailing levels blank for shared work."
        >
          <Form project={id} op="location" label="Add location">
            {[
              ["tower", "Tower"],
              ["block", "Block"],
              ["floor_name", "Floor"],
              ["unit_name", "Unit"],
            ].map(([name, label]) => (
              <label key={name}>
                {label}
                <input name={name} maxLength={60} required={name === "tower"} />
              </label>
            ))}
          </Form>
        </Box>
      )}
      {manager && boq && (
        <Box
          title="Set up a measured activity"
          hint="Choose an unstarted leaf task. Once linked, verified quantities control progress and the target stays fixed. Use a separate task for each location."
        >
          {places.length && eligible.length && heads.length ? (
            <Form project={id} op="scope" label="Link activity">
              <Select name="task_id" label="Task" options={eligible} />
              <Select
                name="location_id"
                label="Location"
                options={places.map((p) => ({ id: p.id, title: pathName(p) }))}
              />
              <Select
                name="head_id"
                label="BOQ cost head"
                options={heads.map((h) => ({
                  id: h.id,
                  title: h.cost_code + " · " + h.title,
                }))}
              />
              {contracts && (
                <Select
                  name="contractor_id"
                  optional
                  label="Contractor"
                  options={companies.map((c) => ({ id: c.id, title: c.name }))}
                />
              )}
              <label>
                Planned quantity
                <input
                  type="number"
                  name="planned_qty"
                  step=".001"
                  min=".001"
                  required
                />
              </label>
              <label>
                Unit of measure
                <input name="uom" required placeholder="m²" maxLength={20} />
              </label>
              <label>
                Inspection checklist · one check per line
                <textarea
                  name="checklist"
                  rows={3}
                  required
                  defaultValue={
                    "Location and measurement confirmed\nQuality matches approved specification"
                  }
                />
              </label>
            </Form>
          ) : (
            <p>
              Requires a location, BOQ cost head and an unstarted task without
              subtasks.
            </p>
          )}
        </Box>
      )}
      <Box title="Measured activities">
        <Grid
          headers={[
            "Activity",
            "Location",
            "BOQ",
            "Target",
            ...(site || inspect ? ["Verified", "Pending"] : []),
            "Progress",
          ]}
          rows={activities.map((a) => [
            a.t.title,
            a.location && pathName(a.location),
            a.head?.cost_code ?? "Linked",
            num(a.planned_qty) + " " + a.uom,
            ...(site || inspect ? [num(a.verified), num(a.pending)] : []),
            a.t.progress_pct + "%",
          ])}
        />
      </Box>
    </>
  );
}
