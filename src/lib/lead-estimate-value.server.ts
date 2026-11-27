import type { SupabaseClient } from "@supabase/supabase-js";

export async function savedLeadEstimateValue(admin: SupabaseClient, orgId: string, leadId: string) {
  const { data, error } = await admin.rpc("lead_saved_estimate_value", {
    p_org: orgId,
    p_lead: leadId,
  });
  if (error?.code === "PGRST202") return { unavailable: true, value: null };
  if (error) throw new Error("Could not read the saved estimate value.");
  const value = data == null ? null : Number(data);
  if (value !== null && (!Number.isFinite(value) || value < 0 || value > 100_000_000))
    throw new Error("The saved estimate value is invalid. Reopen the property estimate.");
  return { unavailable: false, value };
}
