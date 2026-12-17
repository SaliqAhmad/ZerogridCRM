import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { listAssignableMembers, type AssignableMember } from "@/lib/team.functions";
import { assignableMembers } from "@/lib/assignable-members";

/** Active identities for lead owners and task assignees. */
export function useOrgMembers(orgId: string, enabled = true) {
  const fetchMembers = useServerFn(listAssignableMembers);
  return useQuery({
    queryKey: ["members", orgId, "assignable"],
    enabled,
    queryFn: () => fetchMembers({ data: { orgId } }),
    select: (members) => assignableMembers(members),
    staleTime: 60_000,
  });
}

export function memberName(members: AssignableMember[] | undefined, userId: string | null) {
  if (!userId) return null;
  const m = members?.find((x) => x.user_id === userId);
  return m ? (m.full_name ?? m.email) : "Former member";
}
