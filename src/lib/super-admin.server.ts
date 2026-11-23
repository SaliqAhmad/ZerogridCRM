import { getSupabaseAdmin } from "@/integrations/supabase/client.server";

// The grants for these existing Auth accounts ship in migration 0047.
const devWorkspace = "33fd5846-363f-4c53-8eb5-dd492c732aaf";
const devUsers = new Set([
  "ae9f1ffe-19bf-447d-a0a9-e8e98adb279e",
  "c248dde8-24f6-4860-9428-23905aa49cd7",
]);

export function isWorkspaceDev(orgId: string, userId: string, roleId: string) {
  return roleId === "super_admin" && orgId === devWorkspace && devUsers.has(userId);
}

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
