import type { SupabaseClient } from "@supabase/supabase-js";
import { normalizeEmail, normalizePhone } from "@/lib/lead-import";

type Client = Pick<SupabaseClient, "from">;

const quote = (v: string) => `"${v.replace(/["\\]/g, "")}"`;

export const leadContactIdentity = (
  email: string | null | undefined,
  phone: string | null | undefined,
) => ({ email: normalizeEmail(email) || null, phone: normalizePhone(phone) });

/**
 * Duplicate rule (shared by CSV import and the public API): an active lead in the
 * same organization with the same email (case-insensitive) or the same phone
 * (as typed, or digits only). Returns the existing lead id, or null.
 */
export async function findDuplicateLead(
  supabase: Client,
  orgId: string,
  email: string | null | undefined,
  phone: string | null | undefined,
): Promise<string | null> {
  const { email: e, phone: digits } = leadContactIdentity(email, phone);
  const raw = (phone ?? "").trim();
  const clauses: string[] = [];
  if (e) clauses.push(`email.ilike.${quote(e.replace(/[%_]/g, "\\$&"))}`);
  if (raw) clauses.push(`phone.eq.${quote(raw)}`);
  if (digits && digits !== raw) clauses.push(`phone.eq.${quote(digits)}`);
  if (!clauses.length) return null;

  const { data } = await supabase
    .from("leads")
    .select("id")
    .eq("org_id", orgId)
    .is("deleted_at", null)
    .or(clauses.join(","))
    .limit(1);
  return (data?.[0]?.id as string | undefined) ?? null;
}
