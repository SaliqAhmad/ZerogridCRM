import { requireOrgMembership } from "./org.server";
import type { SupabaseClient } from "@supabase/supabase-js";
export async function canViewFinances(client: SupabaseClient, userId: string, orgId: string) {
  const access = await requireOrgMembership(client, userId, orgId);
  return access.customRoleId === "super_admin";
}
