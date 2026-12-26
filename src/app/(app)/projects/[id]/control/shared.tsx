import type { ReactNode } from "react";
import {
  type BoardData,
  type Entry,
  type EventKind,
  liveRuns,
  commitments,
} from "@/lib/control/metrics";
import type { Period, Row, Span } from "@/lib/control/schedule";
export { Box, Grid } from "../site/Boxes";
export type Input = Partial<
  Pick<
    Entry,
    | "activity"
    | "resource"
    | "qty"
    | "day"
    | "reason"
    | "due"
    | "responsible"
    | "related"
    | "note"
    | "windows"
  >
>;
export type Core = {
  data: BoardData;
  now: number;
  today: string;
  day: string;
  focus: string;
  period: Period;
  span: Span;
  rows: Row[];
  forecast: Row[];
  runs: ReturnType<typeof liveRuns>;
  goals: ReturnType<typeof commitments>;
  log: (kind: EventKind, values?: Input) => Promise<boolean>;
  canLog: boolean;
  setFocus: (s: string) => void;
  setPeriod: (p: Period) => void;
  busy: boolean;
};
export function Stats({ items }: { items: Record<string, ReactNode> }) {
  return (
    <dl className="mb-4 grid grid-cols-2 gap-2 xl:grid-cols-4">
      {Object.entries(items).map(([title, v]) => (
        <div
          key={title}
          className="min-w-0 rounded-lg border border-line bg-white p-4"
        >
          <dt className="text-xs font-semibold text-ink-soft">{title}</dt>
          <dd className="mt-1 text-lg font-bold tracking-tight">{v}</dd>
        </div>
      ))}
    </dl>
  );
}
export function Pick({
  rows,
  name = "activity",
  required = false,
  value,
}: {
  rows: Row[];
  name?: string;
  required?: boolean;
  value?: string;
}) {
  return (
    <label>
      Activity
      <select name={name} defaultValue={value ?? ""} required={required}>
        <option value="">{required ? "Choose activity" : "General"}</option>
        {rows
          .filter((r) => !r.job.group)
          .map((r) => (
            <option key={r.job.id} value={r.job.id}>
              {r.code} · {r.job.title}
            </option>
          ))}
      </select>
    </label>
  );
}
export function titleOf(c: Core, id: string | null) {
  return c.rows.find((r) => r.job.id === id)?.job.title ?? "Site";
}
export function values(form: HTMLFormElement) {
  return Object.fromEntries(
    Array.from(new FormData(form), ([k, v]) => [k, String(v).trim()]).filter(
      ([, v]) => !!v,
    ),
  ) as Record<string, string>;
}
export const split = "grid items-start gap-x-4 xl:grid-cols-2";
export const formClass = "flex flex-wrap items-end gap-3";
