import { userErrorMessage } from "@/lib/user-error";
import { ContextualHelp } from "@/components/app/contextual-help";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { toast } from "sonner";
import { Plus, Edit2, Trash2, Users, Lock } from "lucide-react";
import {
  createRole,
  deleteRole,
  listRoles,
  updateRole,
  type RoleWithCount,
} from "@/lib/roles.functions";
import { PERMISSION_MODULES, type PermissionKey } from "@/lib/permissions";
import { ListSkeleton } from "@/components/app/workspace";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

const permissionLabels = new Map<PermissionKey, string>(
  PERMISSION_MODULES.flatMap((m) => m.permissions.map((p) => [p.key, p.label] as const)),
);
const ROLE_EDITOR_MODULES = PERMISSION_MODULES.map((module) => ({
  ...module,
  permissions: module.permissions.filter(
    (p) =>
      p.key !== "api_keys.manage" &&
      p.key !== "finances.view" &&
      p.key !== "proposals.manage_catalog",
  ),
})).filter((module) => module.permissions.length);

export function RolesManager({ orgId }: { orgId: string }) {
  const queryClient = useQueryClient();
  const fetchRoles = useServerFn(listRoles);
  const deleteRoleFn = useServerFn(deleteRole);

  const [createDialogOpen, setCreateDialogOpen] = useState(false);
  const [editingRole, setEditingRole] = useState<RoleWithCount | null>(null);

  const {
    data: roles,
    isLoading,
    isError,
    refetch,
  } = useQuery({
    queryKey: ["roles", orgId],
    queryFn: () => fetchRoles({ data: { orgId } }),
  });

  const deleteMutation = useMutation({
    mutationFn: (roleId: string) => deleteRoleFn({ data: { orgId, roleId } }),
    onSuccess: () => {
      toast.success("Role deleted successfully");
      queryClient.invalidateQueries({ queryKey: ["roles", orgId] });
      queryClient.invalidateQueries({ queryKey: ["members", orgId] });
    },
    onError: (e: Error) =>
      toast.error(userErrorMessage(e, "We couldn’t delete the role. Try again.")),
  });

  return (
    <div className="space-y-6 max-sm:space-y-3">
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 max-sm:gap-2">
        <div>
          <h2 className="text-lg font-semibold tracking-tight">Organization Roles</h2>
          <p className="text-sm text-muted-foreground">
            Configure system and custom roles with fine-grained functional permissions.
          </p>
        </div>
        <Button
          onClick={() => setCreateDialogOpen(true)}
          className="gap-2 max-sm:min-h-11 max-sm:w-full"
        >
          <Plus className="h-4 w-4" />
          Create Custom Role
        </Button>
      </div>

      {isError && !roles ? (
        <div role="alert">
          Could not load workspace roles.{" "}
          <Button variant="outline" onClick={() => void refetch()}>
            Retry
          </Button>
        </div>
      ) : isLoading || !roles ? (
        <ListSkeleton rows={4} />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 max-sm:gap-3">
          {roles.map((role) => (
            <Card key={role.id} className="relative overflow-hidden flex flex-col justify-between">
              <CardHeader className="pb-3 max-sm:p-3">
                <div className="flex items-start justify-between gap-2 max-sm:flex-wrap">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2 max-sm:flex-wrap max-sm:[overflow-wrap:anywhere]">
                      <CardTitle className="text-base">{role.name}</CardTitle>
                      {role.isSystem ? (
                        <Badge variant="outline" className="text-xs font-normal border-border">
                          System Role
                        </Badge>
                      ) : (
                        <Badge variant="secondary" className="text-xs font-normal">
                          Custom
                        </Badge>
                      )}
                    </div>
                    <CardDescription className="text-xs line-clamp-2">
                      {role.description || "No description provided."}
                    </CardDescription>
                  </div>
                  <Badge variant="outline" className="shrink-0 gap-1 text-xs">
                    <Users className="h-3 w-3" />
                    {role.memberCount} {role.memberCount === 1 ? "member" : "members"}
                  </Badge>
                </div>
              </CardHeader>
              <CardContent className="pt-0 space-y-4 max-sm:space-y-2 max-sm:px-3 max-sm:pb-3">
                <div className="rounded-md bg-muted/50 p-2.5 text-xs space-y-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-3 text-muted-foreground font-medium">
                    <span>Permissions</span>
                    <span>
                      {role.id === "super_admin"
                        ? "Full Access (All Modules)"
                        : `${role.permissions.length} granted`}
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-1">
                    {role.permissions.slice(0, 4).map((p) => (
                      <span
                        key={p}
                        className="inline-flex items-center rounded bg-background px-1.5 py-0.5 text-[11px] text-muted-foreground border border-border"
                      >
                        {permissionLabels.get(p) ?? p}
                      </span>
                    ))}
                    {role.permissions.length > 4 && (
                      <span className="text-[11px] text-muted-foreground self-center">
                        +{role.permissions.length - 4} more
                      </span>
                    )}
                  </div>
                </div>

                <div className="flex items-center justify-end gap-2 pt-2 border-t border-border">
                  <Button
                    variant="outline"
                    size="sm"
                    className="gap-1.5 text-xs max-sm:min-h-11"
                    disabled={role.id === "super_admin"}
                    onClick={() => setEditingRole(role)}
                  >
                    <Edit2 className="h-3.5 w-3.5" />
                    Edit Permissions
                  </Button>

                  {!role.isSystem && (
                    <Button
                      variant="ghost"
                      size="sm"
                      className="gap-1.5 text-xs text-destructive hover:text-destructive hover:bg-destructive/10 max-sm:min-h-11"
                      disabled={role.memberCount > 0 || deleteMutation.isPending}
                      title={
                        role.memberCount > 0
                          ? "Cannot delete role assigned to active members"
                          : "Delete custom role"
                      }
                      onClick={() => {
                        if (confirm(`Are you sure you want to delete the "${role.name}" role?`)) {
                          deleteMutation.mutate(role.id);
                        }
                      }}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      Delete
                    </Button>
                  )}
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      {/* Create Custom Role Dialog */}
      <CreateRoleDialog orgId={orgId} open={createDialogOpen} onOpenChange={setCreateDialogOpen} />

      {/* Edit Role Dialog */}
      {editingRole && (
        <EditRoleDialog
          orgId={orgId}
          role={editingRole}
          open={Boolean(editingRole)}
          onOpenChange={(o) => {
            if (!o) setEditingRole(null);
          }}
        />
      )}
    </div>
  );
}

function CreateRoleDialog({
  orgId,
  open,
  onOpenChange,
}: {
  orgId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const queryClient = useQueryClient();
  const createRoleFn = useServerFn(createRole);

  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [selectedPermissions, setSelectedPermissions] = useState<PermissionKey[]>([
    "leads.view",
    "leads.create",
    "inbox.view",
    "team.view",
  ]);

  const mutation = useMutation({
    mutationFn: () =>
      createRoleFn({
        data: {
          orgId,
          role: {
            name,
            description,
            baseRole: "sales",
            permissions: selectedPermissions,
          },
        },
      }),
    onSuccess: () => {
      toast.success("Custom role created");
      onOpenChange(false);
      setName("");
      setDescription("");
      queryClient.invalidateQueries({ queryKey: ["roles", orgId] });
    },
    onError: (e: Error) =>
      toast.error(userErrorMessage(e, "We couldn’t create the role. Try again.")),
  });

  function togglePermission(key: PermissionKey) {
    setSelectedPermissions((prev) =>
      prev.includes(key) ? prev.filter((p) => p !== key) : [...prev, key],
    );
  }

  function toggleModule(keys: PermissionKey[]) {
    const allSelected = keys.every((k) => selectedPermissions.includes(k));
    if (allSelected) {
      setSelectedPermissions((prev) => prev.filter((p) => !keys.includes(p)));
    } else {
      setSelectedPermissions((prev) => Array.from(new Set([...prev, ...keys])));
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl max-h-[calc(100dvh-1.5rem)] overflow-y-auto max-sm:px-3 max-sm:[&_input]:min-h-11 max-sm:[&_input]:text-base max-sm:[&_textarea]:text-base">
        <DialogHeader>
          <DialogTitle>Create Custom Role</DialogTitle>
          <DialogDescription>
            Specify a role name, description, and assign the permissions for team members.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-2">
          <div className="space-y-2">
            <Label htmlFor="role-name">Role Name *</Label>
            <Input
              id="role-name"
              placeholder="e.g. Regional Manager, Solar Consultant, Marketing"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="role-desc">Description</Label>
            <Textarea
              id="role-desc"
              placeholder="Brief summary of duties and responsibilities for this role..."
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </div>

          <div className="space-y-3 pt-2">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-1">
                <Label className="text-sm font-semibold">Module Permissions</Label>
                <ContextualHelp
                  label="Module Permissions"
                  description="These choices control which parts of the CRM people with this role can use and what they can do there."
                />
              </div>
              <span className="text-xs text-muted-foreground">
                {selectedPermissions.length} permissions selected
              </span>
            </div>

            <div className="space-y-4 rounded-lg border border-border p-4 bg-card max-sm:p-2.5">
              {ROLE_EDITOR_MODULES.map((module) => {
                const moduleKeys = module.permissions.map((p) => p.key as PermissionKey);
                const allSelected = moduleKeys.every((k) => selectedPermissions.includes(k));

                return (
                  <div
                    key={module.name}
                    className="space-y-2 pb-3 border-b border-border/60 last:border-0 last:pb-0"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                        {module.name}
                      </span>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="h-6 text-[11px] px-2 text-muted-foreground max-sm:min-h-11"
                        onClick={() => toggleModule(moduleKeys)}
                      >
                        {allSelected ? "Deselect module" : "Select all"}
                      </Button>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                      {module.permissions.map((perm) => {
                        const checked = selectedPermissions.includes(perm.key as PermissionKey);
                        return (
                          <div
                            key={perm.key}
                            className={`flex items-start space-x-2 rounded-md p-2 border transition-colors cursor-pointer max-sm:min-h-11 ${
                              checked
                                ? "border-primary/40 bg-primary/5"
                                : "border-border/60 hover:bg-muted/30"
                            }`}
                            onClick={() => togglePermission(perm.key as PermissionKey)}
                          >
                            <Checkbox
                              checked={checked}
                              onCheckedChange={() => togglePermission(perm.key as PermissionKey)}
                              className="mt-0.5"
                            />
                            <div className="space-y-0.5 leading-none">
                              <span className="text-xs font-medium text-foreground">
                                {perm.label}
                              </span>
                              <p className="text-[11px] text-muted-foreground">
                                {perm.description}
                              </p>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        <DialogFooter className="gap-2 max-sm:[&_button]:min-h-11">
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            onClick={() => mutation.mutate()}
            disabled={!name.trim() || selectedPermissions.length === 0 || mutation.isPending}
          >
            {mutation.isPending ? "Creating role..." : "Create Role"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function EditRoleDialog({
  orgId,
  role,
  open,
  onOpenChange,
}: {
  orgId: string;
  role: RoleWithCount;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const queryClient = useQueryClient();
  const updateRoleFn = useServerFn(updateRole);

  const [name, setName] = useState(role.name);
  const [description, setDescription] = useState(role.description);
  const [selectedPermissions, setSelectedPermissions] = useState<PermissionKey[]>(role.permissions);

  const mutation = useMutation({
    mutationFn: () =>
      updateRoleFn({
        data: {
          orgId,
          roleId: role.id,
          updates: {
            name: role.isSystem ? undefined : name,
            description,
            permissions: selectedPermissions,
          },
        },
      }),
    onSuccess: () => {
      toast.success("Role permissions updated");
      onOpenChange(false);
      queryClient.invalidateQueries({ queryKey: ["roles", orgId] });
      queryClient.invalidateQueries({ queryKey: ["members", orgId] });
    },
    onError: (e: Error) => toast.error(e.message || "Failed to update role"),
  });

  function togglePermission(key: PermissionKey) {
    // If admin role, prevent unchecking core access
    if (
      role.id === "admin" &&
      ["settings.view", "settings.manage_roles", "team.manage_roles"].includes(key)
    ) {
      toast.info("Admin role must retain core security and settings management");
      return;
    }

    setSelectedPermissions((prev) =>
      prev.includes(key) ? prev.filter((p) => p !== key) : [...prev, key],
    );
  }

  function toggleModule(keys: PermissionKey[]) {
    const allSelected = keys.every((k) => selectedPermissions.includes(k));
    if (allSelected) {
      // Don't deselect admin protected permissions
      setSelectedPermissions((prev) =>
        prev.filter((p) => {
          if (
            role.id === "admin" &&
            ["settings.view", "settings.manage_roles", "team.manage_roles"].includes(p)
          ) {
            return true;
          }
          return !keys.includes(p);
        }),
      );
    } else {
      setSelectedPermissions((prev) => Array.from(new Set([...prev, ...keys])));
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl max-h-[calc(100dvh-1.5rem)] overflow-y-auto max-sm:px-3 max-sm:[&_input]:min-h-11 max-sm:[&_input]:text-base max-sm:[&_textarea]:text-base">
        <DialogHeader>
          <div className="flex items-center gap-2">
            <DialogTitle>Edit Role: {role.name}</DialogTitle>
            {role.isSystem && (
              <Badge variant="outline" className="text-xs font-normal">
                System Default
              </Badge>
            )}
          </div>
          <DialogDescription>
            Update role details and customize permission privileges for members assigned to this
            role.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-2">
          {!role.isSystem && (
            <div className="space-y-2">
              <Label htmlFor="edit-role-name">Role Name *</Label>
              <Input id="edit-role-name" value={name} onChange={(e) => setName(e.target.value)} />
            </div>
          )}

          <div className="space-y-2">
            <Label htmlFor="edit-role-desc">Description</Label>
            <Textarea
              id="edit-role-desc"
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </div>

          <div className="space-y-3 pt-2">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-1">
                <Label className="text-sm font-semibold">Configured Permissions</Label>
                <ContextualHelp
                  label="Configured Permissions"
                  description="Saving changes updates access for everyone who has this role."
                />
              </div>
              <span className="text-xs text-muted-foreground">
                {selectedPermissions.length} enabled
              </span>
            </div>

            <div className="space-y-4 rounded-lg border border-border p-4 bg-card max-sm:p-2.5">
              {ROLE_EDITOR_MODULES.map((module) => {
                const moduleKeys = module.permissions.map((p) => p.key as PermissionKey);
                const allSelected = moduleKeys.every((k) => selectedPermissions.includes(k));

                return (
                  <div
                    key={module.name}
                    className="space-y-2 pb-3 border-b border-border/60 last:border-0 last:pb-0"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                        {module.name}
                      </span>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="h-6 text-[11px] px-2 text-muted-foreground max-sm:min-h-11"
                        onClick={() => toggleModule(moduleKeys)}
                      >
                        {allSelected ? "Deselect module" : "Select all"}
                      </Button>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                      {module.permissions.map((perm) => {
                        const checked = selectedPermissions.includes(perm.key as PermissionKey);
                        const isLockedAdmin =
                          role.id === "admin" &&
                          ["settings.view", "settings.manage_roles", "team.manage_roles"].includes(
                            perm.key,
                          );

                        return (
                          <div
                            key={perm.key}
                            className={`flex items-start space-x-2 rounded-md p-2 border transition-colors cursor-pointer max-sm:min-h-11 ${
                              checked
                                ? "border-primary/40 bg-primary/5"
                                : "border-border/60 hover:bg-muted/30"
                            } ${isLockedAdmin ? "opacity-90" : ""}`}
                            onClick={() => togglePermission(perm.key as PermissionKey)}
                          >
                            <Checkbox
                              checked={checked}
                              disabled={isLockedAdmin}
                              onCheckedChange={() => togglePermission(perm.key as PermissionKey)}
                              className="mt-0.5"
                            />
                            <div className="space-y-0.5 leading-none">
                              <div className="flex items-center gap-1.5">
                                <span className="text-xs font-medium text-foreground">
                                  {perm.label}
                                </span>
                                {isLockedAdmin && (
                                  <Lock className="h-3 w-3 text-muted-foreground" />
                                )}
                              </div>
                              <p className="text-[11px] text-muted-foreground">
                                {perm.description}
                              </p>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        <DialogFooter className="gap-2 max-sm:[&_button]:min-h-11">
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            onClick={() => mutation.mutate()}
            disabled={selectedPermissions.length === 0 || mutation.isPending}
          >
            {mutation.isPending ? "Saving..." : "Save Changes"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
