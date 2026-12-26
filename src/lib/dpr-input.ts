import { z } from "zod";
import { indiaToday } from "./schedule";

const count = z.coerce.number().int().min(0).max(2147483647);
const quantity = z.coerce.number().min(0).max(99999999.99).multipleOf(0.01);
export const reportInput = z.object({
  projectId: z.string().uuid(),
  reportDate: z.iso
    .date()
    .refine((d) => d <= indiaToday(), "Report dates cannot be in the future."),
  siteProgress: z
    .union([
      z.literal("").transform(() => null),
      z.coerce.number().int().min(0).max(100),
    ])
    .optional(),
  weather: z.enum(["CLEAR", "HUMID", "LIGHT_RAIN", "HEAVY_RAIN"]),
  skilled: count,
  unskilled: count,
  concrete: quantity,
  steel: quantity,
  incidents: count,
  summary: z.string().trim().min(8).max(500),
});
export const mobileInput = reportInput.extend({
  company: z.string().uuid(),
  user: z.string().uuid(),
  offlineId: z.string().uuid(),
});
export function dprRecord(
  d: z.infer<typeof reportInput>,
  company: string,
  user: string,
) {
  return {
    company_id: company,
    project_id: d.projectId,
    report_date: d.reportDate,
    site_progress_pct: d.siteProgress ?? null,
    weather: d.weather,
    skilled_labour_count: d.skilled,
    unskilled_labour_count: d.unskilled,
    concrete_poured_cum: d.concrete,
    steel_consumed_mt: d.steel,
    safety_incident_count: d.incidents,
    milestone_summary: d.summary,
    logged_by_user_id: user,
  };
}
