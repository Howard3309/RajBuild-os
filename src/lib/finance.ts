import type { Paise } from "./money";

/**
 * Deterministic cost position. The five measures are kept separate on purpose and are never summed into
 * one "spent" number:
 *  - incurred:    work done / goods received and invoiced or certified
 *  - paid:        cash actually paid out
 *  - committed:   open purchase orders and work orders not yet incurred
 *  - outstanding: liability owed = incurred - paid
 *  - forecast:    estimate at completion (an opinion, not a fact)
 */
export type CostPosition = {
  budget: Paise;
  incurred: Paise;
  paid: Paise;
  committed: Paise;
  forecastAtCompletion: Paise;
};

export function outstandingLiability(c: Pick<CostPosition, "incurred" | "paid">): Paise {
  return c.incurred - c.paid;
}

export type BudgetHealth = "healthy" | "watch" | "critical";

/** Watch when incurred + committed reaches 85% of budget; critical when it exceeds budget or forecast exceeds budget by >5%. */
export function budgetHealth(c: CostPosition): BudgetHealth {
  if (c.budget <= 0) return "critical";
  const exposure = c.incurred + c.committed;
  if (exposure > c.budget || c.forecastAtCompletion > c.budget * 1.05) return "critical";
  if (exposure >= c.budget * 0.85) return "watch";
  return "healthy";
}

export function validateCostPosition(c: CostPosition): string[] {
  const issues: string[] = [];
  if (c.paid > c.incurred) issues.push("Paid exceeds incurred.");
  if ([c.budget, c.incurred, c.paid, c.committed, c.forecastAtCompletion].some((n) => !Number.isInteger(n) || n < 0)) {
    issues.push("Amounts must be non-negative integer paise.");
  }
  return issues;
}

export type GstRatePercent = 0 | 5 | 12 | 18 | 28;
export type TdsSection = "NONE" | "194C_INDIVIDUAL" | "194C_COMPANY" | "194J_PROFESSIONAL";
export type SupplyType = "INTRA_STATE" | "INTER_STATE";

export const ALLOWED_GST_RATES: readonly GstRatePercent[] = [0, 5, 12, 18, 28];

export const TDS_SECTION_META: Record<TdsSection, { label: string; ratePercent: number; statutoryBasis: string }> = {
  NONE: { label: "Nil TDS", ratePercent: 0, statutoryBasis: "Exempt / material supply only" },
  "194C_INDIVIDUAL": { label: "Sec 194C (1% - Individual/HUF)", ratePercent: 1, statutoryBasis: "Income Tax Act Sec 194C - Individual / HUF contractor" },
  "194C_COMPANY": { label: "Sec 194C (2% - Company/Firm)", ratePercent: 2, statutoryBasis: "Income Tax Act Sec 194C - Company / Partnership contractor" },
  "194J_PROFESSIONAL": { label: "Sec 194J (10% - Professional)", ratePercent: 10, statutoryBasis: "Income Tax Act Sec 194J - Professional / technical consultancy" },
};

export type TaxCalculation = {
  taxablePaise: Paise;
  gstRatePercent: GstRatePercent;
  supplyType: SupplyType;
  cgstPaise: Paise;
  sgstPaise: Paise;
  igstPaise: Paise;
  totalGstPaise: Paise;
  grossInvoicePaise: Paise;
  tdsSection: TdsSection;
  tdsRatePercent: number;
  tdsPaise: Paise;
  retentionPercent: number;
  retentionPaise: Paise;
  netPayablePaise: Paise;
};

export function calculateConstructionBillTax(input: {
  taxablePaise: number;
  gstRatePercent: GstRatePercent;
  companyStateCode: string;
  vendorStateCode: string;
  tdsSection: TdsSection;
  retentionPercent: number;
}): TaxCalculation {
  const taxablePaise = Math.round(input.taxablePaise);
  if (!Number.isSafeInteger(taxablePaise) || taxablePaise <= 0) throw new Error("Taxable value must be a positive integer amount in paise.");
  if (!ALLOWED_GST_RATES.includes(input.gstRatePercent)) throw new Error("Unsupported GST rate.");
  if (!Number.isFinite(input.retentionPercent) || input.retentionPercent < 0 || input.retentionPercent > 25) throw new Error("Retention must be between 0 and 25 percent.");
  const tds = TDS_SECTION_META[input.tdsSection];
  if (!tds) throw new Error("Unsupported TDS section.");
  if (!/^[0-9]{2}$/.test(input.companyStateCode) || !/^[0-9]{2}$/.test(input.vendorStateCode)) throw new Error("Invalid GST state code.");

  const supplyType: SupplyType = input.companyStateCode === input.vendorStateCode ? "INTRA_STATE" : "INTER_STATE";
  const totalGstPaise = Math.round((taxablePaise * input.gstRatePercent) / 100);
  let cgstPaise = 0;
  let sgstPaise = 0;
  let igstPaise = 0;
  if (supplyType === "INTRA_STATE") {
    cgstPaise = Math.floor(totalGstPaise / 2);
    sgstPaise = totalGstPaise - cgstPaise;
  } else igstPaise = totalGstPaise;
  const grossInvoicePaise = taxablePaise + totalGstPaise;
  const tdsPaise = Math.round((taxablePaise * tds.ratePercent) / 100);
  const retentionPaise = Math.round((taxablePaise * input.retentionPercent) / 100);
  const netPayablePaise = grossInvoicePaise - tdsPaise - retentionPaise;
  if (netPayablePaise <= 0) throw new Error("Calculated net payable amount must be greater than zero.");
  return {
    taxablePaise, gstRatePercent: input.gstRatePercent, supplyType,
    cgstPaise, sgstPaise, igstPaise, totalGstPaise, grossInvoicePaise,
    tdsSection: input.tdsSection, tdsRatePercent: tds.ratePercent,
    tdsPaise, retentionPercent: input.retentionPercent, retentionPaise, netPayablePaise,
  };
}
