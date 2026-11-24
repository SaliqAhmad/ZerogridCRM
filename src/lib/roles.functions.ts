import { crmUuid } from "@/lib/validation";
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { requireOrgMembership } from "@/lib/org.server";
import {
  ALL_PERMISSIONS,
  DEFAULT_ROLES,
  WORKSPACE_DEVELOPER_ROLE_NAME,
  type PermissionKey,
  type RoleDefinition,
} from "@/lib/permissions";
import { getOrgAccessConfig, saveOrgAccessConfig } from "@/lib/roles.server";

export type RoleWithCount = RoleDefinition & {
  memberCount: number;
};

const permissionSchema = z
  .enum(ALL_PERMISSIONS as [PermissionKey, ...PermissionKey[]])
  .refine(
    (key) => key !== "api_keys.manage",
    `API key management requires a protected ${WORKSPACE_DEVELOPER_ROLE_NAME} grant.`,
  );
const roleNameSchema = z
  .string()
  .trim()
  .min(2, "Name must be at least 2 characters")
  .max(50)
  .refine(
    (name) => !["dev", WORKSPACE_DEVELOPER_ROLE_NAME.toLowerCase()].includes(name.toLowerCase()),
    `${WORKSPACE_DEVELOPER_ROLE_NAME} is a reserved role name`,
  );

export const listRoles = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => z.object({ orgId: crmUuid() }).parse(input))
  .handler(async ({ data, context }): Promise<RoleWithCount[]> => {
    const { supabase, userId } = context;
    const access = await requireOrgMembership(supabase, userId, data.orgId);
    if (
      !access.permissions.includes("team.view") &&
      !access.permissions.includes("settings.manage_roles")
    )
      throw new Error("Permission to view team roles is required.");

    const [config, { data: members }] = await Promise.all([
      getOrgAccessConfig(supabase, data.orgId),
      supabase.from("organization_members").select("user_id, role").eq("org_id", data.orgId),
    ]);

    // Count how many members are assigned to each role
    const counts: Record<string, number> = {};
    for (const m of members ?? []) {
      const assigned = config.member_roles[m.user_id] || (m.role as string);
      counts[assigned] = (counts[assigned] ?? 0) + 1;
    }

    return config.custom_roles.map((r) => ({
      ...r,
      memberCount: counts[r.id] ?? 0,
    }));
  });

export const createRole = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z
      .object({
        orgId: crmUuid(),
        role: z.object({
          name: roleNameSchema,
          description: z.string().trim().max(250).default(""),
          baseRole: z.enum(["admin", "sales"]).default("sales"),
          permissions: z.array(permissionSchema).min(1, "Select at least one permission"),
        }),
      })
      .parse(input),
  )
  .handler(async ({ data, context }): Promise<{ ok: boolean; roleId: string }> => {
    const { supabase, userId } = context;
    const actor = await requireOrgMembership(supabase, userId, data.orgId, "settings.manage_roles");

    if (data.role.baseRole === "admin" && actor.role !== "admin")
      throw new Error("Only admins can create administrator roles.");
    if (
      actor.customRoleId !== "super_admin" &&
      data.role.permissions.some((p) => !actor.permissions.includes(p))
    )
      throw new Error("You cannot grant permissions you do not have.");
    const config = await getOrgAccessConfig(supabase, data.orgId);

    // Generate unique slug id
    const slug = data.role.name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "_")
      .replace(/^_+|_+$/g, "");

    const roleId = `custom_${slug}_${Math.random().toString(36).slice(2, 6)}`;

    const newRole: RoleDefinition = {
      id: roleId,
      name: data.role.name,
      description: data.role.description,
      isSystem: false,
      baseRole: data.role.baseRole,
      permissions: data.role.permissions,
      color: "bg-purple-500/15 text-purple-700 dark:text-purple-400 border-purple-500/30",
    };

    const nextRoles = [...config.custom_roles, newRole];

    const { getSupabaseAdmin } = await import("@/integrations/supabase/client.server");
    const admin = getSupabaseAdmin();
    await saveOrgAccessConfig(admin, data.orgId, { custom_roles: nextRoles });

    return { ok: true, roleId };
  });

export const updateRole = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z
      .object({
        orgId: crmUuid(),
        roleId: z.string(),
        updates: z.object({
          name: roleNameSchema.optional(),
          description: z.string().trim().max(250).optional(),
          permissions: z.array(permissionSchema).min(1).optional(),
        }),
      })
      .parse(input),
  )
  .handler(async ({ data, context }): Promise<{ ok: boolean }> => {
    const { supabase, userId } = context;
    const actor = await requireOrgMembership(supabase, userId, data.orgId, "settings.manage_roles");

    const config = await getOrgAccessConfig(supabase, data.orgId);
    const roleIndex = config.custom_roles.findIndex((r) => r.id === data.roleId);

    if (roleIndex === -1) throw new Error("Role not found");
    if (data.roleId === "super_admin" && actor.customRoleId !== "super_admin")
      throw new Error("Only a Super Admin can manage this role.");
    if (
      actor.customRoleId !== "super_admin" &&
      data.updates.permissions?.some((p) => !actor.permissions.includes(p))
    )
      throw new Error("You cannot grant permissions you do not have.");

    const existingRole = config.custom_roles[roleIndex];
    if (!existingRole) throw new Error("Role not found");

    // Admin role must maintain core admin and role permissions to prevent lock-out
    const nextPermissions = data.updates.permissions ?? existingRole.permissions;
    if (existingRole.id === "admin") {
      const requiredAdmin: PermissionKey[] = [
        "settings.view",
        "settings.manage_roles",
        "team.manage_roles",
      ];
      for (const req of requiredAdmin) {
        if (!nextPermissions.includes(req)) {
          nextPermissions.push(req);
        }
      }
    }

    const updatedRole: RoleDefinition = {
      ...existingRole,
      name: existingRole.isSystem ? existingRole.name : (data.updates.name ?? existingRole.name),
      description: data.updates.description ?? existingRole.description,
      permissions: nextPermissions,
    };

    const nextRoles = [...config.custom_roles];
    nextRoles[roleIndex] = updatedRole;

    const { getSupabaseAdmin } = await import("@/integrations/supabase/client.server");
    const admin = getSupabaseAdmin();
    await saveOrgAccessConfig(admin, data.orgId, { custom_roles: nextRoles });

    return { ok: true };
  });

export const deleteRole = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z
      .object({
        orgId: crmUuid(),
        roleId: z.string(),
      })
      .parse(input),
  )
  .handler(async ({ data, context }): Promise<{ ok: boolean }> => {
    const { supabase, userId } = context;
    await requireOrgMembership(supabase, userId, data.orgId, "settings.manage_roles");

    const config = await getOrgAccessConfig(supabase, data.orgId);
    const target = config.custom_roles.find((r) => r.id === data.roleId);

    if (!target) throw new Error("Role not found");
    if (target.isSystem || DEFAULT_ROLES.some((d) => d.id === target.id)) {
      throw new Error("System default roles cannot be deleted");
    }

    // Check if any member currently has this role
    const assignedUserIds = Object.entries(config.member_roles)
      .filter(([_, rId]) => rId === data.roleId)
      .map(([uId]) => uId);

    if (assignedUserIds.length > 0) {
      throw new Error(
        `Cannot delete role "${target.name}" because it is currently assigned to ${assignedUserIds.length} member(s). Reassign them first.`,
      );
    }

    const nextRoles = config.custom_roles.filter((r) => r.id !== data.roleId);

    const { getSupabaseAdmin } = await import("@/integrations/supabase/client.server");
    const admin = getSupabaseAdmin();
    await saveOrgAccessConfig(admin, data.orgId, { custom_roles: nextRoles });

    return { ok: true };
  });
