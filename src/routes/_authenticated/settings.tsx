import { ProfileAvatar } from "@/components/app/profile-avatar";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import {
  Shield,
  ShieldCheck,
  Plus,
  Edit2,
  Trash2,
  Users,
  CheckCircle2,
  Lock,
  History,
  Clock,
  Sliders,
  AlertTriangle,
  Save,
  RefreshCw,
  Eye,
  Check,
  Layers,
  Palette,
  Tag,
} from "lucide-react";

import { listAuditLog, type AuditEntry } from "@/lib/settings.functions";
import {
  createRole,
  deleteRole,
  listRoles,
  updateRole,
  type RoleWithCount,
} from "@/lib/roles.functions";
import { PERMISSION_MODULES, type PermissionKey } from "@/lib/permissions";
const ROLE_EDITOR_MODULES = PERMISSION_MODULES.map((module) => ({
  ...module,
  permissions: module.permissions.filter(
    (p) => p.key !== "finances.view" && p.key !== "proposals.manage_catalog",
  ),
})).filter((module) => module.permissions.length);

import { getWorkflowSettings, updateWorkflowSettings } from "@/lib/workflow.functions";
import {
  DEFAULT_INSTALLATION_STAGES,
  WORKFLOW_TYPES,
  WORKFLOW_LABELS,
  stagesForWorkflow,
  workflowOptions,
  type WorkflowType,
  DEFAULT_LEAD_STATUSES,
  DEFAULT_WORKFLOW_CONFIG,
  COLOR_PRESETS,
  getColorPreset,
  getDeadlineRowClasses,
  getDeadlineTextClasses,
  type OrgWorkflowConfig,
  type InstallationStageDefinition,
  type CustomLeadStatusDefinition,
  type ColorPreset,
  type DeadlineRulesConfig,
} from "@/lib/workflow";
import { cn } from "@/lib/utils";
import { useWorkspace, PageHeader, EmptyState, ListSkeleton } from "@/components/app/workspace";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

export const Route = createFileRoute("/_authenticated/settings")({
  head: () => ({
    meta: [
      { title: "Settings — ZeroGrid CRM" },
      { name: "description", content: "Roles, permissions, workflow settings, and audit logs." },
      { property: "og:title", content: "Settings — ZeroGrid CRM" },
      {
        property: "og:description",
        content: "Roles, permissions, workflow settings, and audit logs.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: SettingsPage,
});

const ACTION_LABELS: Record<string, string> = {
  "organization.created": "Organization created",
  "organization.status_changed": "Organization status changed",
  "member.invited": "Member added",
  "member.removed": "Member removed",
  "member.role_changed": "Member role changed",
  "api_key.created": "API key created",
  "api_key.revoked": "API key revoked",
  "lead.status_changed": "Lead status changed",
};

function describe(e: AuditEntry): string {
  const m = e.metadata;
  const label = ACTION_LABELS[e.action] ?? e.action;
  if (m["from"] !== undefined && m["to"] !== undefined)
    return `${label}: ${String(m["from"])} → ${String(m["to"])}`;
  if (m["name"]) return `${label}: ${String(m["name"])}`;
  if (m["role"]) return `${label} as ${String(m["role"])}`;
  return label;
}

function SettingsPage() {
  const { activeOrg, isAdmin, hasPermission } = useWorkspace();

  const canViewSettings = isAdmin || hasPermission("settings.view");
  const canManageRoles = isAdmin || hasPermission("settings.manage_roles");
  const canViewAudit = isAdmin || hasPermission("settings.manage_audit");

  if (!canViewSettings) {
    return (
      <>
        <PageHeader title="Settings" />
        <div className="p-8">
          <EmptyState
            title="Access Restricted"
            description="Ask an organization admin to access settings and role management."
          />
        </div>
      </>
    );
  }

  const defaultTab = isAdmin ? "workflow" : canManageRoles ? "roles" : "workflow";

  return (
    <>
      <PageHeader
        title="Settings"
        description={`Manage workflow stage timings, access control, and security for ${activeOrg.name}`}
      />
      <div className="max-w-6xl p-4 md:p-8 space-y-6">
        <Tabs defaultValue={defaultTab} className="space-y-6">
          <TabsList className="bg-muted p-1">
            <TabsTrigger value="workflow" className="gap-2">
              <Sliders className="h-4 w-4" />
              Workflow & Stage Deadlines
            </TabsTrigger>
            {canManageRoles ? (
              <TabsTrigger value="roles" className="gap-2">
                <Shield className="h-4 w-4" />
                Roles & Permissions
              </TabsTrigger>
            ) : null}
            {canViewAudit ? (
              <TabsTrigger value="audit" className="gap-2">
                <History className="h-4 w-4" />
                Audit Log
              </TabsTrigger>
            ) : null}
          </TabsList>

          <TabsContent value="workflow" className="space-y-6">
            {isAdmin ? (
              <WorkflowSettingsManager key={activeOrg.org_id} orgId={activeOrg.org_id} />
            ) : (
              <EmptyState
                title="Workflow settings"
                description="An admin can manage installation workflow stages."
              />
            )}
          </TabsContent>

          {canManageRoles ? (
            <TabsContent value="roles" className="space-y-6">
              <RolesManager orgId={activeOrg.org_id} />
            </TabsContent>
          ) : null}

          {canViewAudit ? (
            <TabsContent value="audit" className="space-y-6">
              <AuditLog orgId={activeOrg.org_id} />
            </TabsContent>
          ) : null}
        </Tabs>
      </div>
    </>
  );
}

function RolesManager({ orgId }: { orgId: string }) {
  const queryClient = useQueryClient();
  const fetchRoles = useServerFn(listRoles);
  const deleteRoleFn = useServerFn(deleteRole);

  const [createDialogOpen, setCreateDialogOpen] = useState(false);
  const [editingRole, setEditingRole] = useState<RoleWithCount | null>(null);

  const { data: roles, isLoading } = useQuery({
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
    onError: (e: Error) => toast.error(e.message || "Could not delete role"),
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-semibold tracking-tight">Organization Roles</h2>
          <p className="text-sm text-muted-foreground">
            Configure system and custom roles with fine-grained functional permissions.
          </p>
        </div>
        <Button onClick={() => setCreateDialogOpen(true)} className="gap-2">
          <Plus className="h-4 w-4" />
          Create Custom Role
        </Button>
      </div>

      {isLoading || !roles ? (
        <ListSkeleton rows={4} />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {roles.map((role) => (
            <Card key={role.id} className="relative overflow-hidden flex flex-col justify-between">
              <CardHeader className="pb-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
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
              <CardContent className="pt-0 space-y-4">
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
                        {p}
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
                    className="gap-1.5 text-xs"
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
                      className="gap-1.5 text-xs text-destructive hover:text-destructive hover:bg-destructive/10"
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
    onError: (e: Error) => toast.error(e.message || "Failed to create role"),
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
      <DialogContent className="max-w-2xl max-h-[calc(100dvh-1.5rem)] overflow-y-auto">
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
              <Label className="text-sm font-semibold">Module Permissions</Label>
              <span className="text-xs text-muted-foreground">
                {selectedPermissions.length} permissions selected
              </span>
            </div>

            <div className="space-y-4 rounded-lg border border-border p-4 bg-card">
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
                        className="h-6 text-[11px] px-2 text-muted-foreground"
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
                            className={`flex items-start space-x-2 rounded-md p-2 border transition-colors cursor-pointer ${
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

        <DialogFooter className="gap-2">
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
      <DialogContent className="max-w-2xl max-h-[calc(100dvh-1.5rem)] overflow-y-auto">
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
              <Label className="text-sm font-semibold">Configured Permissions</Label>
              <span className="text-xs text-muted-foreground">
                {selectedPermissions.length} enabled
              </span>
            </div>

            <div className="space-y-4 rounded-lg border border-border p-4 bg-card">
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
                        className="h-6 text-[11px] px-2 text-muted-foreground"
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
                            className={`flex items-start space-x-2 rounded-md p-2 border transition-colors cursor-pointer ${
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

        <DialogFooter className="gap-2">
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

function AuditLog({ orgId }: { orgId: string }) {
  const [page, setPage] = useState(1);
  const fetchLog = useServerFn(listAuditLog);
  const { data, isLoading } = useQuery({
    queryKey: ["audit", orgId, page],
    queryFn: () => fetchLog({ data: { orgId, page } }),
  });

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Audit log</CardTitle>
        <CardDescription>Security, team, API key and lead status changes.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {isLoading || !data ? (
          <ListSkeleton rows={4} />
        ) : data.entries.length === 0 ? (
          <p className="text-sm text-muted-foreground">No changes recorded yet.</p>
        ) : (
          <ul className="divide-y divide-border">
            {data.entries.map((e) => (
              <li key={e.id} className="flex items-start justify-between gap-4 py-2.5 text-sm">
                <span>
                  {describe(e)}
                  <span className="ml-2 inline-flex items-center gap-1 align-middle text-xs text-muted-foreground">
                    <ProfileAvatar name={e.actor} path={e.avatarPath} className="size-4 text-xs" />{" "}
                    by {e.actor}
                  </span>
                </span>
                <span className="shrink-0 text-xs text-muted-foreground">
                  {new Date(e.created_at).toLocaleString()}
                </span>
              </li>
            ))}
          </ul>
        )}
        <div className="flex gap-2">
          <Button
            variant="outline"
            size="sm"
            disabled={page <= 1}
            onClick={() => setPage((p) => p - 1)}
          >
            Newer
          </Button>
          <Button
            variant="outline"
            size="sm"
            disabled={!data?.hasMore}
            onClick={() => setPage((p) => p + 1)}
          >
            Older
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}

function ColorPresetSelector({
  value,
  onChange,
  className,
}: {
  value: string;
  onChange: (val: string) => void;
  className?: string;
}) {
  const current = getColorPreset(value);

  return (
    <Select value={current.id} onValueChange={onChange}>
      <SelectTrigger className={cn("h-8 text-xs font-medium w-44 bg-background", className)}>
        <div className="flex items-center gap-2 truncate">
          <span className={cn("h-3 w-3 rounded-full shrink-0 shadow-xs", current.previewBg)} />
          <span className="truncate">{current.name}</span>
        </div>
      </SelectTrigger>
      <SelectContent>
        {COLOR_PRESETS.map((preset) => (
          <SelectItem key={preset.id} value={preset.id} className="text-xs">
            <div className="flex items-center gap-2">
              <span className={cn("h-3 w-3 rounded-full shrink-0 shadow-xs", preset.previewBg)} />
              <span>{preset.name}</span>
            </div>
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

function WorkflowSettingsManager({ orgId }: { orgId: string }) {
  const queryClient = useQueryClient();
  const fetchSettings = useServerFn(getWorkflowSettings);
  const saveSettings = useServerFn(updateWorkflowSettings);

  const { data: config, isLoading } = useQuery({
    queryKey: ["workflow-settings", orgId],
    queryFn: () => fetchSettings({ data: { orgId } }),
  });

  const [stages, setStages] = useState<InstallationStageDefinition[]>(DEFAULT_INSTALLATION_STAGES);
  const [track, setTrack] = useState<WorkflowType | "legacy">("general_rebates");
  const [trackDrafts, setTrackDrafts] = useState<OrgWorkflowConfig["tracks"]>({});
  const [workflowNames, setWorkflowNames] = useState<OrgWorkflowConfig["workflowNames"]>({});
  const [newWorkflowName, setNewWorkflowName] = useState("");
  const choices = workflowOptions({
    ...(config ?? DEFAULT_WORKFLOW_CONFIG),
    tracks: { ...config?.tracks, ...trackDrafts },
    workflowNames: { ...config?.workflowNames, ...workflowNames },
  });
  const selectedStages =
    track === "legacy"
      ? stages
      : stagesForWorkflow(
          {
            ...(config ?? DEFAULT_WORKFLOW_CONFIG),
            tracks: { ...config?.tracks, ...trackDrafts },
          },
          track,
        );
  function editStages(
    change: (items: InstallationStageDefinition[]) => InstallationStageDefinition[],
  ) {
    if (track === "legacy") setStages(change);
    else
      setTrackDrafts({
        ...trackDrafts,
        [track]: change(selectedStages).map((stage, order) => ({ ...stage, order })),
      });
  }
  function moveStage(index: number, offset: number) {
    editStages((items) => {
      const next = [...items];
      const [stage] = next.splice(index, 1);
      if (stage) next.splice(index + offset, 0, stage);
      return next;
    });
  }
  const [leadStatuses, setLeadStatuses] =
    useState<CustomLeadStatusDefinition[]>(DEFAULT_LEAD_STATUSES);
  const [warningDays, setWarningDays] = useState(2);
  const [severeDays, setSevereDays] = useState(5);
  const [warningColor, setWarningColor] = useState("yellow");
  const [overdueColor, setOverdueColor] = useState("amber");
  const [severeColor, setSevereColor] = useState("rose");
  const [normalColor, setNormalColor] = useState("slate");
  const [enabled, setEnabled] = useState(true);

  // New custom status dialog state
  const [newStatusOpen, setNewStatusOpen] = useState(false);
  const [newStatusName, setNewStatusName] = useState("");
  const [newStatusDesc, setNewStatusDesc] = useState("");
  const [newStatusColor, setNewStatusColor] = useState("blue");

  useEffect(() => {
    if (config) {
      if (config.stages?.length) setStages(config.stages);
      if (config.leadStatuses?.length) setLeadStatuses(config.leadStatuses);
      if (config.deadlines) {
        setEnabled(config.deadlines.enabled ?? true);
        setWarningDays(config.deadlines.warningThresholdDays ?? 2);
        setSevereDays(config.deadlines.severeThresholdDays ?? 5);
        setWarningColor(config.deadlines.warningColor ?? "yellow");
        setOverdueColor(config.deadlines.overdueColor ?? "amber");
        setSevereColor(config.deadlines.severeColor ?? "rose");
        setNormalColor(config.deadlines.normalColor ?? "slate");
      }
    }
  }, [config]);

  const deadlineRules: DeadlineRulesConfig = {
    enabled,
    warningThresholdDays: warningDays,
    severeThresholdDays: severeDays,
    warningColor,
    overdueColor,
    severeColor,
    normalColor,
  };

  const saveMutation = useMutation({
    mutationFn: async () => {
      return saveSettings({
        data: {
          orgId,
          config: {
            stages,
            tracks: trackDrafts,
            workflowNames,
            leadStatuses,
            deadlines: deadlineRules,
          },
        },
      });
    },
    onSuccess: (saved) => {
      queryClient.setQueryData(["workflow-settings", orgId], saved);
      setTrackDrafts({});
      setWorkflowNames({});
      toast.success("Workflow settings saved");
      queryClient.invalidateQueries();
    },
    onError: (e: Error) => toast.error(e.message || "Failed to save workflow settings"),
  });

  const handleStageDurationChange = (stageId: string, days: number) => {
    editStages((prev) =>
      prev.map((s) => (s.id === stageId ? { ...s, defaultDurationDays: Math.max(0, days) } : s)),
    );
  };

  const handleStageColorChange = (stageId: string, colorPresetId: string) => {
    const preset = getColorPreset(colorPresetId);
    editStages((prev) =>
      prev.map((s) => (s.id === stageId ? { ...s, color: preset.badgeClass } : s)),
    );
  };

  const handleStatusChange = (
    statusId: string,
    field: "name" | "description" | "isActive" | "color",
    val: string | boolean,
  ) => {
    setLeadStatuses((prev) =>
      prev.map((s) => {
        if (s.id !== statusId) return s;
        if (field === "color") {
          const preset = getColorPreset(String(val));
          return { ...s, color: preset.badgeClass };
        }
        return { ...s, [field]: val };
      }),
    );
  };

  const handleAddCustomStatus = () => {
    if (!newStatusName.trim()) {
      toast.error("Please enter a status name");
      return;
    }
    const cleanId = newStatusName
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]/g, "_");
    if (leadStatuses.some((s) => s.id === cleanId)) {
      toast.error("A status with a similar name already exists");
      return;
    }
    const preset = getColorPreset(newStatusColor);
    const newStatus: CustomLeadStatusDefinition = {
      id: cleanId,
      name: newStatusName.trim(),
      description: newStatusDesc.trim(),
      color: preset.badgeClass,
      isActive: true,
    };
    setLeadStatuses((prev) => [...prev, newStatus]);
    setNewStatusName("");
    setNewStatusDesc("");
    setNewStatusColor("blue");
    setNewStatusOpen(false);
    toast.success(`Added custom status "${newStatus.name}"`);
  };

  const handleResetToDefaults = () => {
    if (track === "legacy") setStages(DEFAULT_INSTALLATION_STAGES);
    else
      editStages(() =>
        stagesForWorkflow(
          DEFAULT_WORKFLOW_CONFIG,
          track.startsWith("custom_") ? "general_rebates" : track,
        ),
      );
    setLeadStatuses(DEFAULT_LEAD_STATUSES);
    setWarningDays(DEFAULT_WORKFLOW_CONFIG.deadlines.warningThresholdDays);
    setSevereDays(DEFAULT_WORKFLOW_CONFIG.deadlines.severeThresholdDays);
    setWarningColor(DEFAULT_WORKFLOW_CONFIG.deadlines.warningColor);
    setOverdueColor(DEFAULT_WORKFLOW_CONFIG.deadlines.overdueColor);
    setSevereColor(DEFAULT_WORKFLOW_CONFIG.deadlines.severeColor);
    setNormalColor(DEFAULT_WORKFLOW_CONFIG.deadlines.normalColor);
    setEnabled(true);
    toast.info("Reset to standard defaults (unsaved)");
  };

  if (isLoading && !config) {
    return <ListSkeleton rows={6} />;
  }

  return (
    <div className="space-y-6">
      {/* Top action header */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-border/80 bg-card p-5 shadow-xs">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <Sliders className="h-5 w-5 text-primary" />
            <h3 className="font-semibold text-base text-foreground">
              Lead Statuses, Stage Deadlines & Color Rules
            </h3>
          </div>
          <p className="text-xs text-muted-foreground">
            Customize lead status labels and color codes, configure whole-home installation stage
            targets, and customize deadline highlight themes.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={handleResetToDefaults}
            disabled={saveMutation.isPending}
          >
            <RefreshCw className="mr-2 h-3.5 w-3.5" /> Reset Defaults
          </Button>
          <Button
            size="sm"
            onClick={() => saveMutation.mutate()}
            disabled={saveMutation.isPending}
            className="bg-primary text-primary-foreground font-semibold hover:bg-primary/90"
          >
            <Save className="mr-2 h-4 w-4" />
            {saveMutation.isPending ? "Saving Settings…" : "Save Settings"}
          </Button>
        </div>
      </div>

      {/* 1. Stage Deadline & Highlighting Rules */}
      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-3 gap-2">
            <CardTitle className="text-base flex items-center gap-2">
              <Clock className="h-4 w-4 text-primary" />
              Stage Deadline & Highlighting Rules
            </CardTitle>
            <Badge variant="outline" className="text-xs font-normal">
              Automated Highlighting
            </Badge>
          </div>
          <CardDescription>
            Configure the schedule thresholds and customize the color codes used for warning and
            overdue row highlights across your Leads pipeline.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-5">
          <div className="flex items-center space-x-2">
            <Checkbox
              id="deadlines-enabled"
              checked={enabled}
              onCheckedChange={(c) => setEnabled(Boolean(c))}
            />
            <Label htmlFor="deadlines-enabled" className="text-sm font-medium cursor-pointer">
              Enable automated deadline tracking and row highlighting in Leads pipeline
            </Label>
          </div>

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 pt-2">
            {/* Warning rule */}
            <div className="space-y-3 rounded-lg border p-4 bg-muted/20">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-1.5 font-semibold text-xs text-foreground">
                  <Clock className="h-4 w-4 text-primary" />
                  Approaching Due Date
                </div>
                <Badge
                  variant="outline"
                  className={cn("text-[10px] py-0 border", getColorPreset(warningColor).badgeClass)}
                >
                  Warning
                </Badge>
              </div>
              <div className="space-y-1">
                <Label htmlFor="warning-days" className="text-xs text-muted-foreground">
                  Days before due date to alert:
                </Label>
                <div className="flex items-center gap-2">
                  <Input
                    id="warning-days"
                    type="number"
                    min={0}
                    max={30}
                    className="w-20 font-bold h-8"
                    value={warningDays}
                    onChange={(e) => setWarningDays(Number(e.target.value))}
                  />
                  <span className="text-xs text-muted-foreground">days prior</span>
                </div>
              </div>
              <div className="space-y-1">
                <Label className="text-xs text-muted-foreground flex items-center gap-1">
                  <Palette className="h-3 w-3" /> Warning Color Code:
                </Label>
                <ColorPresetSelector
                  value={warningColor}
                  onChange={setWarningColor}
                  className="w-full"
                />
              </div>
            </div>

            {/* Overdue rule */}
            <div className="space-y-3 rounded-lg border p-4 bg-muted/20">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-1.5 font-semibold text-xs text-foreground">
                  <AlertTriangle className="h-4 w-4 text-primary" />
                  Overdue Milestone
                </div>
                <Badge
                  variant="outline"
                  className={cn("text-[10px] py-0 border", getColorPreset(overdueColor).badgeClass)}
                >
                  Overdue
                </Badge>
              </div>
              <div className="space-y-1">
                <p className="text-xs text-muted-foreground">
                  Triggered immediately once a stage passes its scheduled target duration.
                </p>
                <div className="pt-2 text-[11px] font-medium text-muted-foreground">
                  Standard Overdue Alert
                </div>
              </div>
              <div className="space-y-1">
                <Label className="text-xs text-muted-foreground flex items-center gap-1">
                  <Palette className="h-3 w-3" /> Overdue Color Code:
                </Label>
                <ColorPresetSelector
                  value={overdueColor}
                  onChange={setOverdueColor}
                  className="w-full"
                />
              </div>
            </div>

            {/* Critical rule */}
            <div className="space-y-3 rounded-lg border p-4 bg-muted/20">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-1.5 font-semibold text-xs text-foreground">
                  <AlertTriangle className="h-4 w-4 text-destructive" />
                  Critical Escalation
                </div>
                <Badge
                  variant="outline"
                  className={cn("text-[10px] py-0 border", getColorPreset(severeColor).badgeClass)}
                >
                  Critical
                </Badge>
              </div>
              <div className="space-y-1">
                <Label htmlFor="severe-days" className="text-xs text-muted-foreground">
                  Days past due to escalate:
                </Label>
                <div className="flex items-center gap-2">
                  <Input
                    id="severe-days"
                    type="number"
                    min={1}
                    max={60}
                    className="w-20 font-bold h-8"
                    value={severeDays}
                    onChange={(e) => setSevereDays(Number(e.target.value))}
                  />
                  <span className="text-xs text-muted-foreground">days overdue</span>
                </div>
              </div>
              <div className="space-y-1">
                <Label className="text-xs text-muted-foreground flex items-center gap-1">
                  <Palette className="h-3 w-3" /> Critical Color Code:
                </Label>
                <ColorPresetSelector
                  value={severeColor}
                  onChange={setSevereColor}
                  className="w-full"
                />
              </div>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* 2. Commercial Lead Statuses & Color Codes */}
      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-1">
              <CardTitle className="text-base flex items-center gap-2">
                <Tag className="h-4 w-4 text-primary" />
                Commercial Lead Statuses & Color Codes
              </CardTitle>
              <CardDescription>
                Customize pipeline status display names, badge color codes, and descriptions. These
                colors are reflected on lead cards and badges.
              </CardDescription>
            </div>
            <Button size="sm" variant="outline" onClick={() => setNewStatusOpen(true)}>
              <Plus className="mr-1.5 h-3.5 w-3.5" /> Add Status
            </Button>
          </div>
        </CardHeader>
        <CardContent>
          <div className="divide-y divide-border rounded-lg border overflow-hidden">
            {leadStatuses.map((st) => {
              const currentPreset = getColorPreset(st.color);
              return (
                <div
                  key={st.id}
                  className="p-4 flex flex-col md:flex-row md:items-center justify-between gap-4 hover:bg-muted/30 transition-colors"
                >
                  <div className="space-y-1.5 flex-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2.5">
                      <Input
                        value={st.name}
                        onChange={(e) => handleStatusChange(st.id, "name", e.target.value)}
                        className="h-8 text-sm font-semibold max-w-[200px]"
                      />
                      <Badge
                        variant="outline"
                        className={cn("text-xs font-medium border", st.color)}
                      >
                        {st.name}
                      </Badge>
                      <span className="text-[11px] text-muted-foreground font-mono">
                        id: {st.id}
                      </span>
                      {st.isWon ? (
                        <Badge
                          variant="secondary"
                          className="text-[10px] py-0 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                        >
                          Won Outcome
                        </Badge>
                      ) : null}
                      {st.isLost ? (
                        <Badge
                          variant="secondary"
                          className="text-[10px] py-0 bg-rose-500/15 text-rose-700 dark:text-rose-300"
                        >
                          Lost Outcome
                        </Badge>
                      ) : null}
                    </div>
                    <Input
                      value={st.description}
                      onChange={(e) => handleStatusChange(st.id, "description", e.target.value)}
                      placeholder="Status description or criteria..."
                      className="h-7 text-xs text-muted-foreground"
                    />
                  </div>

                  <div className="flex flex-wrap items-center gap-4 shrink-0">
                    <div className="space-y-1">
                      <Label className="text-[11px] text-muted-foreground flex items-center gap-1">
                        <Palette className="h-3 w-3" /> Badge Color:
                      </Label>
                      <ColorPresetSelector
                        value={currentPreset.id}
                        onChange={(colId) => handleStatusChange(st.id, "color", colId)}
                      />
                    </div>

                    <div className="flex items-center gap-2 pt-4">
                      <Checkbox
                        id={`active-${st.id}`}
                        checked={st.isActive}
                        onCheckedChange={(c) => handleStatusChange(st.id, "isActive", Boolean(c))}
                      />
                      <Label htmlFor={`active-${st.id}`} className="text-xs cursor-pointer">
                        Active
                      </Label>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </CardContent>
      </Card>

      {/* 3. Whole-Home Installation Stage Durations & Colors */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base flex items-center gap-2">
            <Layers className="h-4 w-4 text-primary" />
            Installation workflows
          </CardTitle>
          <CardDescription>
            Choose a workflow to manage its stages. New workflows start with General Rebates stages
            and can be edited independently. The last stage marks completion. Move any leads in a
            stage before deleting it.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
            <div className="space-y-1">
              <Label htmlFor="installation-workflow">Workflow</Label>
              <Select value={track} onValueChange={(value) => setTrack(value as typeof track)}>
                <SelectTrigger id="installation-workflow" className="w-full sm:w-56">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {choices.map((option) => (
                    <SelectItem key={option.id} value={option.id}>
                      {option.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Input
                aria-label="New workflow name"
                placeholder="New workflow name"
                maxLength={100}
                value={newWorkflowName}
                onChange={(event) => setNewWorkflowName(event.target.value)}
                className="w-full sm:w-52"
              />
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={newWorkflowName.trim().length < 2 || choices.length >= 22}
                onClick={() => {
                  const id = `custom_${crypto.randomUUID().replaceAll("-", "_")}` as WorkflowType;
                  setTrackDrafts({
                    ...trackDrafts,
                    [id]: stagesForWorkflow(DEFAULT_WORKFLOW_CONFIG, "general_rebates"),
                  });
                  setWorkflowNames({ ...workflowNames, [id]: newWorkflowName.trim() });
                  setTrack(id);
                  setNewWorkflowName("");
                }}
              >
                <Plus /> Add workflow
              </Button>
            </div>
            {track !== "legacy" && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={selectedStages.length >= 40}
                onClick={() =>
                  editStages((items) => [
                    ...items,
                    {
                      id: "stage_" + crypto.randomUUID().replaceAll("-", "_"),
                      name: "New stage",
                      description: "",
                      order: items.length,
                      color: getColorPreset("blue").badgeClass,
                      defaultDurationDays: 0,
                    },
                  ])
                }
              >
                <Plus /> Add stage
              </Button>
            )}
          </div>
          {track !== "legacy" && (
            <div className="mb-4 rounded-lg border bg-muted/30 p-4">
              <Label htmlFor="proposal-creation-stage">Proposal creation stage</Label>
              <select
                id="proposal-creation-stage"
                className="field mt-2 max-w-md"
                value={selectedStages.find((stage) => stage.proposalStage)?.id ?? ""}
                onChange={(event) =>
                  editStages((items) =>
                    items.map((stage) => ({
                      ...stage,
                      proposalStage: stage.id === event.target.value,
                    })),
                  )
                }
              >
                <option value="" disabled>
                  Select a stage
                </option>
                {selectedStages.map((stage) => (
                  <option key={stage.id} value={stage.id}>
                    {stage.name}
                  </option>
                ))}
              </select>
              <p className="mt-2 text-xs text-muted-foreground">
                Users with proposal creation permission can create a proposal at this stage.
                Renaming or reordering a stage keeps this setting intact. Existing proposals remain
                accessible afterward.
              </p>
            </div>
          )}
          <div className="divide-y divide-border rounded-lg border overflow-hidden">
            {selectedStages.map((stage, index) => {
              const isTerminal = stage.isTerminal || stage.id === "not_started";
              const stagePreset = getColorPreset(stage.color);
              return (
                <div
                  key={stage.id}
                  className="p-4 flex flex-col md:flex-row md:items-center justify-between gap-4 hover:bg-muted/30 transition-colors"
                >
                  <div className="space-y-1 flex-1">
                    <div className="flex items-center gap-2.5">
                      {track === "legacy" ? (
                        <span className="font-semibold text-sm">{stage.name}</span>
                      ) : (
                        <Input
                          aria-label={"Stage " + (index + 1) + " name"}
                          value={stage.name}
                          maxLength={120}
                          onChange={(event) =>
                            editStages((items) =>
                              items.map((item) =>
                                item.id === stage.id ? { ...item, name: event.target.value } : item,
                              ),
                            )
                          }
                        />
                      )}
                      <Badge
                        variant="outline"
                        className={cn("text-[10px] py-0 border", stage.color)}
                      >
                        {stage.name}
                      </Badge>
                      {stage.isTerminal ? (
                        <Badge variant="secondary" className="text-[10px] py-0">
                          Final Stage
                        </Badge>
                      ) : null}
                    </div>
                    {track === "legacy" ? (
                      <p className="text-xs text-muted-foreground">{stage.description}</p>
                    ) : (
                      <>
                        <Input
                          aria-label={"Stage " + (index + 1) + " description"}
                          placeholder="Stage description"
                          value={stage.description}
                          maxLength={500}
                          onChange={(event) =>
                            editStages((items) =>
                              items.map((item) =>
                                item.id === stage.id
                                  ? { ...item, description: event.target.value }
                                  : item,
                              ),
                            )
                          }
                        />
                        <div className="flex flex-wrap items-center gap-1">
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            disabled={index === 0 || (index === 1 && stage.adminOnly)}
                            onClick={() => moveStage(index, -1)}
                          >
                            Move up
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            disabled={
                              index === selectedStages.length - 1 ||
                              (index === 0 && selectedStages[1]?.adminOnly)
                            }
                            onClick={() => moveStage(index, 1)}
                          >
                            Move down
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            className="text-destructive"
                            disabled={
                              selectedStages.length === 1 ||
                              stage.required ||
                              stage.proposalStage ||
                              (index === 0 && selectedStages[1]?.adminOnly)
                            }
                            onClick={() =>
                              editStages((items) => items.filter((item) => item.id !== stage.id))
                            }
                          >
                            Remove stage
                          </Button>
                          {stage.adminOnly && <Badge variant="secondary">Admins only</Badge>}
                          {stage.required && <Badge variant="secondary">Required</Badge>}
                          {stage.proposalStage && (
                            <Badge variant="secondary">Proposal creation</Badge>
                          )}
                        </div>
                      </>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-4 shrink-0">
                    <div className="space-y-1">
                      <Label className="text-[11px] text-muted-foreground flex items-center gap-1">
                        <Palette className="h-3 w-3" /> Stage Color:
                      </Label>
                      <ColorPresetSelector
                        value={stagePreset.id}
                        onChange={(colId) => handleStageColorChange(stage.id, colId)}
                      />
                    </div>

                    <div className="space-y-1">
                      <Label
                        htmlFor={`duration-${stage.id}`}
                        className="text-[11px] text-muted-foreground"
                      >
                        Target Duration:
                      </Label>
                      <div className="flex items-center gap-1.5">
                        <Input
                          id={`duration-${stage.id}`}
                          type="number"
                          min={0}
                          max={180}
                          disabled={isTerminal}
                          value={stage.defaultDurationDays}
                          onChange={(e) =>
                            handleStageDurationChange(stage.id, Number(e.target.value))
                          }
                          className="w-20 font-bold text-center h-8"
                        />
                        <span className="text-xs text-muted-foreground w-10">
                          {isTerminal ? "—" : "days"}
                        </span>
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </CardContent>
      </Card>

      {/* 4. Live Visual Highlighting Preview */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base flex items-center gap-2">
            <Eye className="h-4 w-4 text-primary" />
            Live Table Row Highlighting & Status Preview
          </CardTitle>
          <CardDescription>
            Real-time preview of how leads appear in your pipeline with your selected color codes
            and deadline thresholds.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {/* Status badges strip preview */}
          <div className="rounded-lg border p-3.5 bg-muted/10 space-y-2">
            <span className="text-xs font-semibold text-muted-foreground block">
              Configured Commercial Status Badges:
            </span>
            <div className="flex flex-wrap gap-2">
              {leadStatuses
                .filter((s) => s.isActive)
                .map((st) => (
                  <Badge
                    key={st.id}
                    variant="outline"
                    className={cn("text-xs font-medium border", st.color)}
                  >
                    {st.name}
                  </Badge>
                ))}
            </div>
          </div>

          {/* Normal row */}
          <div
            className={cn(
              "rounded-lg border p-3 flex flex-wrap items-center justify-between gap-3 text-xs",
              getDeadlineRowClasses("normal", deadlineRules),
            )}
          >
            <div className="space-y-0.5">
              <span className="font-semibold text-foreground">
                Elena Rostova — Whole-Home Solar & Heat Pump
              </span>
              <p className="text-muted-foreground text-[11px]">Stage: Assessment Booked</p>
            </div>
            <div className="flex items-center gap-2">
              <Badge
                variant="outline"
                className="text-[10px] bg-sky-500/10 text-sky-700 dark:text-sky-300 border-sky-500/20"
              >
                Assessment Booked
              </Badge>
              <span
                className={cn(
                  "inline-flex items-center gap-1 font-medium",
                  getDeadlineTextClasses("normal", deadlineRules),
                )}
              >
                <CheckCircle2 className="h-3.5 w-3.5" /> On Schedule (Due in 6 days)
              </span>
            </div>
          </div>

          {/* Warning row */}
          <div
            className={cn(
              "rounded-lg border p-3 flex flex-wrap items-center justify-between gap-3 text-xs",
              getDeadlineRowClasses("warning", deadlineRules),
            )}
          >
            <div className="space-y-0.5">
              <span className="font-semibold text-foreground">
                Marcus Sterling — Whole Home Energy Retrofit
              </span>
              <p className="text-muted-foreground text-[11px]">Stage: Manual J Calculation</p>
            </div>
            <div className="flex items-center gap-2">
              <Badge
                variant="outline"
                className="text-[10px] bg-indigo-500/10 text-indigo-700 dark:text-indigo-300 border-indigo-500/20"
              >
                Manual J Calculation
              </Badge>
              <span
                className={cn(
                  "inline-flex items-center gap-1 font-semibold",
                  getDeadlineTextClasses("warning", deadlineRules),
                )}
              >
                <Clock className="h-3.5 w-3.5" /> Approaching Due Date (Due in {warningDays} days)
              </span>
            </div>
          </div>

          {/* Overdue row */}
          <div
            className={cn(
              "rounded-lg border p-3 flex flex-wrap items-center justify-between gap-3 text-xs",
              getDeadlineRowClasses("overdue", deadlineRules),
            )}
          >
            <div className="space-y-0.5">
              <span className="font-semibold text-foreground">
                Sarah Jenkins — Weatherization & HVAC
              </span>
              <p className="text-muted-foreground text-[11px]">Stage: Weatherization in Progress</p>
            </div>
            <div className="flex items-center gap-2">
              <Badge
                variant="outline"
                className="text-[10px] bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/20"
              >
                Weatherization in Progress
              </Badge>
              <span
                className={cn(
                  "inline-flex items-center gap-1 font-semibold",
                  getDeadlineTextClasses("overdue", deadlineRules),
                )}
              >
                <AlertTriangle className="h-3.5 w-3.5" /> Overdue by 3 days
              </span>
            </div>
          </div>

          {/* Critical row */}
          <div
            className={cn(
              "rounded-lg border p-3 flex flex-wrap items-center justify-between gap-3 text-xs",
              getDeadlineRowClasses("critical", deadlineRules),
            )}
          >
            <div className="space-y-0.5">
              <span className="font-semibold text-foreground">
                David Miller — Comprehensive Electrification
              </span>
              <p className="text-muted-foreground text-[11px]">
                Stage: Documentation Submitted — HPC
              </p>
            </div>
            <div className="flex items-center gap-2">
              <Badge
                variant="outline"
                className="text-[10px] bg-purple-500/10 text-purple-700 dark:text-purple-300 border-purple-500/20"
              >
                Documentation Submitted — HPC
              </Badge>
              <span
                className={cn(
                  "inline-flex items-center gap-1 font-bold",
                  getDeadlineTextClasses("critical", deadlineRules),
                )}
              >
                <AlertTriangle className="h-3.5 w-3.5" /> Severely Overdue ({severeDays}+ days)
              </span>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Add Custom Status Dialog */}
      <Dialog open={newStatusOpen} onOpenChange={setNewStatusOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Add Custom Lead Status</DialogTitle>
            <DialogDescription>
              Create a custom pipeline status and assign an accessible color theme.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="space-y-1.5">
              <Label htmlFor="new-status-name">Status Display Name</Label>
              <Input
                id="new-status-name"
                placeholder="e.g. Site Survey Completed"
                value={newStatusName}
                onChange={(e) => setNewStatusName(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="new-status-desc">Description</Label>
              <Textarea
                id="new-status-desc"
                placeholder="Criteria or purpose for this status..."
                value={newStatusDesc}
                onChange={(e) => setNewStatusDesc(e.target.value)}
                rows={2}
              />
            </div>
            <div className="space-y-1.5">
              <Label>Badge Color Theme</Label>
              <ColorPresetSelector
                value={newStatusColor}
                onChange={setNewStatusColor}
                className="w-full"
              />
              <div className="pt-2 flex items-center gap-2">
                <span className="text-xs text-muted-foreground">Preview:</span>
                <Badge
                  variant="outline"
                  className={cn(
                    "text-xs font-medium border",
                    getColorPreset(newStatusColor).badgeClass,
                  )}
                >
                  {newStatusName || "Sample Status"}
                </Badge>
              </div>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setNewStatusOpen(false)}>
              Cancel
            </Button>
            <Button onClick={handleAddCustomStatus}>Add Status</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
