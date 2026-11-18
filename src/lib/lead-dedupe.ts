import type { SupabaseClient } from "@supabase/supabase-js";
import type { z } from "zod";
import { normalizeEmail, normalizePhone } from "@/lib/lead-import";
import type { publicLeadSchema } from "@/lib/schemas";

type Client = Pick<SupabaseClient, "rpc">;

export const leadContactIdentity = (
  email: string | null | undefined,
  phone: string | null | undefined,
) => ({ email: normalizeEmail(email) || null, phone: normalizePhone(phone) });

/**
 * Duplicate rule (shared by CSV import and the public API): an active lead in the
 * same organization with the same email (case-insensitive) or the same phone.
 * The website write calls this same lookup inside its database transaction.
 */
export async function findDuplicateLead(
  supabase: Client,
  orgId: string,
  email: string | null | undefined,
  phone: string | null | undefined,
): Promise<string | null> {
  const normalizedEmail = normalizeEmail(email);
  const trimmedPhone = phone?.trim() || null;
  if (!normalizedEmail && !trimmedPhone) return null;
  const { data, error } = await supabase.rpc("find_duplicate_lead", {
    p_org: orgId,
    p_email: normalizedEmail,
    p_phone: trimmedPhone,
  });
  if (error) throw new Error("Could not check for existing leads.");
  return data as string | null;
}

export function saveWebsiteInquiry(
  supabase: Client,
  orgId: string,
  apiKeyId: string,
  lead: z.infer<typeof publicLeadSchema>,
  campaign: string | null,
  idempotencyKey: string | null,
) {
  return supabase.rpc("save_website_inquiry", {
    p_org: orgId,
    p_api_key: apiKeyId,
    p_lead: lead,
    p_campaign: campaign,
    p_idempotency_key: idempotencyKey,
  });
}
