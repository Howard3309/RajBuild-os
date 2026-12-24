import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { FinancialPanel } from "@/app/(app)/dashboard/FinancialPanel";

const rpc = vi.hoisted(() => vi.fn());
vi.mock("@/lib/supabase/server", () => ({createSupabaseServerClient: async () => ({rpc})}));

async function render(data: unknown, error: unknown = null) {
  rpc.mockResolvedValueOnce({data,error});
  return renderToStaticMarkup(await FinancialPanel({companyId:"active-company"}));
}

it("does not show financial cards without access or report zero on failure", async () => {
  expect(await render([])).toBe("");
  expect(rpc).toHaveBeenCalledWith("dashboard_finance", {p_company:"active-company"});
  const failed = await render(null, {message:"unavailable"});
  expect(failed).toContain("Financial totals are unavailable");
  expect(failed).not.toContain("₹");
});

it("renders exact totals and overrun alerts without exposing hidden order data", async () => {
  const html = await render([{
    id:"18d6b2e0-6937-4d17-9480-44591d56a233",code:"A",name:"Site",
    budget:"10000",billed:"10001",paid:"402",due:"18",pending:"199",orders:null,
  }]);
  expect(html).toContain("1 project exceeds revised budget");
  expect(html).toContain("₹100.01");
  expect(html).toContain("₹4.02");
  expect(html).not.toContain("Open purchase orders");
});
