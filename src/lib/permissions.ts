export const WORKSPACE_DEVELOPER_ROLE_NAME = "Developer";

export const PERMISSION_MODULES = [
  {
    name: "Organization finances",
    description: "Reserved for Super Admins",
    permissions: [
      {
        key: "finances.view",
        label: "View organization finances",
        description: "Organization totals, wholesale costs, margins and profit",
      },
    ],
  },
  {
    name: "Leads & Pipeline",
    description: "Manage sales opportunities and lead pipeline",
    permissions: [
      { key: "leads.view", label: "View Leads", description: "View leads and pipeline data" },
      { key: "leads.create", label: "Create Leads", description: "Add new leads to the pipeline" },
      {
        key: "leads.edit",
        label: "Edit Leads",
        description: "Update lead status, values, and notes",
      },
      { key: "leads.delete", label: "Delete Leads", description: "Permanently delete leads" },
    ],
  },
  {
    name: "Website Leads Inbox",
    description: "Handle incoming submissions from website forms",
    permissions: [
      {
        key: "inbox.view",
        label: "View Inbox",
        description: "View incoming unqualified website submissions",
      },
      {
        key: "inbox.qualify",
        label: "Qualify & Convert",
        description: "Move website leads to qualified pipeline or archive",
      },
    ],
  },
  {
    name: "Team & Access",
    description: "Manage teammates and invitations",
    permissions: [
      { key: "team.view", label: "View Team", description: "View list of team members" },
      {
        key: "team.invite",
        label: "Invite Members",
        description: "Send invitations to new team members",
      },
      {
        key: "team.manage_roles",
        label: "Manage Roles & Access",
        description: "Assign or change member roles",
      },
    ],
  },
  {
    name: "CRM Settings & Audit",
    description: "Configure system settings, roles, and audit trail",
    permissions: [
      {
        key: "settings.view",
        label: "View Settings",
        description: "Access CRM settings and audit logs",
      },
      {
        key: "settings.manage_roles",
        label: "Manage Roles & Permissions",
        description: "Create and edit custom roles",
      },
      {
        key: "settings.manage_audit",
        label: "Manage Audit Log",
        description: "View sensitive security activity",
      },
    ],
  },
  {
    name: "API Keys",
    description: "Manage integration API keys",
    permissions: [
      {
        key: "api_keys.manage",
        label: "Manage API Keys",
        description: "Create and revoke API keys for websites",
      },
    ],
  },
  {
    name: "Proposals & Pricing Tool",
    description: "Build HVAC quotes, manage equipment catalog, and set margin rates",
    permissions: [
      {
        key: "proposals.view",
        label: "View Proposals",
        description: "View and review generated proposals",
      },
      {
        key: "proposals.create",
        label: "Generate Proposals",
        description: "Create quotes and generate contracts with ZeroGrid Tool",
      },
      {
        key: "proposals.manage_catalog",
        label: "Manage Catalog & Margins",
        description: "Edit wholesale costs, target margins, labor rates and add-ons",
      },
    ],
  },
] as const;

export type PermissionKey =
  | "finances.view"
  | "leads.view"
  | "leads.create"
  | "leads.edit"
  | "leads.delete"
  | "inbox.view"
  | "inbox.qualify"
  | "team.view"
  | "team.invite"
  | "team.manage_roles"
  | "settings.view"
  | "settings.manage_roles"
  | "settings.manage_audit"
  | "api_keys.manage"
  | "proposals.view"
  | "proposals.create"
  | "proposals.manage_catalog";

export const ALL_PERMISSIONS: PermissionKey[] = PERMISSION_MODULES.flatMap((m) =>
  m.permissions.map((p) => p.key as PermissionKey),
);
const ROLE_PERMISSIONS = ALL_PERMISSIONS.filter((p) => p !== "api_keys.manage");
export const ADMIN_PERMISSIONS: PermissionKey[] = ROLE_PERMISSIONS.filter(
  (p) => p !== "finances.view" && p !== "proposals.manage_catalog",
);
export function rolePermissions(role: RoleDefinition): PermissionKey[] {
  if (role.id === "super_admin") return [...ROLE_PERMISSIONS];
  if (role.id === "sales")
    return role.permissions.filter(
      (permission) =>
        !SALES_RESTRICTED_PERMISSIONS.includes(permission) &&
        permission !== "finances.view" &&
        permission !== "proposals.manage_catalog",
    );
  if (role.id === "admin" || role.baseRole === "admin") return [...ADMIN_PERMISSIONS];
  return role.permissions.filter((p) => ADMIN_PERMISSIONS.includes(p));
}

export type RoleDefinition = {
  id: string;
  name: string;
  description: string;
  isSystem: boolean;
  baseRole: "admin" | "sales";
  permissions: PermissionKey[];
  color?: string;
};

const SALES_RESTRICTED_PERMISSIONS: PermissionKey[] = [
  "team.view",
  "team.invite",
  "team.manage_roles",
  "api_keys.manage",
];

export const DEFAULT_ROLES: [RoleDefinition, ...RoleDefinition[]] = [
  {
    id: "admin",
    name: "Admin",
    description:
      "Manage CRM operations and customer pricing. Organization finances, wholesale costs and margins are restricted.",
    isSystem: true,
    baseRole: "admin",
    permissions: [...ADMIN_PERMISSIONS],
    color: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border-emerald-500/30",
  },
  {
    id: "super_admin",
    name: "Super Admin",
    description:
      "Full workspace access, including organization finances, catalog costs and margins.",
    isSystem: true,
    baseRole: "admin",
    permissions: [...ROLE_PERMISSIONS],
    color: "bg-purple-500/15 text-purple-700 border-purple-500/30",
  },
  {
    id: "manager",
    name: "Manager",
    description:
      "Can manage pipeline, leads, team invitations, and generate proposals. Cannot edit system settings or wholesale catalog.",
    isSystem: false,
    baseRole: "sales",
    permissions: [
      "leads.view",
      "leads.create",
      "leads.edit",
      "leads.delete",
      "inbox.view",
      "inbox.qualify",
      "team.view",
      "team.invite",
      "settings.view",
      "proposals.view",
      "proposals.create",
    ],
    color: "bg-blue-500/15 text-blue-700 dark:text-blue-400 border-blue-500/30",
  },
  {
    id: "sales",
    name: "Sales",
    description:
      "Can view and manage pipeline leads, complete tasks, review incoming inbox leads, and view proposals.",
    isSystem: true,
    baseRole: "sales",
    permissions: [
      "leads.view",
      "leads.create",
      "leads.edit",
      "inbox.view",
      "inbox.qualify",
      "proposals.view",
    ],
    color: "bg-amber-500/15 text-amber-700 dark:text-amber-400 border-amber-500/30",
  },
  {
    id: "viewer",
    name: "Viewer",
    description: "Read-only access to view leads, team members, and the dashboard.",
    isSystem: false,
    baseRole: "sales",
    permissions: ["leads.view", "inbox.view", "team.view"],
    color: "bg-slate-500/15 text-slate-700 dark:text-slate-400 border-slate-500/30",
  },
];

export function resolveOrgRoles(customRoles?: RoleDefinition[] | null): RoleDefinition[] {
  if (!customRoles || customRoles.length === 0) {
    return DEFAULT_ROLES;
  }

  const existingIds = new Set(customRoles.map((r) => r.id));
  const merged: RoleDefinition[] = [];

  for (const r of customRoles) {
    if (r.id === "super_admin") {
      merged.push(DEFAULT_ROLES.find((role) => role.id === "super_admin")!);
    } else if (r.id === "admin" || r.baseRole === "admin") {
      // Administrative roles retain operations; financial permissions stay reserved.
      merged.push({ ...r, permissions: rolePermissions(r) });
    } else if (r.id === "sales") {
      const perms = new Set(r.permissions);
      perms.add("proposals.view");
      merged.push({ ...r, permissions: Array.from(perms) });
    } else if (r.id === "manager") {
      const perms = new Set(r.permissions);
      perms.add("proposals.view");
      perms.add("proposals.create");
      merged.push({ ...r, permissions: Array.from(perms) });
    } else {
      merged.push(r);
    }
  }

  for (const def of DEFAULT_ROLES) {
    if (!existingIds.has(def.id)) {
      merged.push(def);
    }
  }

  return merged.map((r) => ({ ...r, permissions: rolePermissions(r) }));
}

export function hasPermission(
  roleDef: RoleDefinition | undefined,
  requiredPermission: PermissionKey,
  userOverride?: boolean,
): boolean {
  if (requiredPermission === "api_keys.manage") return false;
  if (roleDef?.id === "sales" && SALES_RESTRICTED_PERMISSIONS.includes(requiredPermission))
    return false;
  if (requiredPermission === "finances.view" || requiredPermission === "proposals.manage_catalog")
    return roleDef?.id === "super_admin";
  if (userOverride !== undefined) return userOverride;
  if (!roleDef) return false;
  return rolePermissions(roleDef).includes(requiredPermission);
}
