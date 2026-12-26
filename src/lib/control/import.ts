import {
  newJob,
  schema,
  solve,
  blank,
  type Link,
  type Job,
  type Plan,
} from "./schedule";
type Input = {
  key: string;
  title: string;
  parent: string;
  start: string;
  minutes: number;
  pre?: string;
  target?: number;
  unit?: string;
  trade?: string;
  rule?: Job["rule"];
  boundary?: string;
  shift?: string;
  group?: boolean;
};
const types = ["FF", "FS", "SF", "SS"] as const;
const columnNames = [
  "ID",
  "Task",
  "Parent",
  "Start",
  "Minutes",
  "Predecessors",
  "Quantity",
  "Unit",
  "Trade",
  "Shift",
];
export function importRows(rows: Input[], plan: Plan = blank()) {
  if (!rows.length || rows.length + plan.nodes.length > 3000)
    throw Error("Import 1–3,000 rows within the programme limit.");
  const ids = new Map(rows.map((r) => [r.key, crypto.randomUUID()]));
  if (ids.size !== rows.length || ids.has(""))
    throw Error("Rows need unique, non-empty IDs.");
  const lookup = (key: string) => {
    const id = ids.get(key);
    if (!id) throw Error("Missing task reference " + key);
    return id;
  };
  const parentKeys = new Set(rows.map((r) => r.parent));
  const nodes = rows.map((row) => {
    const job = newJob(row.start, row.title, lookup(row.key));
    const links: Link[] = row.pre
      ? row.pre.split(",").map((value) => {
          const [key, kind = "FS", lag = "0"] = value.trim().split(":");
          const type = types.find((x) => x === kind);
          if (!type) throw Error("Unknown link type on " + row.title);
          return { from: lookup(key), type, lag: Number(lag) };
        })
      : [];
    return {
      ...job,
      parent: row.parent ? lookup(row.parent) : null,
      group: row.group || parentKeys.has(row.key),
      duration: row.minutes,
      target: row.target ?? 0,
      unit: row.unit || "units",
      trade: row.trade || "",
      shift: row.shift || "",
      rule: row.rule ?? job.rule,
      boundary: row.boundary || null,
      links,
    };
  });
  const next = schema.parse({ ...plan, nodes: [...plan.nodes, ...nodes] });
  solve(next);
  return next;
}
export function readProjectXml(text: string, plan: Plan) {
  if (/<!DOCTYPE|<!ENTITY/i.test(text))
    throw Error("External XML definitions are unsupported.");
  const xml = new DOMParser().parseFromString(text, "application/xml");
  if (
    xml.querySelector("parsererror") ||
    xml.documentElement.localName !== "Project"
  )
    throw Error("Choose Microsoft Project XML.");
  const children = (el: Element, name: string) =>
    Array.from(el.children).filter((x) => x.localName === name);
  const field = (el: Element, name: string) =>
    children(el, name)[0]?.textContent?.trim() ?? "";
  const rows: Input[] = [],
    stack: string[] = [];
  const constraints: Job["rule"][] = [
    "As soon as possible",
    "As soon as possible",
    "Must start",
    "Must finish",
    "Start no earlier",
    "Start no later",
    "Finish no earlier",
    "Finish no later",
  ];
  const tasks = children(xml.documentElement, "Tasks")[0];
  if (!tasks) throw Error("No Tasks element.");
  for (const el of children(tasks, "Task")) {
    const key = field(el, "UID");
    if (key === "0" || field(el, "IsNull") === "1") continue;
    const level = Number(field(el, "OutlineLevel") || 1);
    if (
      !Number.isInteger(level) ||
      level < 1 ||
      level > 64 ||
      level > stack.length + 1
    )
      throw Error("Invalid outline at " + key);
    const parent = level > 1 ? stack[level - 2] : "";
    stack.length = level - 1;
    stack.push(key);
    const title = field(el, "Name"),
      duration = field(el, "Duration");
    const parts =
      /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:([\d.]+)S)?)?$/.exec(duration);
    if (!parts && field(el, "Summary") !== "1")
      throw Error("Missing or invalid duration for " + title);
    const minutes = Math.max(
      1,
      Math.round(
        Number(parts?.[1] || 0) *
          Number(field(xml.documentElement, "MinutesPerDay") || 480) +
          Number(parts?.[2] || 0) * 60 +
          Number(parts?.[3] || 0) +
          Number(parts?.[4] || 0) / 60,
      ),
    );
    const pre = children(el, "PredecessorLink")
      .map((l) => {
        const type = types[Number(field(l, "Type") || 1)];
        if (!type || field(l, "CrossProject") === "1")
          throw Error("Unknown or external predecessor on " + title);
        return [
          field(l, "PredecessorUID"),
          type,
          Math.round(Number(field(l, "LinkLag")) / 10),
        ].join(":");
      })
      .join(",");
    const constraint = Number(field(el, "ConstraintType") || 0);
    if (!constraints[constraint] || constraint === 1)
      throw Error(
        "Unsupported constraint on " +
          title +
          ". Set an explicit start before importing.",
      );
    rows.push({
      key,
      title,
      parent,
      start: field(el, "Start").slice(0, 16),
      minutes,
      pre,
      group: field(el, "Summary") === "1",
      rule: constraints[constraint],
      boundary: field(el, "ConstraintDate").slice(0, 16),
    });
  }
  return importRows(rows, plan);
}
export async function readExcel(data: ArrayBuffer, plan: Plan) {
  const { default: Excel } = await import("exceljs");
  const book = new Excel.Workbook();
  await book.xlsx.load(data);
  const sheet = book.worksheets[0];
  if (!sheet || sheet.rowCount > 3001)
    throw Error("Use the template with up to 3,000 rows.");
  const headers = columnNames.map((name) => String(name).toLowerCase());
  for (let i = 0; i < 5; i++)
    if (
      sheet
        .getRow(1)
        .getCell(i + 1)
        .text.trim()
        .toLowerCase() !== headers[i]
    )
      throw Error("Use the Excel template column order.");
  const records: Input[] = [];
  sheet.eachRow((row, i) => {
    if (i === 1) return;
    const cell = (index: number) => row.getCell(index).text.trim();
    const start = row.getCell(4).value;
    records.push({
      key: cell(1),
      title: cell(2),
      parent: cell(3),
      start: (start instanceof Date
        ? start.toISOString()
        : cell(4).replace(" ", "T")
      ).slice(0, 16),
      minutes: Number(cell(5)),
      pre: cell(6),
      target: Number(cell(7)),
      unit: cell(8),
      trade: cell(9),
      shift: cell(10),
    });
  });
  return importRows(records, plan);
}
export async function template(day: string) {
  const { default: Excel } = await import("exceljs");
  const book = new Excel.Workbook(),
    sheet = book.addWorksheet("Programme");
  sheet.addRow(columnNames);
  sheet.addRow(["A", "Tower A", "", day + "T08:00", 1]);
  sheet.addRow([
    "1",
    "Prepare",
    "A",
    day + "T08:00",
    180,
    "",
    50,
    "m²",
    "Civil",
  ]);
  sheet.addRow([
    "2",
    "Inspect",
    "A",
    day + "T08:00",
    45,
    "1:FS:15",
    1,
    "check",
    "QA",
  ]);
  sheet.columns.forEach((c) => {
    c.width = 22;
  });
  const a = document.createElement("a");
  a.download = "RajBuild-programme.xlsx";
  a.href = URL.createObjectURL(new Blob([await book.xlsx.writeBuffer()]));
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 30000);
}
