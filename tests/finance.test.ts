import { describe, it, expect } from "vitest";
import { budgetHealth, outstandingLiability, validateCostPosition, calculateConstructionBillTax, type CostPosition } from "@/lib/finance";
import { crore } from "@/lib/money";
import { DEMO_PROJECTS } from "@/lib/demo-data";

const base: CostPosition = { budget: crore(100), incurred: crore(40), paid: crore(30), committed: crore(20), forecastAtCompletion: crore(100) };

describe("finance", () => {
  it("outstanding liability is incurred minus paid", () => expect(outstandingLiability(base)).toBe(crore(10)));
  it("healthy below 85% exposure", () => expect(budgetHealth(base)).toBe("healthy"));
  it("watch at 85% of budget (incurred + committed)", () => expect(budgetHealth({ ...base, incurred: crore(60), committed: crore(25) })).toBe("watch"));
  it("critical when exposure exceeds budget", () => expect(budgetHealth({ ...base, incurred: crore(70), committed: crore(31) })).toBe("critical"));
  it("critical when forecast exceeds budget by more than 5%", () => expect(budgetHealth({ ...base, forecastAtCompletion: crore(106) })).toBe("critical"));
  it("forecast within 5% is not critical on its own", () => expect(budgetHealth({ ...base, forecastAtCompletion: crore(104) })).toBe("healthy"));
  it("rejects paid greater than incurred and non-integer paise", () => {
    expect(validateCostPosition({ ...base, paid: crore(41) })).toContain("Paid exceeds incurred.");
    expect(validateCostPosition({ ...base, committed: 1.5 })).toContain("Amounts must be non-negative integer paise.");
  });
  it("all demo projects are internally consistent", () => {
    for (const p of DEMO_PROJECTS) expect(validateCostPosition(p), p.code).toEqual([]);
  });
  it("calculates intra-state GST, TDS and retention exactly in paise", () => {
    const tax = calculateConstructionBillTax({
      taxablePaise: 100_000_00, gstRatePercent: 18, companyStateCode: "27",
      vendorStateCode: "27", tdsSection: "194C_COMPANY", retentionPercent: 5,
    });
    expect(tax.cgstPaise).toBe(900_000);
    expect(tax.sgstPaise).toBe(900_000);
    expect(tax.igstPaise).toBe(0);
    expect(tax.tdsPaise).toBe(200_000);
    expect(tax.retentionPaise).toBe(500_000);
    expect(tax.netPayablePaise).toBe(111_00_000);
  });
  it("calculates inter-state IGST and 194J TDS", () => {
    const tax = calculateConstructionBillTax({
      taxablePaise: 500_000_00, gstRatePercent: 18, companyStateCode: "27",
      vendorStateCode: "29", tdsSection: "194J_PROFESSIONAL", retentionPercent: 0,
    });
    expect(tax.supplyType).toBe("INTER_STATE");
    expect(tax.igstPaise).toBe(9_000_000);
    expect(tax.tdsPaise).toBe(5_000_000);
  });
});
