import { beforeEach, expect, it, vi } from "vitest";
import { getSupabaseAdmin } from "@/integrations/supabase/client.server";
import { requireOrgMembership } from "./org.server";
import { workspaceCoowners } from "./coownership.server";
import {
  getOwnershipRequests,
  requestOwnershipStepdown,
  respondOwnershipStepdown,
} from "./coownership.functions";

vi.mock("@tanstack/react-start", () => ({
  createServerFn: () => {
    let validate = (value: unknown) => value;
    const chain = {
      middleware: () => chain,
      validator: (fn: typeof validate) => {
        validate = fn;
        return chain;
      },
      handler: (fn: (input: unknown) => unknown) => (args: { data: unknown; context: unknown }) =>
        fn({ ...args, data: validate(args.data) }),
    };
    return chain;
  },
}));
vi.mock("@/integrations/supabase/auth-middleware", () => ({ requireSupabaseAuth: {} }));
vi.mock("@/integrations/supabase/client.server", () => ({ getSupabaseAdmin: vi.fn() }));
vi.mock("./org.server", () => ({ requireOrgMembership: vi.fn() }));
vi.mock("./coownership.server", () => ({ workspaceCoowners: vi.fn() }));
const orgId = "11111111-1111-4111-8111-111111111111";
const actor = "22222222-2222-4222-8222-222222222222";
const target = "33333333-3333-4333-8333-333333333333";
const requestId = "44444444-4444-4444-8444-444444444444";
type Handler = (args: { data: unknown; context: unknown }) => Promise<unknown>;
const rpc = vi.fn();
const context = { userId: actor, supabase: {} };
beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(requireOrgMembership).mockResolvedValue(
    {} as Awaited<ReturnType<typeof requireOrgMembership>>,
  );
  vi.mocked(workspaceCoowners).mockResolvedValue({ available: true, userIds: [actor, target] });
  rpc.mockResolvedValue({ data: null, error: null });
  vi.mocked(getSupabaseAdmin).mockReturnValue({ rpc } as unknown as ReturnType<
    typeof getSupabaseAdmin
  >);
});
it("uses the signed-in requester identity when creating an ownership request", async () => {
  await (requestOwnershipStepdown as unknown as Handler)({
    data: { orgId, targetUserId: target, userId: target },
    context,
  });
  expect(rpc).toHaveBeenCalledExactlyOnceWith("request_coowner_stepdown", {
    p_org: orgId,
    p_actor: actor,
    p_target: target,
  });
});
it("uses the signed-in approver identity and leaves consent checks to the atomic routine", async () => {
  await (respondOwnershipStepdown as unknown as Handler)({
    data: { orgId, requestId, decision: "approve", userId: target },
    context,
  });
  expect(rpc).toHaveBeenCalledExactlyOnceWith("respond_coowner_stepdown", {
    p_org: orgId,
    p_actor: actor,
    p_request: requestId,
    p_decision: "approve",
  });
});
it("rejects an administrator who is not a co-owner before invoking privileged mutations", async () => {
  vi.mocked(workspaceCoowners).mockResolvedValue({ available: true, userIds: [target] });
  await expect(
    (requestOwnershipStepdown as unknown as Handler)({
      data: { orgId, targetUserId: target },
      context,
    }),
  ).rejects.toThrow("Co-owner access required");
  expect(rpc).not.toHaveBeenCalled();
});
it("degrades gracefully when the ownership migration is absent", async () => {
  vi.mocked(workspaceCoowners).mockResolvedValue({ available: false, userIds: [] });
  expect(await (getOwnershipRequests as unknown as Handler)({ data: { orgId }, context })).toEqual({
    unavailable: true,
    requests: [],
  });
  await expect(
    (respondOwnershipStepdown as unknown as Handler)({
      data: { orgId, requestId, decision: "approve" },
      context,
    }),
  ).rejects.toThrow("migration 0045");
  expect(rpc).not.toHaveBeenCalled();
});
it("does not report success for a refused consent decision", async () => {
  rpc.mockResolvedValue({
    data: null,
    error: { code: "42501", message: "Only the affected co-owner can approve." },
  });
  await expect(
    (respondOwnershipStepdown as unknown as Handler)({
      data: { orgId, requestId, decision: "approve" },
      context,
    }),
  ).rejects.toThrow("affected co-owner");
});
