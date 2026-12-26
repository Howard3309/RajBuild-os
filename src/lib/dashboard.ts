import { z } from "zod";

const paise = z.string().regex(/^\d+$/).transform(value => BigInt(value));
export const financialProjects = z.array(z.object({
  id: z.string().uuid(), code: z.string(), name: z.string(),
  budget: paise.nullable(), billed: paise, due: paise, paid: paise,
  pending: paise, orders: paise.nullable(), committed: paise.nullable().optional(),
}));
export type FinancialProject = z.infer<typeof financialProjects>[number];

const hundred = BigInt(100);
export function exactINR(value: bigint) {
  const amount = value < 0 ? -value : value;
  return `${value < 0 ? "−" : ""}₹${(amount / hundred).toLocaleString("en-IN")}.${String(amount % hundred).padStart(2, "0")}`;
}

export function usage({ budget, billed }: FinancialProject) {
  if (!budget) return null;
  // Round down so the label never says 100% before the budget is reached.
  return Number(billed * hundred / budget);
}

export function summarize(rows: FinancialProject[]) {
  const sum = (key: "budget" | "billed" | "due" | "paid" | "pending" | "orders") =>
    rows.reduce((total, row) => total + (row[key] ?? BigInt(0)), BigInt(0));
  return {
    budget: sum("budget"), billed: sum("billed"), paid: sum("paid"),
    due: sum("due"), pending: sum("pending"), orders: sum("orders"),
    budgetCount: rows.filter(r => r.budget !== null).length,
    orderCount: rows.filter(r => r.orders !== null).length,
    over: rows.filter(r => r.budget !== null && (r.billed > r.budget || (r.committed ?? BigInt(0)) > r.budget)).length,
  };
}
