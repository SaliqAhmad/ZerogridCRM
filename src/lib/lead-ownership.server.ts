import type { SupabaseClient } from "@supabase/supabase-js";

export function conversionOwner(
  client: SupabaseClient,
  orgId: string,
  userId: string,
  assignedTo: string | null,
) {
  return requireActiveLeadOwner(client, orgId, assignedTo ?? userId);
}

export async function requireActiveLeadOwner(
  client: SupabaseClient,
  orgId: string,
  userId: string,
) {
  if (!userId) throw new Error("Assign an owner before moving this pre-lead to Leads.");
  const { data, error } = await client
    .from("organization_members")
    .select("user_id")
    .eq("org_id", orgId)
    .eq("user_id", userId)
    .not("joined_at", "is", null)
    .maybeSingle();
  if (error || !data)
    throw new Error("Choose an active member of this workspace as the lead owner.");
  return userId;
}
