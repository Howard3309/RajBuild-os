import { expect, it } from "vitest";
import { exactINR, financialProjects, summarize, usage } from "@/lib/dashboard";

const row = {
  id: "18d6b2e0-6937-4d17-9480-44591d56a233", code:"P", name:"Site",
  budget:"10000", billed:"10001", paid:"9007199254740993", due:"12", pending:"99", orders:null,
};
it("preserves integer paise beyond JavaScript safe integers", () => {
  const rows = financialProjects.parse([row, {...row,budget:null,orders:"37"}]);
  const totals = summarize(rows);
  expect(exactINR(totals.paid)).toBe("₹18,01,43,98,50,94,819.86");
  expect(totals).toMatchObject({over:1,budgetCount:1,orderCount:1,due:BigInt(24),pending:BigInt(198)});
  expect(usage(rows[1])).toBeNull();
  expect(usage(rows[0])).toBe(100);
  expect(exactINR(BigInt(3))).toBe("₹0.03");
});
it("rejects incomplete responses instead of implying zero spending", () => {
  expect(financialProjects.safeParse([{...row, paid:null}]).success).toBe(false);
});
