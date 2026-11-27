/** Invitations are displayed in Teams but cannot own leads/tasks before joining. */
export function assignableMembers<T extends { user_id: string; status: "active" | "pending" }>(
  members: T[],
): T[] {
  return members.filter((member) => member.status === "active" && member.user_id.length > 0);
}
