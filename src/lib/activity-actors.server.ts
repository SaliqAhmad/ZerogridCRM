import type { SupabaseClient } from "@supabase/supabase-js";

// Actor/user IDs reference auth.users, not profiles. Resolve profiles explicitly.
export async function loadActivityProfiles(
  supabase: Pick<SupabaseClient, "from">,
  userIds: (string | null)[],
): Promise<Map<string, { name: string; avatarPath: string | null }>> {
  const ids = [...new Set(userIds.filter((id): id is string => Boolean(id)))];
  if (!ids.length) return new Map();
  const profiles = new Map<string, { name: string; avatarPath: string | null }>();
  for (let offset = 0; offset < ids.length; offset += 100) {
    const { data, error } = await supabase
      .from("profiles")
      .select("id, full_name, email, avatar_url")
      .in("id", ids.slice(offset, offset + 100));
    if (error) {
      console.error("Activity profile lookup failed", { code: error.code, message: error.message });
      throw new Error("Could not load activity authors");
    }
    for (const profile of data ?? []) {
      profiles.set(profile.id, {
        name: profile.full_name || profile.email || "Former member",
        avatarPath: profile.avatar_url ?? null,
      });
    }
  }
  return profiles;
}

export function activityActorProfile(
  profiles: Awaited<ReturnType<typeof loadActivityProfiles>>,
  userId: string | null,
  fallback = userId ? "Former member" : "System",
) {
  return (userId && profiles.get(userId)) || { name: fallback, avatarPath: null };
}
