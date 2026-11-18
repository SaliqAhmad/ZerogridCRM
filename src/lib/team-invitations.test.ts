import { beforeEach, expect, it, vi } from "vitest";
import { inviteMember, resendInvite, removeMember, revokeInvite } from "./team.functions";
import { removeOrganizationMember, revokeOrganizationInvitation } from "./team-removal.server";
import { requireOrgMembership } from "./org.server";
import { getOrgAccessConfig, getUserRoleAndPermissions } from "./roles.server";
import { createOrganizationInvitation, rotateManualInvitation } from "./invitations.server";
import { getSupabaseAdmin } from "@/integrations/supabase/client.server";
import { DEFAULT_ROLES } from "./permissions";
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
vi.mock("@/integrations/supabase/client.server", () => ({ getSupabaseAdmin: vi.fn() }));
vi.mock("./org.server", () => ({ requireOrgMembership: vi.fn() }));
vi.mock("./roles.server", () => ({
  getOrgAccessConfig: vi.fn(),
  getUserRoleAndPermissions: vi.fn(),
  saveOrgAccessConfig: vi.fn(),
}));
vi.mock("./team-removal.server", () => ({
  removeOrganizationMember: vi.fn(),
  revokeOrganizationInvitation: vi.fn(),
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
const manager = DEFAULT_ROLES.find((role) => role.id === "manager")!;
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

beforeEach(() => {
  vi.clearAllMocks();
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
    await remove({ data: { orgId, memberUserId }, context: { supabase: {}, userId: "caller" } }),
  ).toEqual({ ok: true });
  expect(requireOrgMembership).toHaveBeenCalledWith({}, "caller", orgId, "team.manage_roles");
  expect(removeOrganizationMember).toHaveBeenCalledWith(adminClient, orgId, memberUserId);
});

it("does not obtain a privileged client or mutate anything when member-removal permission is denied", async () => {
  vi.mocked(requireOrgMembership).mockRejectedValue(new Error("Missing permission"));
  const remove = removeMember as unknown as TestHandler;
  await expect(
    remove({ data: { orgId, memberUserId }, context: { supabase: {}, userId: "caller" } }),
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
  await expect(remove({ data: { orgId, memberUserId }, context })).rejects.toThrow(
    "Only a Super Admin",
  );
  await expect(remove({ data: { orgId, memberUserId: actorId }, context })).rejects.toThrow(
    "remove yourself",
  );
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
