import { z } from "zod";
import { paise } from "./amount-input";

export const attendanceSchema = z
  .object({
    workerId: z.string().uuid(),
    attendanceDate: z.iso.date(),
    workerType: z.enum(["SKILLED", "UNSKILLED", "SUPERVISOR", "CONTRACTOR"]),
    present: z.enum(["true", "false"]).transform((value) => value === "true"),
    overtimeHours: z
      .string()
      .regex(/^\d{1,2}(\.\d{1,2})?$/)
      .transform(Number)
      .pipe(z.number().max(24)),
    overtimeRupees: paise,
    wageRateRupees: paise,
  })
  .refine(
    (a) => a.present || a.overtimeHours === 0,
    "Absent workers cannot record overtime.",
  )
  .refine(
    (a) => a.overtimeHours > 0 === a.overtimeRupees > 0,
    "Enter both overtime hours and overtime pay, or set both to zero.",
  );
