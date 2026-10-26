import type { SupabaseClient } from "@supabase/supabase-js";
import type { OrgRole } from "./schemas";
import {
  hasPermission,
  type PermissionKey,
  type RoleDefinition,
} from "./permissions";
import {
  getUserRoleAndPermissions,
  saveOrgAccessConfig,
} from "./roles.server";

export type OrgContext = {
  orgId: string;
  role: OrgRole;
  customRoleId: string;
  roleDef: RoleDefinition;
  permissions: PermissionKey[];
  userId: string;
};

const RANK: Record<OrgRole, number> = { sales: 1, admin: 2 };

/**
 * Single place where org scoping and authorization are resolved server-side.
 * Supports legacy minRole ("admin" | "sales") as well as granular PermissionKeys.
 */
export async function requireOrgMembership(
  supabase: SupabaseClient,
  userId: string,
  orgId: string,
  requiredAuth?: OrgRole | PermissionKey,
): Promise<OrgContext> {
  if (!orgId) throw new Error("No organization selected");

  const { roleId, roleDef, permissions, baseRole } = await getUserRoleAndPermissions(
    supabase,
    orgId,
    userId,
  );

  if (requiredAuth) {
    if (requiredAuth === "admin") {
      if (baseRole !== "admin" && roleId !== "admin") {
        throw new Error("Administrator access required");
      }
    } else if (requiredAuth === "sales") {
      if (RANK[baseRole] < RANK["sales"]) {
        throw new Error("You do not have permission to do this");
      }
    } else {
      // It's a granular PermissionKey
      const allowed = permissions.includes(requiredAuth as PermissionKey);
      if (!allowed) {
        throw new Error(`Missing required permission: ${requiredAuth}`);
      }
    }
  }

  return {
    orgId,
    role: baseRole,
    customRoleId: roleId,
    roleDef,
    permissions,
    userId,
  };
}

export async function requirePlatformAdmin(
  supabase: SupabaseClient,
  userId: string,
): Promise<void> {
  const { data, error } = await supabase
    .from("platform_admins")
    .select("id")
    .eq("user_id", userId)
    .maybeSingle();
  if (error || !data) throw new Error("Platform admin access required");
}

export async function ensureUserInOrg(params: {
  admin: SupabaseClient;
  email: string;
  fullName: string;
  orgId: string;
  roleId: string;
  redirectTo: string;
}): Promise<{
  userId: string;
  invited: boolean;
  inviteLink?: string;
  emailSent: boolean;
  emailMessage?: string;
}> {
  const { admin, email, fullName, orgId, roleId, redirectTo } = params;
  const normalized = email.trim().toLowerCase();

  const { data: existing } = await admin
    .from("profiles")
    .select("id")
    .eq("email", normalized)
    .maybeSingle();

  let userId = (existing?.["id"] as string | undefined) ?? undefined;
  let invited = false;
  let inviteLink: string | undefined = undefined;
  let emailSent = false;
  let emailMessage: string | undefined = undefined;

  // Derive DB base role ('admin' or 'sales')
  const baseRole: OrgRole = roleId === "admin" ? "admin" : "sales";

  if (!userId) {
    // 1. Attempt sending official invitation email via inviteUserByEmail
    const { data: inviteData, error: inviteErr } = await admin.auth.admin.inviteUserByEmail(
      normalized,
      {
        data: { full_name: fullName },
        redirectTo,
      },
    );

    if (inviteData?.user) {
      userId = inviteData.user.id;
      invited = true;
      emailSent = true;
      emailMessage = "Invitation email sent successfully.";
    } else {
      emailMessage = inviteErr?.message;
    }

    // 2. Generate direct invite link (guarantees link generation regardless of email delivery)
    const { data: linkData } = await admin.auth.admin.generateLink({
      type: "invite",
      email: normalized,
      options: {
        data: { full_name: fullName },
        redirectTo,
      },
    });

    if (linkData?.user) {
      if (!userId) userId = linkData.user.id;
      inviteLink = linkData.properties?.action_link;
      invited = true;
    }

    // 3. If inviteUserByEmail failed with rate limit, attempt password setup trigger
    if (!emailSent && userId) {
      const { error: resetErr } = await admin.auth.resetPasswordForEmail(normalized, {
        redirectTo,
      });
      if (!resetErr) {
        emailSent = true;
        emailMessage = "Invitation email dispatched via password setup notification.";
      }
    }
  } else {
    // User already exists in auth. Check if already a member
    const { data: existingMember } = await admin
      .from("organization_members")
      .select("id, joined_at")
      .eq("org_id", orgId)
      .eq("user_id", userId)
      .maybeSingle();

    if (existingMember && existingMember.joined_at) {
      throw new Error("This user is already an active member of this organization.");
    }

    // Generate link for existing user to join this organization
    const { data: linkData } = await admin.auth.admin.generateLink({
      type: "recovery",
      email: normalized,
      options: { redirectTo },
    });

    inviteLink = linkData?.properties?.action_link;

    // Attempt to notify user via email
    const { error: resetErr } = await admin.auth.resetPasswordForEmail(normalized, {
      redirectTo,
    });
    if (!resetErr) {
      emailSent = true;
      emailMessage = "Invitation email dispatched.";
    } else {
      emailMessage = resetErr.message;
    }
  }

  // Upsert membership record
  const { error: memberError } = await admin.from("organization_members").upsert(
    {
      org_id: orgId,
      user_id: userId,
      role: baseRole,
      invited_email: normalized,
      joined_at: null, // Always pending until they accept or confirm!
    },
    { onConflict: "org_id,user_id" },
  );

  if (memberError) {
    throw new Error(`Could not add user to the organization: ${memberError.message}`);
  }

  // Update profile full_name if available
  if (fullName && userId) {
    await admin.from("profiles").update({ full_name: fullName }).eq("id", userId);
  }

  // Persist custom role mapping
  if (userId) {
    await saveOrgAccessConfig(admin, orgId, {
      member_roles: { [userId]: roleId },
    });
  }

  return { userId: userId!, invited, inviteLink };
}
