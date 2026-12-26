import { useState, type FormEvent } from "react";
import { initialProgramme } from "@/lib/control/metrics";
import {
  constraints,
  newJob,
  hm,
  repeat,
  solve,
  schema,
  type Job,
  type Link,
  type Plan,
  type Row,
  type Span,
  stamp,
} from "@/lib/control/schedule";
import { type Core, Box, values, formClass } from "./shared";
import { Gantt, Network } from "./Timeline";

type Props = {
  core: Core;
  plan: Plan;
  change: (p: Plan) => void;
  dirty: boolean;
  discard: () => void;
  publish: () => Promise<boolean>;
};
const problem = (e: unknown) =>
  e instanceof Error ? e.message.slice(0, 300) : "Unable to apply change";
function Dependencies({
  links,
  set,
  rows,
}: {
  links: Link[];
  set: (items: Link[]) => void;
  rows: Row[];
}) {
  return (
    <div className="my-3">
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <strong>Predecessors</strong>
        <button
          type="button"
          className="minor"
          disabled={!rows.length}
          onClick={() =>
            set([...links, { from: rows[0].job.id, type: "FS", lag: 0 }])
          }
        >
          + Link
        </button>
        <span className="sub">
          Signed working minutes. Use a negative value for a lead.
        </span>
      </div>
      {links.map((link, i) => {
        const update = (fields: Partial<Link>) =>
          set(links.map((x, j) => (j === i ? { ...x, ...fields } : x)));
        return (
          <div key={i} className={formClass + " mb-2"}>
            <label>
              Predecessor
              <select
                value={link.from}
                onChange={(e) => update({ from: e.target.value })}
              >
                {rows.map((r) => (
                  <option value={r.job.id} key={r.job.id}>
                    {r.code} · {r.job.title}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Type
              <select
                value={link.type}
                onChange={(e) =>
                  update({ type: e.target.value as Link["type"] })
                }
              >
                {["FS", "SS", "FF", "SF"].map((t) => (
                  <option key={t}>{t}</option>
                ))}
              </select>
            </label>
            <label>
              Lead / lag (min)
              <input
                type="number"
                min="-525600"
                max="525600"
                required
                defaultValue={link.lag}
                onChange={(e) => update({ lag: Number(e.target.value) })}
              />
            </label>
            <button
              type="button"
              className="danger"
              onClick={() => set(links.filter((_, j) => j !== i))}
            >
              Remove link
            </button>
          </div>
        );
      })}
    </div>
  );
}
function Editor({
  core: c,
  job,
  rows,
  plan,
  apply,
  close,
}: {
  core: Core;
  job: Job;
  rows: Row[];
  plan: Plan;
  apply: (p: Plan) => boolean;
  close: () => void;
}) {
  const existing = rows.some((t) => t.job.id === job.id);
  const [links, setLinks] = useState(job.links),
    [error, fail] = useState("");
  const [rule, choose] = useState(job.rule);
  const hasData = c.data.events.some((e) => e.activity === job.id);
  function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    try {
      const f = values(e.currentTarget);
      const res = new FormData(e.currentTarget).getAll("resources").map(String);
      const next: Job = {
        ...job,
        title: f.title,
        parent: f.parent || null,
        start: f.start || job.start,
        shift: f.shift || "",
        duration: Number(f.duration || 1),
        remaining: f.remaining === undefined ? null : Number(f.remaining),
        rule,
        boundary: f.boundary || null,
        links,
        target: Number(f.target || 0),
        unit: f.unit || "units",
        trade: f.trade || "",
        location: f.location || null,
        resources: [
          ...res,
          ...job.resources.filter(
            (id) => !c.data.resources.some((r) => r.id === id),
          ),
        ],
      };
      const nodes = existing
        ? plan.nodes.map((n) => (n.id === job.id ? next : n))
        : [
            ...plan.nodes,
            ...repeat(
              next,
              f.frequency,
              Number(f.every || 1),
              Number(f.count || 1),
            ),
          ];
      if (apply({ ...plan, nodes })) close();
    } catch (e) {
      fail(problem(e));
    }
  }
  return (
    <form
      onSubmit={save}
      className="my-3 rounded-lg border border-line bg-surface p-4"
    >
      <h3 className="mb-3 font-bold">
        {existing ? "Edit" : "Add"} {job.group ? "WBS group" : "activity"}
      </h3>
      <div className="formgrid">
        <label>
          Name
          <input
            name="title"
            required
            maxLength={180}
            defaultValue={job.title}
          />
        </label>
        <label>
          Parent group
          <select name="parent" defaultValue={job.parent ?? ""}>
            <option value="">Top level</option>
            {rows
              .filter((r) => r.job.group && r.job.id !== job.id)
              .map((r) => (
                <option key={r.job.id} value={r.job.id}>
                  {r.code} · {r.job.title}
                </option>
              ))}
          </select>
        </label>
        {!job.group && (
          <>
            <label>
              Earliest start
              <input
                type="datetime-local"
                name="start"
                required
                defaultValue={job.start}
              />
            </label>
            <label>
              Work minutes
              <input
                type="number"
                min={1}
                required
                name="duration"
                defaultValue={job.duration}
              />
            </label>
            <label>
              Remaining min · override
              <input
                type="number"
                min={1}
                name="remaining"
                placeholder="Auto from progress"
                defaultValue={job.remaining ?? ""}
              />
            </label>
            <label>
              Working shift
              <select name="shift" defaultValue={job.shift}>
                <option value="">All shifts</option>
                {plan.shifts.map((s) => (
                  <option key={s.name}>{s.name}</option>
                ))}
              </select>
            </label>
            <label>
              Constraint
              <select
                value={rule}
                onChange={(e) => choose(e.target.value as Job["rule"])}
              >
                {constraints.map((t) => (
                  <option key={t}>{t}</option>
                ))}
              </select>
            </label>
            {rule !== constraints[0] && (
              <label>
                Constraint time
                <input
                  required
                  type="datetime-local"
                  name="boundary"
                  defaultValue={job.boundary ?? job.start}
                />
              </label>
            )}
            <label>
              Total quantity
              <input
                name="target"
                type="number"
                step=".001"
                min={0}
                defaultValue={job.target}
              />
            </label>
            <label>
              Unit
              <input
                required
                name="unit"
                maxLength={20}
                readOnly={hasData}
                defaultValue={job.unit}
              />
            </label>
            <label>
              Trade
              <input
                name="trade"
                placeholder="Civil, plumbing…"
                maxLength={60}
                defaultValue={job.trade}
              />
            </label>
            <label>
              Location
              <select name="location" defaultValue={job.location || ""}>
                <option value="">Shared</option>
                {c.data.locations.map((l) => (
                  <option key={l.id} value={l.id}>
                    {[l.tower, l.block, l.floor_name, l.unit_name]
                      .filter(Boolean)
                      .join(" / ")}
                  </option>
                ))}
              </select>
            </label>
            {!existing && (
              <>
                <label>
                  Repeat every
                  <input
                    name="every"
                    type="number"
                    min="1"
                    max="365"
                    defaultValue="1"
                  />
                </label>
                <label>
                  Frequency
                  <select name="frequency">
                    <option value="hour">Hours</option>
                    <option value="day">Days</option>
                    <option value="week">Weeks</option>
                    <option value="month">Months</option>
                  </select>
                </label>
                <label>
                  Occurrences incl. first
                  <input
                    name="count"
                    type="number"
                    min="1"
                    max="366"
                    defaultValue="1"
                  />
                </label>
              </>
            )}
          </>
        )}
      </div>
      {!job.group && (
        <>
          <Dependencies
            links={links}
            set={setLinks}
            rows={rows.filter((t) => !t.job.group && t.job.id !== job.id)}
          />
          <details>
            <summary>Assigned resources · {job.resources.length} saved</summary>
            <div className="grid max-h-48 gap-2 overflow-auto sm:grid-cols-2">
              {c.data.resources.map((r) => (
                <label key={r.id}>
                  <input
                    type="checkbox"
                    name="resources"
                    value={r.id}
                    defaultChecked={job.resources.includes(r.id)}
                  />{" "}
                  {r.type} · {r.code} {r.name}
                  {!r.available ? " · Unavailable" : ""}
                </label>
              ))}
            </div>
            <p className="sub">
              Working time is the intersection of the assigned calendars. Only
              labour managers can select named workers.
            </p>
          </details>
        </>
      )}
      <div className="mt-4 flex flex-wrap gap-2">
        <button>Apply to draft</button>
        <button type="button" className="minor" onClick={close}>
          Cancel
        </button>
        {existing && !hasData && (
          <button
            type="button"
            className="danger"
            onClick={() => {
              if (
                apply({
                  ...plan,
                  nodes: plan.nodes.filter((n) => n.id !== job.id),
                })
              )
                close();
            }}
          >
            Remove from draft
          </button>
        )}
      </div>
      {error && <p role="alert">{error}</p>}
    </form>
  );
}
function daysList(value: string) {
  return value.split(",").map(Number);
}
function offList(value?: string) {
  return value ? value.split(",").map((x) => x.trim()) : [];
}
function clock(s: string) {
  if (!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(s))
    throw Error("Use 24-hour times such as 08:30.");
  return Number(s.slice(0, 2)) * 60 + Number(s.slice(3));
}
function Calendars({
  plan,
  core,
  apply,
}: {
  plan: Plan;
  core: Core;
  apply: (p: Plan) => boolean;
}) {
  const [name, choose] = useState(plan.shifts[0].name),
    [resource, assign] = useState("");
  const s = plan.shifts.find((x) => x.name === name),
    cal = plan.calendars.find((x) => x.resource === resource);
  const [error, fail] = useState("");
  return (
    <details className="my-3 border-y border-line py-2">
      <summary>Site shifts, holidays, breaks & individual calendars</summary>
      <p className="sub">
        Weekdays are 1 Monday through 7 Sunday. Separate work windows with
        commas. Gaps are breaks. A finish earlier than its start crosses
        midnight.
      </p>
      <label className="my-3">
        Edit shift
        <select value={name} onChange={(e) => choose(e.target.value)}>
          {plan.shifts.map((x) => (
            <option key={x.name}>{x.name}</option>
          ))}
          <option value="">+ New shift</option>
        </select>
      </label>
      <form
        className="formgrid"
        key={name + JSON.stringify(plan.shifts)}
        onSubmit={(e) => {
          e.preventDefault();
          const f = values(e.currentTarget);
          try {
            const windows = f.windows.split(",").map((piece): Span => {
              const [a, b] = piece
                .trim()
                .split("-")
                .map((x) => clock(x.trim()));
              if (b === undefined)
                throw Error("Use start-finish for each interval.");
              return [a, b <= a ? b + 1440 : b];
            });
            const item = { name: f.name, windows, days: daysList(f.days) };
            if (
              apply({
                ...plan,
                holidays: offList(f.holidays),
                shifts: s
                  ? plan.shifts.map((x) => (x === s ? item : x))
                  : [...plan.shifts, item],
              })
            ) {
              choose(item.name);
              fail("");
            }
          } catch (e) {
            fail(problem(e));
          }
        }}
      >
        <label>
          Shift name
          <input name="name" required readOnly={!!s} defaultValue={s?.name} />
        </label>
        <label>
          Weekdays
          <input
            name="days"
            required
            defaultValue={s?.days.join(",") ?? "1,2,3,4,5,6"}
          />
        </label>
        <label>
          Work windows
          <input
            name="windows"
            required
            defaultValue={
              s?.windows
                .map(([a, b]) => hm(a) + "-" + hm(b % 1440))
                .join(",") ?? "08:00-12:00,13:00-17:00"
            }
          />
        </label>
        <label>
          Site holidays (YYYY-MM-DD, …)
          <input name="holidays" defaultValue={plan.holidays.join(",")} />
        </label>
        <button>Save shift in draft</button>
        {s && plan.shifts.length > 1 && (
          <button
            type="button"
            className="danger"
            onClick={() => {
              if (
                apply({ ...plan, shifts: plan.shifts.filter((x) => x !== s) })
              )
                choose("");
            }}
          >
            Remove shift
          </button>
        )}
      </form>
      {error && (
        <p role="alert" className="text-crit">
          {error}
        </p>
      )}
      <h3 className="mt-5 font-semibold">Individual availability</h3>
      <label>
        Worker or machine
        <select value={resource} onChange={(e) => assign(e.target.value)}>
          <option value="">Choose resource</option>
          {core.data.resources.map((r) => (
            <option key={r.id} value={r.id}>
              {r.code} · {r.name}
            </option>
          ))}
        </select>
      </label>
      {resource && (
        <form
          className="formgrid mt-3"
          key={resource}
          onSubmit={(e) => {
            e.preventDefault();
            const f = values(e.currentTarget);
            apply({
              ...plan,
              calendars: [
                ...plan.calendars.filter((x) => x.resource !== resource),
                {
                  resource,
                  days: daysList(f.days),
                  off: offList(f.off),
                  shift: f.shift ?? "",
                },
              ],
            });
          }}
        >
          <label>
            On duty
            <input
              name="days"
              required
              defaultValue={cal?.days.join(",") ?? "1,2,3,4,5,6"}
            />
          </label>
          <label>
            Shift
            <select name="shift" defaultValue={cal?.shift ?? ""}>
              <option value="">Any</option>
              {plan.shifts.map((x) => (
                <option key={x.name}>{x.name}</option>
              ))}
            </select>
          </label>
          <label>
            Days off (YYYY-MM-DD, …)
            <input name="off" defaultValue={cal?.off.join(",")} />
          </label>
          <button>Save calendar in draft</button>
        </form>
      )}
    </details>
  );
}
export function Planner({
  core: c,
  plan,
  change,
  dirty,
  discard,
  publish,
}: Props) {
  const [edit, open] = useState<Job | null>(null),
    [error, fail] = useState(""),
    [notice, set] = useState(""),
    [selected, select] = useState("");
  const rows = solve(plan),
    can = c.data.manager && !c.data.closed;
  function apply(candidate: Plan) {
    try {
      const result = schema.safeParse(candidate);
      if (!result.success)
        throw Error(
          result.error.issues[0].path.join(" / ") +
            " · " +
            result.error.issues[0].message,
        );
      if (
        result.data.calendars.some(
          (r) => r.shift && !result.data.shifts.some((s) => s.name === r.shift),
        )
      )
        throw Error("Reassign individual calendars first.");
      solve(result.data);
      change(result.data);
      fail("");
      return true;
    } catch (e) {
      fail(problem(e));
      return false;
    }
  }
  function editJob(j: Job) {
    select(j.id);
    if (can) {
      open(j);
      document
        .getElementById("programme-edit")
        ?.scrollIntoView({ block: "start" });
    }
  }
  function load() {
    try {
      const seed = initialProgramme(
        c.data.tasks,
        c.data.links,
        c.data.calendar,
      );
      const extra = seed.nodes.filter(
        (j) => !plan.nodes.some((t) => t.id === j.id),
      );
      if (!extra.length) {
        fail("No additional project tasks found.");
        return;
      }
      if (apply({ ...plan, nodes: [...plan.nodes, ...extra] }))
        set(
          extra.length +
            " source tasks added to the preview. Review their working times before publishing.",
        );
    } catch (e) {
      fail(problem(e));
    }
  }
  async function upload(file: File) {
    try {
      if (file.size > 4000000) throw Error("Use a file under 4 MB.");
      const { readExcel, readProjectXml } =
        await import("@/lib/control/import");
      const next = file.name.toLowerCase().endsWith(".xml")
        ? readProjectXml(await file.text(), plan)
        : await readExcel(await file.arrayBuffer(), plan);
      if (apply(next))
        set(
          next.nodes.length -
            plan.nodes.length +
            " entries imported into the draft.",
        );
    } catch (e) {
      fail(problem(e));
    }
  }
  const jump = (id: string) => {
    select(id);
    const r = rows.find((t) => t.job.id === id);
    if (r) c.setFocus(stamp(r.begin));
  };
  return (
    <>
      <Box
        title="Execution programme"
        hint="Drag a bar or select a row to edit. Working dates recalculate as you edit. Published revisions preserve the approved project schedule and engineer-verified quantities."
      >
        <div id="programme-edit" />
        {can && (
          <>
            <div className="flex flex-wrap gap-2">
              <button onClick={() => open(newJob(c.focus, ""))}>
                + Activity
              </button>
              <button
                className="minor"
                onClick={() => open({ ...newJob(c.focus, ""), group: true })}
              >
                + WBS group
              </button>
              <button className="minor" onClick={load}>
                Load project tasks
              </button>
              <button
                className="good"
                disabled={!dirty || c.busy || !!edit}
                onClick={async () => {
                  if (await publish()) set("");
                }}
              >
                Publish revision
              </button>
              <button
                className="minor"
                disabled={!dirty}
                onClick={() => {
                  discard();
                  open(null);
                  fail("");
                  set("");
                }}
              >
                Discard draft
              </button>
            </div>
            <Calendars plan={plan} core={c} apply={apply} />
            <details className="mb-2">
              <summary>Import Excel or Microsoft Project XML</summary>
              <p className="sub">
                Import into a draft. Excel uses the first sheet, ISO local
                starts, minute durations and comma-separated predecessor links
                like A:FS:-30. XML imports tasks, outline, times, links and
                constraints in IST. Use activity links, without cross-project or
                summary links. Configure resources and calendars here.
                Zero-duration milestones become one minute.
              </p>
              <div className={formClass + " my-3"}>
                <button
                  className="minor"
                  onClick={async () => {
                    try {
                      await (
                        await import("@/lib/control/import")
                      ).template(c.day);
                    } catch (e) {
                      fail(problem(e));
                    }
                  }}
                >
                  Excel template
                </button>
                <label>
                  Choose .xlsx or .xml
                  <input
                    type="file"
                    accept=".xlsx,.xml"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (file) void upload(file);
                      e.target.value = "";
                    }}
                  />
                </label>
              </div>
            </details>
            {edit && (
              <Editor
                key={edit.id}
                core={c}
                job={edit}
                rows={rows}
                plan={plan}
                apply={apply}
                close={() => open(null)}
              />
            )}
          </>
        )}
        {error && (
          <p className="note" role="alert">
            {error}
          </p>
        )}
        {notice && (
          <p role="status" className="my-3 text-ok">
            {notice}
          </p>
        )}
        {rows.length > 0 && (
          <>
            <div className="mb-3 flex flex-wrap items-end gap-2">
              <label>
                Find activity
                <select onChange={(e) => jump(e.target.value)} value={selected}>
                  <option value="">Choose a row</option>
                  {rows.map((r) => (
                    <option value={r.job.id} key={r.job.id}>
                      {r.code} {r.job.title}
                    </option>
                  ))}
                </select>
              </label>
              <button className="minor" onClick={() => c.setPeriod("Project")}>
                Fit programme
              </button>
              <span className="tag">
                {rows.filter((r) => r.issues.length).length} rows need review
              </span>
            </div>
            <Gantt
              core={c}
              rows={rows}
              editable={can}
              selected={selected}
              onClick={editJob}
              move={(job, start) => {
                const moved = { ...job, start };
                if (
                  apply({
                    ...plan,
                    nodes: plan.nodes.map((t) => (t.id === job.id ? moved : t)),
                  })
                )
                  select(job.id);
              }}
            />
            {rows
              .filter((r) => r.issues.length > 0)
              .map((r) => (
                <p className="mt-2 text-warn" key={r.job.id}>
                  {r.code} {r.job.title} · {r.issues.join(", ")}
                </p>
              ))}
          </>
        )}
      </Box>
      {rows.length > 0 && (
        <Network
          rows={rows}
          selected={selected}
          choose={jump}
          forecast={dirty ? [] : c.forecast}
        />
      )}
    </>
  );
}
