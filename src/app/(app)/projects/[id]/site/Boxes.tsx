import type { ReactNode } from "react";
export function Box({
  title,
  hint,
  children,
}: {
  title: string;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <section className="mb-5 min-w-0 rounded-xl border border-line bg-white p-5">
      <h2 className="text-base font-bold">{title}</h2>
      {hint && <p className="mt-1 text-sm text-ink-soft">{hint}</p>}
      <div className="mt-4">{children}</div>
    </section>
  );
}
export function Grid({
  headers,
  rows,
  empty = "No entries yet.",
}: {
  headers: string[];
  rows: ReactNode[][];
  empty?: string;
}) {
  if (!rows.length) return <p className="text-ink-soft">{empty}</p>;
  return (
    <div className="max-h-[34rem] overflow-auto">
      <table className="w-full text-left text-sm tabular-nums">
        <thead className="sticky top-0 z-10 bg-surface">
          <tr>
            {headers.map((h) => (
              <th className="whitespace-nowrap px-3 py-3" key={h}>
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, i) => (
            <tr key={i} className="border-b border-line last:border-none">
              {row.map((v, j) => (
                <td key={j} className="min-w-24 px-3 py-3 align-top">
                  {v}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
export const num = (v: number) =>
  Number(v).toLocaleString("en-IN", { maximumFractionDigits: 3 });
export function Select({
  name,
  label,
  options,
  optional = false,
}: {
  name: string;
  label: string;
  options: { id: string; title: string }[];
  optional?: boolean;
}) {
  return (
    <label>
      {label}
      <select name={name} required={!optional} defaultValue="">
        <option value="">{optional ? "None" : "Choose…"}</option>
        {options.map((o) => (
          <option key={o.id} value={o.id}>
            {o.title}
          </option>
        ))}
      </select>
    </label>
  );
}
