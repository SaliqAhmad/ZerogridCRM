import { beforeEach, expect, it, vi } from "vitest";
import { createClient } from "@supabase/supabase-js";
import { createPortalAccount } from "./portal-accounts.functions";
import {
  inviteMember,
  resendInvite,
  removeMember,
  revokeInvite,
  listMembers,
  listAssignableMembers,
  updateMemberRole,
} from "./team.functions";
import { workspaceCoowners } from "./coownership.server";
import {
  removeOrganizationMember,
  revokeOrganizationInvitation,
  transferAndRemoveMember,
} from "./team-removal.server";
import { requireOrgMembership } from "./org.server";
import { getOrgAccessConfig, getUserRoleAndPermissions } from "./roles.server";
import { createOrganizationInvitation, rotateManualInvitation } from "./invitations.server";
import { getSupabaseAdmin } from "@/integrations/supabase/client.server";
import { DEFAULT_ROLES } from "./permissions";
import { createRole, updateRole } from "./roles.functions";
import {
  inspectManualInvitation,
  registerFromInvitation,
  acceptSignedInInvitation,
} from "./manual-invitations.functions";
import {
  getManualInvitation,
  registerManualInvitee,
  acceptManualInvitation,
} from "./invitations.server";

// Exercise the real validators and handlers with transport/auth dependencies
// replaced. No test can send mail or access a Supabase project.
vi.mock("@tanstack/react-start", () => ({
  createServerFn: () => {
    let validate = (input: unknown): unknown => input;
    const chain = {
      middleware: () => chain,
      validator: (validator: typeof validate) => {
        validate = validator;
        return chain;
      },
      handler:
        (handler: (args: { data: unknown; context: unknown }) => unknown) =>
        (args: { data: unknown; context: unknown }) =>
          handler({ ...args, data: validate(args.data) }),
    };
    return chain;
  },
}));
vi.mock("@/integrations/supabase/auth-middleware", () => ({ requireSupabaseAuth: {} }));
vi.mock("@tanstack/react-start/server", () => ({ setResponseHeader: vi.fn() }));
vi.mock("@/integrations/supabase/client.server", () => ({ getSupabaseAdmin: vi.fn() }));
vi.mock("./org.server", () => ({ requireOrgMembership: vi.fn() }));
vi.mock("./coownership.server", () => ({ workspaceCoowners: vi.fn() }));
vi.mock("./roles.server", () => ({
  getOrgAccessConfig: vi.fn(),
  getUserRoleAndPermissions: vi.fn(),
  saveOrgAccessConfig: vi.fn(),
  memberPermissions: (_config: unknown, role: { permissions: string[] }) => role.permissions,
}));
vi.mock("./team-removal.server", () => ({
  removeOrganizationMember: vi.fn(),
  revokeOrganizationInvitation: vi.fn(),
  previewMemberRemoval: vi.fn(),
  transferAndRemoveMember: vi.fn(),
}));
vi.mock("./invitations.server", () => ({
  createOrganizationInvitation: vi.fn(),
  rotateManualInvitation: vi.fn(),
  listManualInvitations: vi.fn(),
  getManualInvitation: vi.fn(),
  registerManualInvitee: vi.fn(),
  acceptManualInvitation: vi.fn(),
}));

const orgId = "12345678-1234-4234-8234-123456789abc";
const memberUserId = "22345678-1234-4234-8234-123456789abc";
const manager = {
  id: "team_lead",
  name: "Team Lead",
  description: "Custom team lead role for invitation tests",
  isSystem: false,
  baseRole: "sales" as const,
  permissions: [
    "leads.view" as const,
    "leads.create" as const,
    "leads.edit" as const,
    "inbox.view" as const,
    "inbox.qualify" as const,
    "team.view" as const,
    "team.invite" as const,
    "proposals.view" as const,
  ],
};
const safeDelivery = {
  unavailable: false,
  emailSent: false as const,
  emailMessage: "Share manually",
  inviteLink: "https://crm.example/auth/accept-invite#invite=example",
  expiresAt: "2099-01-01T00:00:00Z",
};
type TestHandler = (args: { data: unknown; context: unknown }) => Promise<unknown>;
const invite = inviteMember as unknown as TestHandler;
const resend = resendInvite as unknown as TestHandler;
const adminClient = { marker: "server-only-client" };

it("reports duplicate installer emails through the account API without updating existing accounts", async () => {
  const fetch = vi
    .fn<typeof globalThis.fetch>()
    .mockResolvedValueOnce(Response.json([{ id: memberUserId }], { status: 201 }))
    .mockResolvedValueOnce(Response.json([], { status: 201 }));
  vi.mocked(getSupabaseAdmin).mockReturnValue(
    createClient("https://portal.example", "test-key", {
      auth: { persistSession: false },
      global: { fetch },
    }),
  );
  const handler = createPortalAccount as unknown as TestHandler;
  const args = {
    data: { orgId, kind: "installer", name: " Alex Morgan ", email: " Alex@Example.test " },
    context: { supabase: {}, userId: "caller" },
  };
  await expect(handler(args)).resolves.toEqual({ saved: true });
  await expect(handler(args)).resolves.toEqual({ saved: false, reason: "duplicate_email" });
  expect(requireOrgMembership).toHaveBeenCalledWith(
    args.context.supabase,
    "caller",
    orgId,
    "admin",
  );
  const [url, init] = fetch.mock.calls[0]!;
  expect(new URL(String(url)).pathname).toBe("/rest/v1/portal_accounts");
  expect(new Headers(init?.headers).get("prefer")).toContain("resolution=ignore-duplicates");
  expect(JSON.parse(String(init?.body))).toEqual({
    org_id: orgId,
    kind: "installer",
    email: "alex@example.test",
    full_name: "Alex Morgan",
  });
});

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(workspaceCoowners).mockResolvedValue({ available: false, userIds: [] });
  vi.mocked(requireOrgMembership).mockResolvedValue({
    orgId,
    role: "sales",
    customRoleId: manager.id,
    roleDef: manager,
    permissions: manager.permissions,
    userId: "caller",
  });
  vi.mocked(getOrgAccessConfig).mockResolvedValue({
    custom_roles: DEFAULT_ROLES,
    member_roles: {},
  });
  vi.mocked(getUserRoleAndPermissions).mockResolvedValue({
    roleId: "sales",
    roleDef: DEFAULT_ROLES.find((role) => role.id === "sales")!,
    baseRole: "sales",
    permissions: [],
  });
  vi.mocked(getSupabaseAdmin).mockReturnValue(
    adminClient as unknown as ReturnType<typeof getSupabaseAdmin>,
  );
  vi.mocked(createOrganizationInvitation).mockResolvedValue(safeDelivery);
  vi.mocked(rotateManualInvitation).mockResolvedValue(safeDelivery);
});

it("protects a Super Admin from another Super Admin changing their role", async () => {
  const roleDef = DEFAULT_ROLES.find((role) => role.id === "super_admin")!;
  vi.mocked(requireOrgMembership).mockResolvedValue({
    orgId,
    role: "admin",
    customRoleId: "super_admin",
    roleDef,
    permissions: roleDef.permissions,
    userId: "caller",
  });
  vi.mocked(getUserRoleAndPermissions).mockResolvedValue({
    roleId: "super_admin",
    baseRole: "admin",
    roleDef,
    permissions: roleDef.permissions,
  });
  vi.mocked(workspaceCoowners).mockResolvedValue({ available: true, userIds: [memberUserId] });
  await expect(
    (updateMemberRole as unknown as TestHandler)({
      data: { orgId, memberUserId, role: "admin" },
      context: { supabase: {}, userId: "caller" },
    }),
  ).rejects.toThrow("This Super Admin’s role is protected.");
});

it("protects Developer grants and reserves the Developer role name", async () => {
  const devOrgId = "33fd5846-363f-4c53-8eb5-dd492c732aaf";
  const devUserId = "ae9f1ffe-19bf-447d-a0a9-e8e98adb279e";
  const roleDef = DEFAULT_ROLES.find((role) => role.id === "super_admin")!;
  vi.mocked(requireOrgMembership).mockResolvedValue({
    orgId: devOrgId,
    role: "admin",
    customRoleId: "super_admin",
    roleDef,
    permissions: roleDef.permissions,
    userId: "caller",
  });
  vi.mocked(getUserRoleAndPermissions).mockResolvedValue({
    roleId: "super_admin",
    baseRole: "admin",
    roleDef,
    permissions: roleDef.permissions,
  });
  const context = { supabase: {}, userId: "caller" };
  await expect(
    (updateMemberRole as unknown as TestHandler)({
      data: { orgId: devOrgId, memberUserId: devUserId, role: "admin" },
      context,
    }),
  ).rejects.toThrow("This Developer role is protected.");
  expect(() =>
    (createRole as unknown as TestHandler)({
      data: { orgId: devOrgId, role: { name: " DeV ", permissions: ["team.view"] } },
      context,
    }),
  ).toThrow("Developer is a reserved role name");
  expect(() =>
    (updateRole as unknown as TestHandler)({
      data: { orgId: devOrgId, roleId: "custom_role", updates: { name: "Developer" } },
      context,
    }),
  ).toThrow("Developer is a reserved role name");
});

it("requires Team visibility before reading management details", async () => {
  vi.mocked(requireOrgMembership).mockRejectedValue(
    new Error("Missing required permission: team.view"),
  );
  const list = listMembers as unknown as TestHandler;
  await expect(
    list({ data: { orgId }, context: { supabase: {}, userId: "sales" } }),
  ).rejects.toThrow("team.view");
  expect(requireOrgMembership).toHaveBeenCalledWith({}, "sales", orgId, "team.view");
  expect(getSupabaseAdmin).not.toHaveBeenCalled();
});

it("keeps active assignee lookup available without Team management access", async () => {
  const query = {
    select: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    not: vi.fn().mockResolvedValue({
      data: [{ user_id: memberUserId, role: "sales", joined_at: "2026-11-01" }],
      error: null,
    }),
    in: vi.fn().mockResolvedValue({
      data: [
        {
          id: memberUserId,
          full_name: "Salesperson",
          email: "sales@example.com",
          avatar_url: null,
        },
      ],
      error: null,
    }),
  };
  const supabase = { from: vi.fn().mockReturnValue(query) };
  const list = listAssignableMembers as unknown as TestHandler;
  const result = await list({ data: { orgId }, context: { supabase, userId: "sales" } });
  expect(requireOrgMembership).toHaveBeenCalledWith(supabase, "sales", orgId);
  expect(query.not).toHaveBeenCalledWith("joined_at", "is", null);
  expect(result).toEqual([
    expect.objectContaining({ user_id: memberUserId, full_name: "Salesperson", status: "active" }),
  ]);
  expect(result).toEqual([expect.not.objectContaining({ is_owner: expect.anything() })]);
});

it("public inspection reveals only recipient details and no authorization/credential data", async () => {
  vi.mocked(getManualInvitation).mockResolvedValue({
    id: "private-id",
    org_id: orgId,
    email: "recipient@example.com",
    full_name: "Recipient",
    role_id: "sales",
    invited_by: "private-inviter",
    created_at: "2026-10-30",
    expires_at: "2099-01-01",
  });
  const inspect = inspectManualInvitation as unknown as TestHandler;
  expect(await inspect({ data: { token: "a".repeat(64) }, context: {} })).toEqual({
    email: "recipient@example.com",
    fullName: "Recipient",
    expiresAt: "2099-01-01",
  });
});

it("registration rejects malformed tokens and weak passwords before calling Auth", () => {
  const register = registerFromInvitation as unknown as TestHandler;
  expect(() =>
    register({ data: { token: "not-valid", password: "valid-password" }, context: {} }),
  ).toThrow();
  expect(() =>
    register({ data: { token: "a".repeat(64), password: "short" }, context: {} }),
  ).toThrow();
  expect(registerManualInvitee).not.toHaveBeenCalled();
});

it("signed-in acceptance uses the authenticated context, never a supplied target user", async () => {
  vi.mocked(acceptManualInvitation).mockResolvedValue({ orgId });
  const accept = acceptSignedInInvitation as unknown as TestHandler;
  await accept({
    data: { token: "a".repeat(64), userId: "victim" },
    context: { userId: "authenticated-user" },
  });
  expect(acceptManualInvitation).toHaveBeenCalledWith(
    adminClient,
    "a".repeat(64),
    "authenticated-user",
  );
});

it.each(["admin", "unknown-role"])(
  "rejects a crafted invitation for %s before privileged side effects",
  async (role) => {
    await expect(
      invite({
        data: { orgId, member: { email: "recipient@example.com", full_name: "Recipient", role } },
        context: { supabase: {}, userId: "caller" },
      }),
    ).rejects.toThrow();
    expect(requireOrgMembership).toHaveBeenCalledWith({}, "caller", orgId, "team.invite");
    expect(getSupabaseAdmin).not.toHaveBeenCalled();
    expect(createOrganizationInvitation).not.toHaveBeenCalled();
  },
);

it("ignores a forged origin and passes only the resolved role to the invitation service", async () => {
  const result = await invite({
    data: {
      orgId,
      origin: "https://attacker.example",
      member: {
        email: "recipient@example.com",
        full_name: "Recipient",
        role: "sales",
      },
    },
    context: { supabase: {}, userId: "caller" },
  });
  expect(createOrganizationInvitation).toHaveBeenCalledWith({
    admin: adminClient,
    orgId,
    email: "recipient@example.com",
    fullName: "Recipient",
    invitedBy: "caller",
    role: DEFAULT_ROLES.find((role) => role.id === "sales"),
  });
  expect(result).toEqual(safeDelivery);
});

it("legacy pending invitations produce a manual link after checking membership scope", async () => {
  const query = {
    select: vi.fn(),
    eq: vi.fn(),
    maybeSingle: vi.fn().mockResolvedValue({
      data: { joined_at: null, invited_email: "recipient@example.com", role: "sales" },
      error: null,
    }),
  };
  query.select.mockReturnValue(query);
  query.eq.mockReturnValue(query);
  const supabase = { from: vi.fn().mockReturnValue(query) };
  expect(
    await resend({
      data: { orgId, memberUserId, origin: "https://attacker.example" },
      context: { supabase, userId: "caller" },
    }),
  ).toEqual(safeDelivery);
  expect(query.eq).toHaveBeenCalledWith("org_id", orgId);
  expect(query.eq).toHaveBeenCalledWith("user_id", memberUserId);
  expect(createOrganizationInvitation).toHaveBeenCalledWith(
    expect.objectContaining({
      admin: adminClient,
      email: "recipient@example.com",
      orgId,
    }),
  );
});

it("checks role-management permission before performing service-role member removal", async () => {
  const remove = removeMember as unknown as TestHandler;
  expect(
    await remove({
      data: { orgId, memberUserId, revision: "a".repeat(32) },
      context: { supabase: {}, userId: "caller" },
    }),
  ).toEqual({ ok: true });
  expect(requireOrgMembership).toHaveBeenCalledWith({}, "caller", orgId, "team.manage_roles");
  expect(transferAndRemoveMember).toHaveBeenCalledWith(
    adminClient,
    orgId,
    "caller",
    memberUserId,
    "a".repeat(32),
    undefined,
  );
});

it("does not obtain a privileged client or mutate anything when member-removal permission is denied", async () => {
  vi.mocked(requireOrgMembership).mockRejectedValue(new Error("Missing permission"));
  const remove = removeMember as unknown as TestHandler;
  await expect(
    remove({
      data: { orgId, memberUserId, revision: "a".repeat(32) },
      context: { supabase: {}, userId: "caller" },
    }),
  ).rejects.toThrow(/permission/);
  expect(getSupabaseAdmin).not.toHaveBeenCalled();
  expect(removeOrganizationMember).not.toHaveBeenCalled();
});

it("protects an Admin and the signed-in member from removal by a regular Admin", async () => {
  const roleDef = DEFAULT_ROLES[0];
  const actorId = "32345678-1234-4234-8234-123456789abc";
  vi.mocked(requireOrgMembership).mockResolvedValue({
    orgId,
    role: "admin",
    customRoleId: "admin",
    roleDef,
    permissions: roleDef.permissions,
    userId: actorId,
  });
  vi.mocked(getUserRoleAndPermissions).mockResolvedValue({
    roleId: "admin",
    baseRole: "admin",
    roleDef,
    permissions: roleDef.permissions,
  });
  const remove = removeMember as unknown as TestHandler;
  const context = { supabase: {}, userId: actorId };
  await expect(
    remove({ data: { orgId, memberUserId, revision: "a".repeat(32) }, context }),
  ).rejects.toThrow("Only a Super Admin");
  await expect(
    remove({ data: { orgId, memberUserId: actorId, revision: "a".repeat(32) }, context }),
  ).rejects.toThrow("remove yourself");
  expect(removeOrganizationMember).not.toHaveBeenCalled();
});

it("routes manual and legacy pending revocations through their correct scoped cleanup paths", async () => {
  const revoke = revokeInvite as unknown as TestHandler;
  const context = { supabase: {}, userId: "caller" };
  await revoke({ data: { orgId, invitationId: memberUserId }, context });
  expect(revokeOrganizationInvitation).toHaveBeenCalledWith(adminClient, orgId, memberUserId);
  expect(removeOrganizationMember).not.toHaveBeenCalled();
  await revoke({ data: { orgId, memberUserId }, context });
  expect(removeOrganizationMember).toHaveBeenCalledWith(adminClient, orgId, memberUserId, true);
  expect(requireOrgMembership).toHaveBeenCalledWith({}, "caller", orgId, "team.invite");
});
