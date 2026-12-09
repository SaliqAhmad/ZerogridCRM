import { crmUuid } from "@/lib/validation";
import { z } from "zod";
export const bulkTargetSchema = z.object({
  kind: z.enum(["lead", "household", "intake", "key", "inquiry"]),
  id: crmUuid(),
});
export const bulkActionSchema = z
  .object({
    orgId: crmUuid(),
    action: z.enum(["archive", "restore", "delete"]),
    archiveReason: z.string().trim().min(1).max(500).optional(),
    targets: z.array(bulkTargetSchema).min(1).max(100),
  })
  .superRefine((v, c) => {
    if (
      v.targets.some((t) => t.kind === "inquiry") &&
      (v.action !== "archive" || v.targets.some((t) => t.kind !== "inquiry"))
    )
      c.addIssue({ code: "custom", message: "Delete incoming inquiries in a separate selection" });
    if (new Set(v.targets.map((t) => t.kind + ":" + t.id)).size !== v.targets.length)
      c.addIssue({ code: "custom", message: "Select each record only once" });
    if (
      v.targets.some(
        (t) =>
          (t.kind === "key" && v.action !== "delete") ||
          (t.kind === "lead" && v.action === "delete"),
      )
    )
      c.addIssue({
        code: "custom",
        message: "Permanent deletion is limited to archived estimates and revoked keys",
      });
  });
