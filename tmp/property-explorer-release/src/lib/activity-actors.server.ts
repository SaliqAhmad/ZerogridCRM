import type { SupabaseClient } from "@supabase/supabase-js";

// Actor/user IDs reference auth.users, not profiles. Resolve profiles explicitly.
export async function loadActivityActors(
  supabase: Pick<SupabaseClient, "from">,
  userIds: (string | null)[],
): Promise<Map<string, string>> {
  const ids = [...new Set(userIds.filter((id): id is string => Boolean(id)))];
  if (!ids.length) return new Map();
  const { data, error } = await supabase
    .from("profiles")
    .select("id, full_name, email")
    .in("id", ids);
  if (error) {
    console.error("Activity profile lookup failed", { code: error.code, message: error.message });
    throw new Error("Could not load activity authors");
  }
  return new Map(
    (data ?? []).map((profile) => [
      profile.id as string,
      (profile.full_name || profile.email || "Former member") as string,
    ]),
  );
}

export function activityActorLabel(actors: Map<string, string>, userId: string | null): string {
  return userId ? (actors.get(userId) ?? "Former member") : "System";
}
