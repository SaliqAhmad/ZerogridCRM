export const PROFILE_AVATAR_BUCKET = "profile-avatars";
export const PROFILE_AVATAR_LIMIT = 2 * 1024 * 1024;

export const profileImageTypes = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
} as const;

const avatarPath =
  /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}\/[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}\.(jpg|png|webp)$/i;

export function isProfileAvatarPath(path: string | null | undefined): path is string {
  return !!path && avatarPath.test(path);
}

const profileQueries = new Set([
  "session-summary",
  "members",
  "dashboard",
  "lead",
  "audit",
  "chat-workspace",
  "chat-messages",
  "household-estimates",
]);

export function isProfileQuery(query: { queryKey: readonly unknown[] }) {
  return typeof query.queryKey[0] === "string" && profileQueries.has(query.queryKey[0]);
}
