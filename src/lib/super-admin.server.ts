import { getSupabaseAdmin } from "@/integrations/supabase/client.server";

/** Service-only authority: never trust a role name stored in editable JSON. */
export async function workspaceSuperAdmins(orgId: string): Promise<string[]> {
  const { data, error } = await getSupabaseAdmin()
    .from("workspace_super_admins")
    .select("user_id")
    .eq("org_id", orgId);
  if (error) {
    if (["42P01", "PGRST205"].includes(error.code)) return [];
    throw new Error("Could not verify Super Admin access.");
  }
  return (data ?? []).map((row) => row.user_id as string);
}
