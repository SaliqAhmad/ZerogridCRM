import { useMemo } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { useWorkspace } from "./workspace";
import { useOrgMembers } from "./use-org-members";
import { seesAllHouseholds } from "@/lib/household-sales";
import type { AssignableMember } from "@/lib/team.functions";
import type { AssigneeIdentity } from "./assignee-avatars";
import { setTaskDone, type Task } from "@/lib/tasks.functions";

const taskViewKeys = new Set<unknown>([
  "tasks",
  "lead-tasks",
  "property-assignments",
  "task-count",
  "dashboard",
  "lead",
]);

export function useRefreshTaskViews(orgId: string) {
  const client = useQueryClient();
  return () => {
    void client.invalidateQueries({
      predicate: ({ queryKey }) => queryKey[1] === orgId && taskViewKeys.has(queryKey[0]),
    });
  };
}

export function useToggleTask(orgId: string) {
  const refreshTaskViews = useRefreshTaskViews(orgId);
  const toggle = useServerFn(setTaskDone);
  return useMutation({
    mutationFn: (input: { taskId: string; done: boolean }) => toggle({ data: { orgId, ...input } }),
    onSuccess: refreshTaskViews,
    onError: () => {
      refreshTaskViews();
      toast.error("Could not update the task");
    },
  });
}

export function useTaskMembers(orgId: string, enabled = true) {
  const query = useOrgMembers(orgId, enabled);
  const directory = useMemo(
    () => query.data && new Map(query.data.map((member) => [member.user_id, member])),
    [query.data],
  );
  return { query, directory };
}

export function taskAssigneeIdentities(
  ids: string[],
  members: ReadonlyMap<string, AssignableMember> | undefined,
  session: { userId: string; fullName: string; avatarPath?: string | null | undefined },
): AssigneeIdentity[] {
  return ids.map((id) => {
    const member = members?.get(id);
    if (member)
      return { id, name: member.full_name ?? member.email, avatarPath: member.avatar_path };
    if (id === session.userId)
      return { id, name: session.fullName, avatarPath: session.avatarPath };
    return { id, name: members ? "Former member" : "Team member" };
  });
}

export function useTaskPermissions(task: Task) {
  const { activeOrg, hasPermission, session } = useWorkspace();
  const writable = hasPermission("leads.edit");
  const canEdit = writable && (seesAllHouseholds(activeOrg) || task.created_by === session.userId);
  const canChangeStatus = canEdit || (writable && task.assignee_ids.includes(session.userId));
  return { canEdit, canChangeStatus };
}
