import Link from "next/link";
import { PAGE_SIZE } from "@/lib/pagination";

type Props = {
  label: string;
  path: "/payments" | "/budgets" | "/dprs" | "/procurement" | "/inventory" | "/labour";
  field: "page" | "heads" | "revisions" | "items" | "movements" | "requests" | "orders";
  page: number;
  total: number;
  other?: Record<string, number | string>;
};

export function RegisterPager({ label, path, field, page, total, other }: Props) {
  const last = Math.ceil(total / PAGE_SIZE);
  if (last < 2) return null;
  function link(to: number, text: string) {
    const query = new URLSearchParams();
    for (const [key,value] of Object.entries({ ...other, [field]: to })) {
      if (typeof value === "string" || value > 1) query.set(key, String(value));
    }
    return <Link prefetch={false} className="rounded border border-line px-3 py-2 font-semibold text-navy-700 hover:bg-surface"
      href={path + (query.size ? "?" + query : "") + "#" + field}>{text}</Link>;
  }
  return <nav aria-label={label} className="flex flex-wrap items-center justify-between gap-2 border-t border-line px-5 py-3 text-sm">
    <span className="tabular-nums text-ink-soft">{(page - 1) * PAGE_SIZE + 1}–{Math.min(page * PAGE_SIZE, total)} of {total}</span>
    <div className="flex items-center gap-2">
      {page > 1 && link(page - 1, "Previous")}
      <span aria-current="page">{page} / {last}</span>
      {page < last && link(page + 1, "Next")}
    </div>
  </nav>;
}
