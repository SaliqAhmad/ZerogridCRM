import { z } from "zod";
import type { Quote, Settings } from "./types";

const text = (max: number) => z.string().trim().max(max, `Use ${max} characters or fewer.`);
const date = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Choose a valid date.")
  .refine((v) => {
    const d = new Date(`${v}T12:00:00Z`);
    return Number.isFinite(d.getTime()) && d.toISOString().slice(0, 10) === v;
  }, "Choose a valid date.");
const optionalDate = z.union([z.literal(""), date]).optional();

export const customerSchema = z.object({
  name: text(100).min(1, "Enter the homeowner name."),
  address: text(200).min(1, "Enter the installation street address."),
  city: text(150),
  phone: text(40).refine(
    (v) => !v || (/^[+\d\s().-]+$/.test(v) && v.replace(/\D/g, "").length >= 7),
    "Enter a valid phone number or leave it blank.",
  ),
  email: z.union([z.literal(""), text(255).email("Enter a valid email address or leave it blank.")]),
});

const itemSchema = z.object({
  name: text(200).min(1, "Name every custom item."),
  qty: z.number().finite().positive("Quantity must be greater than zero."),
  unitCost: z.number().finite().nonnegative(),
  laborHours: z.number().finite().nonnegative("Labor hours cannot be negative."),
  fixedPrice: z.number().finite().nonnegative().optional(),
});

export function validateStep(q: Quote, s: Settings, step: number): Record<string, string> {
  const errors: Record<string, string> = {};
  const record = (result: z.SafeParseReturnType<unknown, unknown>, prefix = "") => {
    if (!result.success) {
      for (const issue of result.error.issues) {
        errors[`${prefix}${issue.path.join(".")}`] = issue.message;
      }
    }
  };

  record(customerSchema.safeParse(q.customer), "customer.");
  record(z.object({ date, rep: text(100) }).safeParse({ date: q.date, rep: s.rep.name }));

  const tiers = q.mode === "single" ? q.tiers.slice(0, 1) : q.tiers;

  if (step >= 1) {
    if (!tiers.length || tiers.some((t) => !t.items.some((i) => i.kind === "equipment"))) {
      errors["equipment"] = "Add equipment to every option before continuing.";
    }
    if (
      tiers.some(
        (t) =>
          !t.name.trim() ||
          t.name.length > 100 ||
          !z.array(itemSchema).safeParse(t.items).success,
      )
    ) {
      errors["items"] = "Check option names, quantities, prices, and labor hours.";
    }
    record(
      z
        .object({
          margin: z.number().finite().min(0).max(95),
          labor: z.number().finite().nonnegative(),
          scope: text(10000),
        })
        .safeParse({ margin: s.marginPct, labor: s.laborRate, scope: q.scope }),
    );
  }

  if (step >= 2) {
    if (q.mode !== "single" && !tiers.some((t) => t.id === q.selectedTierId)) {
      errors["selection"] = "Choose an option to include in the agreement.";
    }
    record(
      z
        .object({
          depositPct: z.number().finite().min(0).max(100),
          apr: z.number().finite().nonnegative(),
          termMonths: z.number().finite().positive(),
        })
        .safeParse(q),
    );
  }

  if (step >= 3) {
    record(
      z
        .object({
          startDate: optionalDate,
          completionDate: optionalDate,
          notes: text(10000),
        })
        .safeParse(q),
    );
    if (q.startDate && q.completionDate && q.completionDate < q.startDate) {
      errors["completionDate"] = "Completion cannot be before the estimated start date.";
    }
  }

  return errors;
}
