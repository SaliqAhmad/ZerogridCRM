import { z } from "zod";

/** Preserve the Zod 3 UUID syntax contract for existing CRM identifiers. Zod 4's
 * uuid() additionally enforces RFC version/variant bits; guid() checks the same
 * 8-4-4-4-12 hexadecimal syntax we accepted before the security upgrade.
 * Record membership and authorization are always checked separately. */
export function crmUuid(message = "Invalid uuid") {
  return z.guid({ error: message });
}
