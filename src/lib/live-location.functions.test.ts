import { beforeEach, expect, it, vi } from "vitest";
import {
  listTrackedSalesHomes,
  shareSalesLocation,
  listSalesLocations,
} from "./live-location.functions";

const { rpc, membership } = vi.hoisted(() => ({
  rpc: vi.fn(),
  membership: vi.fn(),
}));
vi.mock("@tanstack/react-start", () => ({
  createServerFn: () => ({
    middleware() {
      return this;
    },
    validator(parse: (data: unknown) => unknown) {
      return {
        handler:
          (run: (args: unknown) => unknown) => async (args: { data: unknown; context: unknown }) =>
            run({ ...args, data: parse(args.data) }),
      };
    },
  }),
}));
vi.mock("@/integrations/supabase/auth-middleware", () => ({ requireSupabaseAuth: {} }));
vi.mock("@/integrations/supabase/client.server", () => ({ getSupabaseAdmin: () => ({ rpc }) }));
vi.mock("./org.server", () => ({ requireOrgMembership: membership }));
vi.mock("./activity-actors.server", () => ({
  loadActivityProfiles: async () => new Map(),
  activityActorProfile: () => ({ name: "Test rep" }),
}));
const orgId = crypto.randomUUID(),
  userId = crypto.randomUUID(),
  sessionId = crypto.randomUUID();
const context = { supabase: {}, userId };
const invoke = (fn: unknown, data: unknown) =>
  (fn as (args: unknown) => Promise<unknown>)({ data, context });
beforeEach(() => {
  vi.resetAllMocks();
  membership.mockResolvedValue({
    role: "sales",
    permissions: ["inbox.view", "leads.create", "leads.edit"],
  });
  rpc.mockResolvedValue({ data: [], error: null });
});

const fix = { orgId, sessionId, position: [-71.3162, 42.6334], simulated: true };
it("publishes simulated steps as the authenticated rep only", async () => {
  await invoke(shareSalesLocation, { ...fix, userId: crypto.randomUUID() });
  expect(rpc).toHaveBeenCalledWith("crm_live_locations", {
    p_actor: userId,
    p_org: orgId,
    p_session: sessionId,
    p_point: fix.position,
    p_simulated: true,
  });
  await invoke(shareSalesLocation, { ...fix, position: null });
  expect(rpc.mock.calls[1]?.[1].p_point).toBeNull();
});
it.each(["admin", "super_admin"])(
  "allows verified %s to see test markers",
  async (customRoleId) => {
    membership.mockResolvedValue({ role: "admin", customRoleId });
    const row = {
      userId,
      point: fix.position,
      simulated: true,
      updatedAt: new Date().toISOString(),
    };
    rpc.mockResolvedValue({ data: [row], error: null });
    expect(await invoke(listSalesLocations, { orgId })).toEqual({
      unavailable: false,
      locations: [{ ...row, name: "Test rep" }],
    });
    expect(membership).toHaveBeenCalledWith(context.supabase, userId, orgId, "admin");
    await expect(invoke(shareSalesLocation, fix)).rejects.toThrow("Sales access");
  },
);
it("rejects Sales reads and out-of-area writes", async () => {
  await expect(invoke(listSalesLocations, { orgId })).rejects.toThrow();
  await expect(invoke(shareSalesLocation, { ...fix, position: [77, 28] })).rejects.toThrow();
  expect(rpc).not.toHaveBeenCalled();
});
it("shares the destination label and route geometry and falls back to GPS on older databases", async () => {
  const route = {
    mode: "directions",
    coordinates: [fix.position, [-71.32, 42.63]],
    stops: [{ point: fix.position, followupDue: false, label: "Private home" }],
  };
  rpc.mockResolvedValueOnce({ error: { code: "PGRST202" } });
  expect(await invoke(shareSalesLocation, { ...fix, route })).toMatchObject({
    routeUnavailable: true,
  });
  expect(rpc.mock.calls[0]?.[0]).toBe("crm_live_routes");
  expect(rpc.mock.calls[0]?.[1].p_route.stops[0]).toEqual({
    point: fix.position,
    followupDue: false,
    label: "Private home",
  });
  expect(rpc.mock.calls[1]?.[0]).toBe("crm_live_locations");
  await expect(
    invoke(shareSalesLocation, {
      ...fix,
      route: { ...route, coordinates: [[77, 28], fix.position] },
    }),
  ).rejects.toThrow();
});
it("reports missing database support", async () => {
  rpc.mockResolvedValue({ error: { code: "PGRST202" } });
  expect(await invoke(shareSalesLocation, fix)).toEqual({ unavailable: true });
});

it("blocks Sales from reading another salesperson's homes", async () => {
  await expect(invoke(listTrackedSalesHomes, { orgId, owner: userId })).rejects.toThrow(
    "Administrator",
  );
});
it.each(["admin", "super_admin"])(
  "scopes %s tracking homes to the workspace and salesperson",
  async (customRoleId) => {
    membership.mockResolvedValue({ role: "admin", customRoleId });
    const query = {
      select: vi.fn(),
      eq: vi.fn(),
      is: vi.fn(),
      neq: vi.fn(),
      order: vi.fn(),
      range: vi.fn().mockResolvedValue({ data: [], count: 0, error: null }),
    };
    for (const method of ["select", "eq", "is", "neq", "order"] as const)
      query[method].mockReturnValue(query);
    const supabase = { from: vi.fn().mockReturnValue(query) };
    const result = await (listTrackedSalesHomes as unknown as (args: unknown) => Promise<unknown>)({
      data: { orgId, owner: userId, page: 2 },
      context: { ...context, supabase },
    });
    expect(query.eq).toHaveBeenCalledWith("org_id", orgId);
    expect(query.eq).toHaveBeenCalledWith("assigned_to", userId);
    expect(query.eq).toHaveBeenCalledWith("is_prelead", true);
    expect(query.range).toHaveBeenCalledWith(25, 49);
    expect(result).toEqual({ homes: [], total: 0 });
  },
);
