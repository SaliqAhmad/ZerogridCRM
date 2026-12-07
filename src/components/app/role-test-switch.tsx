import { ChevronDown, FlaskConical } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { ROLE_TEST_COOKIE, type RoleTesting } from "@/lib/role-testing";

export function RoleTestSwitch({
  testing,
  orgId,
  userId,
}: {
  testing: RoleTesting;
  orgId: string;
  userId: string;
}) {
  const client = useQueryClient();
  const selected = testing.selectedRoleId ?? "actual";
  const label = testing.roles.find((role) => role.id === testing.selectedRoleId)?.name ?? "My role";
  async function switchRole(roleId: string) {
    await client.cancelQueries();
    client.clear();
    const value =
      roleId === "actual" ? "" : encodeURIComponent(JSON.stringify({ orgId, userId, roleId }));
    document.cookie = `${ROLE_TEST_COOKIE}=${value}; Path=/; SameSite=Lax; Max-Age=${value ? 86400 : 0}`;
    // Reload clears role-specific component state as well as cached data.
    window.location.assign("/");
  }
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="outline"
          size="sm"
          className="max-w-44 gap-1.5"
          aria-label={`Test role: ${label}`}
        >
          <FlaskConical className="size-4 shrink-0" aria-hidden="true" />
          <span className="truncate">{label}</span>
          <ChevronDown className="size-3 shrink-0" aria-hidden="true" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuLabel>Test workspace role</DropdownMenuLabel>
        <DropdownMenuRadioGroup value={selected} onValueChange={(value) => void switchRole(value)}>
          <DropdownMenuRadioItem value="actual">My role (reset)</DropdownMenuRadioItem>
          <DropdownMenuSeparator />
          {testing.roles.map((role) => (
            <DropdownMenuRadioItem key={role.id} value={role.id}>
              {role.name}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
