import { Button } from "@/components/ui/button";
import { PreLeadLoading } from "./prelead-feedback";
import { useId } from "react";
import { countLabel } from "@/lib/count-label";
import { Checkbox } from "@/components/ui/checkbox";
import { useOrgMembers } from "./leads-ui";
import { ProfileAvatar } from "./profile-avatar";
import { useWorkspace } from "./workspace";
import { canAssignPreLeadTo } from "@/lib/sales-assignment";

export function SalesTeamPicker({
  owners,
  onChange,
  count,
  disabled = false,
  singleOwner = false,
}: {
  owners: string[];
  onChange: (value: string[]) => void;
  count: number;
  disabled?: boolean;
  singleOwner?: boolean;
}) {
  const fieldName = useId();
  const single = singleOwner || count === 1;
  const maxOwners = Math.min(count, 20);
  const { activeOrg, session } = useWorkspace();
  const members = useOrgMembers(activeOrg.org_id);
  const eligible =
    members.data?.filter(
      (m) =>
        m.status === "active" &&
        m.joined_at &&
        canAssignPreLeadTo(activeOrg.custom_role, {
          roleId: m.role,
          baseRole: m.base_role,
          permissions: m.permissions,
        }),
    ) ?? [];
  return (
    <fieldset disabled={disabled} className="min-w-0 space-y-2">
      <legend className="text-sm font-medium">{single ? "Owner" : "Owners"}</legend>
      <p className="text-xs text-muted-foreground">
        {single
          ? count === 1
            ? "Choose who will own this household."
            : "Choose one owner for all selected households."
          : "Choose one or more owners. Households are divided evenly, with one owner each."}
      </p>
      <div className="max-h-56 space-y-1 overflow-y-auto rounded-lg border p-2">
        {members.isPending || (members.isFetching && members.isError) ? (
          <div className="px-2">
            <PreLeadLoading
              compact
              title="Loading team members…"
              paused={members.fetchStatus === "paused"}
            />
          </div>
        ) : members.isError ? (
          <div className="space-y-2 p-2 text-sm">
            <p role="alert">Could not load team members.</p>
            <Button
              size="sm"
              variant="outline"
              type="button"
              onClick={() => void members.refetch()}
            >
              Try again
            </Button>
          </div>
        ) : !eligible.length ? (
          <p className="p-2 text-sm text-muted-foreground">
            No eligible team members are available.
          </p>
        ) : (
          eligible.map((member) => {
            const selected = owners.indexOf(member.user_id);
            const allocation =
              selected < 0
                ? 0
                : Math.floor(count / owners.length) + (selected < count % owners.length ? 1 : 0);
            return (
              <label
                key={member.user_id}
                className="flex min-h-11 cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 hover:bg-muted"
              >
                {single ? (
                  <input
                    type="radio"
                    name={fieldName}
                    checked={selected >= 0}
                    disabled={disabled}
                    onChange={() => onChange([member.user_id])}
                    className="size-4 shrink-0 accent-primary"
                  />
                ) : (
                  <Checkbox
                    checked={selected >= 0}
                    disabled={disabled || (selected < 0 && owners.length >= maxOwners)}
                    onCheckedChange={(checked) =>
                      onChange(
                        checked === true
                          ? [...owners, member.user_id]
                          : owners.filter((id) => id !== member.user_id),
                      )
                    }
                  />
                )}
                <ProfileAvatar
                  name={member.full_name || member.email}
                  path={member.avatar_path}
                  className="size-7"
                />
                <span className="min-w-0 flex-1 truncate text-sm">
                  {member.full_name || member.email}
                  {member.user_id === session.userId && " (You)"}
                  {member.role === "admin" && " · Admin"}
                  {member.role === "super_admin" && " · Super Admin"}
                </span>
                {!single && selected >= 0 && (
                  <span className="text-xs tabular-nums text-muted-foreground">
                    {allocation} {countLabel(allocation, "household")}
                  </span>
                )}
              </label>
            );
          })
        )}
      </div>
    </fieldset>
  );
}
