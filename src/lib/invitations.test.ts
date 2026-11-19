import type { SupabaseClient } from "@supabase/supabase-js";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  createOrganizationInvitation,
  getManualInvitation,
  rotateManualInvitation,
  registerManualInvitee,
  acceptManualInvitation,
  listManualInvitations,
  hashInvitationToken,
} from "./invitations.server";
import { DEFAULT_ROLES } from "./permissions";
import { getOrgAccessConfig } from "./roles.server";
import { requireOrgMembership } from "./org.server";

vi.mock("./roles.server", () => ({ getOrgAccessConfig: vi.fn() }));
vi.mock("./org.server", () => ({ requireOrgMembership: vi.fn() }));
const role = DEFAULT_ROLES.find((r) => r.id === "sales")!;
const adminRole = DEFAULT_ROLES.find((r) => r.id === "admin")!;
const token = "a".repeat(64);
const invitation = {
  id: "invitation",
  org_id: "org",
  email: "recipient@example.com",
  full_name: "Recipient",
  role_id: "sales",
  invited_by: "inviter",
  expires_at: "2099-01-01T00:00:00Z",
  created_at: "2026-10-30T00:00:00Z",
};

function fixture() {
  const result = { data: invitation, error: null };
  const query = {
    select: vi.fn(),
    eq: vi.fn(),
    is: vi.fn(),
    gt: vi.fn(),
    update: vi.fn(),
    insert: vi.fn().mockResolvedValue({ error: null }),
    order: vi.fn().mockResolvedValue({ data: [invitation], error: null }),
    maybeSingle: vi.fn().mockResolvedValue(result),
  };
  for (const method of [query.select, query.eq, query.is, query.gt, query.update])
    method.mockReturnValue(query);
  const forbidden = vi.fn(() => {
    throw new Error("Existing auth credentials must not be accessed/changed");
  });
  const createUser = vi.fn().mockResolvedValue({ data: { user: { id: "new-user" } }, error: null });
  const rpc = vi.fn().mockResolvedValue({ data: "org", error: null });
  const client = {
    from: vi.fn().mockReturnValue(query),
    rpc,
    auth: {
      admin: {
        createUser,
        updateUserById: forbidden,
        generateLink: forbidden,
        inviteUserByEmail: forbidden,
      },
      resetPasswordForEmail: forbidden,
    },
  };
  return { admin: client as unknown as SupabaseClient, client, query, createUser, rpc, forbidden };
}
beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("APP_URL", "https://crm.example");
  vi.stubEnv("NODE_ENV", "production");
  vi.mocked(getOrgAccessConfig).mockResolvedValue({
    custom_roles: DEFAULT_ROLES,
    member_roles: {},
  });
  vi.mocked(requireOrgMembership).mockResolvedValue({
    orgId: "org",
    userId: "inviter",
    role: "admin",
    customRoleId: "admin",
    roleDef: adminRole,
    permissions: adminRole.permissions,
  });
});
afterEach(() => vi.unstubAllEnvs());

it("creates manual links without email, Auth users or premature memberships; stores only the hash", async () => {
  const f = fixture();
  const result = await createOrganizationInvitation({
    admin: f.admin,
    orgId: "org",
    role,
    email: " Recipient@Example.com ",
    fullName: "Recipient",
    invitedBy: "inviter",
  });
  const url = new URL(result.inviteLink!);
  const raw = new URLSearchParams(url.hash.slice(1)).get("invite")!;
  expect(url.origin).toBe("https://crm.example");
  expect(url.pathname).toBe("/auth/accept-invite");
  expect(url.search).toBe("");
  expect(raw).toMatch(/^[a-f0-9]{64}$/);
  expect(f.query.insert).toHaveBeenCalledWith(
    expect.objectContaining({
      email: "recipient@example.com",
      token_hash: hashInvitationToken(raw),
      invited_by: "inviter",
      role_id: "sales",
    }),
  );
  expect(JSON.stringify(f.query.insert.mock.calls)).not.toContain(raw);
  expect(f.client.from).toHaveBeenCalledExactlyOnceWith("organization_invitations");
  expect(f.createUser).not.toHaveBeenCalled();
  expect(f.forbidden).not.toHaveBeenCalled();
  expect(result.emailSent).toBe(false);
  expect(result.unavailable).toBe(false);
});

it("reports a missing migration gracefully without falling back to auth links", async () => {
  const f = fixture();
  f.query.insert.mockResolvedValue({ error: { code: "PGRST205" } });
  expect(
    await createOrganizationInvitation({
      admin: f.admin,
      orgId: "org",
      role,
      email: "recipient@example.com",
      fullName: "Recipient",
      invitedBy: "inviter",
    }),
  ).toEqual({
    unavailable: true,
    inviteLink: null,
    expiresAt: null,
    emailSent: false,
    emailMessage: expect.stringContaining("0008_manual_team_invitations.sql"),
  });
  f.query.order.mockResolvedValue({ data: null, error: { code: "42P01" } });
  expect(await listManualInvitations(f.admin, "org")).toEqual({
    invitations: [],
    unavailable: true,
  });
  expect(f.forbidden).not.toHaveBeenCalled();
});

it("rejects invalid, expired, revoked and consumed tokens before account creation", async () => {
  const f = fixture();
  await expect(getManualInvitation(f.admin, "bad-token")).rejects.toThrow();
  expect(f.client.from).not.toHaveBeenCalled();
  f.query.maybeSingle.mockResolvedValue({ data: null, error: null });
  await expect(registerManualInvitee(f.admin, token, "new-password")).rejects.toThrow(/invalid/);
  expect(f.query.eq).toHaveBeenCalledWith("token_hash", hashInvitationToken(token));
  expect(f.query.is).toHaveBeenCalledWith("accepted_at", null);
  expect(f.query.is).toHaveBeenCalledWith("revoked_at", null);
  expect(f.query.gt).toHaveBeenCalledWith("expires_at", expect.any(String));
  expect(f.createUser).not.toHaveBeenCalled();
});

it("rotates links by updating only the scoped, pending record with a new hash", async () => {
  const f = fixture();
  const result = await rotateManualInvitation(f.admin, "org", "invitation", "inviter");
  expect(f.query.eq).toHaveBeenCalledWith("org_id", "org");
  expect(f.query.eq).toHaveBeenCalledWith("id", "invitation");
  const raw = new URLSearchParams(new URL(result.inviteLink!).hash.slice(1)).get("invite")!;
  expect(f.query.update).toHaveBeenCalledWith(
    expect.objectContaining({ token_hash: hashInvitationToken(raw) }),
  );
  expect(f.forbidden).not.toHaveBeenCalled();
});

it("creates only a new account and atomically accepts its scoped invitation", async () => {
  const f = fixture();
  expect(await registerManualInvitee(f.admin, token, "new-password")).toEqual({
    email: invitation.email,
  });
  expect(f.createUser).toHaveBeenCalledWith({
    email: invitation.email,
    password: "new-password",
    email_confirm: true,
    user_metadata: { full_name: "Recipient" },
  });
  expect(f.rpc).toHaveBeenCalledWith("accept_organization_invitation", {
    _token_hash: hashInvitationToken(token),
    _user_id: "new-user",
    _role_id: "sales",
    _base_role: "sales",
  });
  expect(f.forbidden).not.toHaveBeenCalled();
});

it("never overwrites existing account credentials, including a concurrent signup", async () => {
  const f = fixture();
  f.createUser.mockResolvedValue({
    data: { user: null },
    error: { code: "email_exists", message: "already registered" },
  });
  expect(await registerManualInvitee(f.admin, token, "attack-password")).toEqual({
    email: invitation.email,
    outcome: "existing_account",
  });
  expect(f.rpc).not.toHaveBeenCalled();
  expect(f.forbidden).not.toHaveBeenCalled();
});

it("existing users are accepted by authenticated user ID without changing their credentials", async () => {
  const f = fixture();
  expect(await acceptManualInvitation(f.admin, token, "signed-in-user")).toEqual({ orgId: "org" });
  expect(f.rpc).toHaveBeenCalledWith(
    "accept_organization_invitation",
    expect.objectContaining({ _user_id: "signed-in-user" }),
  );
  expect(f.createUser).not.toHaveBeenCalled();
  expect(f.forbidden).not.toHaveBeenCalled();
});

it("propagates atomic acceptance failure rather than granting membership in application code", async () => {
  const f = fixture();
  f.rpc.mockResolvedValue({ data: null, error: { message: "wrong user or replay" } });
  await expect(acceptManualInvitation(f.admin, token, "wrong-user")).rejects.toThrow(
    /Could not accept/,
  );
  expect(f.query.insert).not.toHaveBeenCalled();
});

it("revalidates inviter authority before creating an account", async () => {
  const f = fixture();
  vi.mocked(requireOrgMembership).mockRejectedValue(new Error("No longer authorized"));
  await expect(registerManualInvitee(f.admin, token, "new-password")).rejects.toThrow(/authorized/);
  expect(f.createUser).not.toHaveBeenCalled();
});

it("lets the new account sign in and retry when membership acceptance fails", async () => {
  const f = fixture();
  f.rpc.mockResolvedValue({ data: null, error: { message: "Invitation changed" } });
  expect(await registerManualInvitee(f.admin, token, "new-password")).toEqual({
    email: invitation.email,
    outcome: "acceptance_pending",
  });
  expect(f.createUser).toHaveBeenCalledTimes(1);
  expect(f.forbidden).not.toHaveBeenCalled();
});

it.each([
  [{ code: "weak_password" }, /stronger password/],
  [{ status: 429 }, /Too many attempts/],
])("explains signup failure without modifying an existing account", async (error, message) => {
  const f = fixture();
  f.createUser.mockResolvedValue({ data: { user: null }, error });
  await expect(registerManualInvitee(f.admin, token, "new-password")).rejects.toThrow(message);
  expect(f.rpc).not.toHaveBeenCalled();
  expect(f.forbidden).not.toHaveBeenCalled();
});

it("validates APP_URL before creating a link", async () => {
  const f = fixture();
  vi.stubEnv("APP_URL", "");
  await expect(
    createOrganizationInvitation({
      admin: f.admin,
      orgId: "org",
      role,
      email: "recipient@example.com",
      fullName: "Recipient",
      invitedBy: "inviter",
    }),
  ).rejects.toThrow(/APP_URL/);
  expect(f.client.from).not.toHaveBeenCalled();
});

it("does not return a replacement link when the pending record was already consumed/revoked", async () => {
  const f = fixture();
  f.query.maybeSingle.mockResolvedValue({ data: null, error: null });
  await expect(rotateManualInvitation(f.admin, "org", "invitation", "inviter")).rejects.toThrow(
    /no longer pending/,
  );
});

it("never exposes token hashes through the pending invitation list", async () => {
  const f = fixture();
  expect((await listManualInvitations(f.admin, "org")).invitations).toEqual([invitation]);
  const columns = f.query.select.mock.calls[0]?.[0] as string;
  expect(columns).not.toContain("token_hash");
  expect(columns).not.toContain("*");
});
