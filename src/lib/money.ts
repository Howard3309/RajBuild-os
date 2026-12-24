/** All money is integer paise. Never use floating point for stored amounts. */
export type Paise = number;

export const CRORE = 10_000_000;
export const LAKH = 100_000;

export const rupees = (r: number): Paise => Math.round(r * 100);
export const crore = (c: number): Paise => Math.round(c * CRORE * 100);
export const rupeesToPaise = rupees;

const inr = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 0 });

/** Full amount with Indian digit grouping, e.g. ₹1,42,00,000 */
export function formatINR(p: Paise): string {
  const sign = p < 0 ? "-" : "";
  return `${sign}₹${inr.format(Math.abs(Math.round(p / 100)))}`;
}

/** Compact amount in crore / lakh, e.g. ₹142.00 Cr, ₹38.5 L */
export function formatINRCompact(p: Paise): string {
  const r = Math.abs(p) / 100;
  const sign = p < 0 ? "-" : "";
  if (r >= CRORE) return `${sign}₹${(r / CRORE).toFixed(2)} Cr`;
  if (r >= LAKH) return `${sign}₹${(r / LAKH).toFixed(1)} L`;
  return `${sign}₹${inr.format(Math.round(r))}`;
}

export function formatPaymentINR(p: Paise): string {
  const amount = Math.abs(p);
  return `${p < 0 ? "-" : ""}₹${inr.format(Math.floor(amount / 100))}.${String(amount % 100).padStart(2, "0")}`;
}
