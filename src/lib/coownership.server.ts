import type { SupabaseClient } from "@supabase/supabase-js";

export async function workspaceCoowners(admin: SupabaseClient, orgId: string) {
  const { data, error } = await admin
    .from("workspace_owners")
    .select("user_id")
    .eq("org_id", orgId);
  if (error) {
    if (["42P01", "PGRST205"].includes(error.code))
      return { available: false, userIds: [] as string[] };
    throw new Error("Could not verify workspace ownership.");
  }
  return {
    available: Boolean(data?.length),
    userIds: (data ?? []).map((row) => row.user_id as string),
  };
}
