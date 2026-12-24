import { describe, it, expect } from "vitest";
import { crore, formatPaymentINR, formatINR, formatINRCompact, rupees } from "@/lib/money";

describe("money", () => {
  it("preserves paise for approval and reconciliation", () => {
    expect(formatPaymentINR(1000049)).toBe("₹10,000.49");
    expect(formatPaymentINR(49)).toBe("₹0.49");
    expect(formatPaymentINR(100)).toBe("₹1.00");
  });
  it("uses Indian digit grouping", () => {
    expect(formatINR(rupees(14_200_000))).toBe("₹1,42,00,000");
    expect(formatINR(rupees(1234))).toBe("₹1,234");
  });
  it("formats crore and lakh", () => {
    expect(formatINRCompact(crore(142))).toBe("₹142.00 Cr");
    expect(formatINRCompact(rupees(3_850_000))).toBe("₹38.5 L");
    expect(formatINRCompact(rupees(9_500))).toBe("₹9,500");
  });
  it("handles negatives", () => expect(formatINR(-rupees(500))).toBe("-₹500"));
  it("stores integer paise", () => expect(Number.isInteger(crore(71.4))).toBe(true));
});
