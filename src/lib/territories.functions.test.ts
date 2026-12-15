import { beforeEach, expect, it, vi } from "vitest";
import { listTerritories, manageTerritory } from "./territories.functions";

const { rpc, membership, resolve } = vi.hoisted(() => ({
  rpc: vi.fn(),
  membership: vi.fn(),
  resolve: vi.fn(),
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
vi.mock("./parcels.server", () => ({
  requireParcelAccess: vi.fn(),
  resolveHouseholdAssignmentParcels: resolve,
}));
const { overview, access } = vi.hoisted(() => ({ overview: vi.fn(), access: vi.fn() }));
vi.mock("./parcel-town-snapshot.server", () => ({ readTownMapOverview: overview }));
vi.mock("./roles.server", () => ({ getActiveMembersAccess: access }));
const orgId = crypto.randomUUID(),
  userId = crypto.randomUUID(),
  owner = crypto.randomUUID();
const scope = { orgId, townId: 1 };
const boundary = [
  [-71.5, 42],
  [-71.2, 42],
  [-71.2, 42.3],
  [-71.5, 42.3],
];
const context = { supabase: {}, userId };
const invoke = (fn: unknown, data: unknown) =>
  (fn as (args: unknown) => Promise<unknown>)({ data, context });
beforeEach(() => {
  vi.resetAllMocks();
  membership.mockResolvedValue({ role: "admin" });
  const points = ["single", "multi"].map((key) => ({
    category: "residential",
    location: [-71.3, 42.1],
    key,
  }));
  overview.mockResolvedValue({ points, complete: true });
  resolve.mockResolvedValue(
    new Map(
      points.map((p) => [
        p.key,
        {
          properties: {
            ...p,
            townId: 1,
            address: p.key,
            units: p.key === "multi" ? 3 : 1,
            useDescription: "Home",
          },
        },
      ]),
    ),
  );
});
it("fails closed on incomplete catalogs and checks administrator access before assessment resolution", async () => {
  overview.mockResolvedValueOnce({ points: [], complete: false });
  await expect(invoke(manageTerritory, { ...scope, boundary, action: "preview" })).rejects.toThrow(
    "complete",
  );
  expect(membership).toHaveBeenCalledWith(context.supabase, userId, orgId, "admin");
  expect(resolve).not.toHaveBeenCalled();
  expect(rpc).not.toHaveBeenCalled();
});
it("uses verified single households and leaves apartment selection for manual review", async () => {
  rpc.mockResolvedValue({ data: { id: null, keys: ["single"], blocked: 0, existing: 0 } });
  const review = await invoke(manageTerritory, {
    ...scope,
    action: "preview",
    boundary,
    properties: [{ key: "spoof" }],
  });
  expect(review).toMatchObject({ manual: 1, addresses: ["single"] });
  expect(rpc).toHaveBeenCalledWith(
    "crm_create_territory",
    expect.objectContaining({
      p_actor: userId,
      p_expected: null,
      p_properties: [expect.objectContaining({ key: "single", unit: "single" })],
    }),
  );
});
it("rejects handoff to a member who cannot edit households", async () => {
  access.mockResolvedValue([{ baseRole: "sales", permissions: ["inbox.view"] }]);
  await expect(
    invoke(manageTerritory, {
      ...scope,
      action: "handoff",
      revision: 1,
      id: crypto.randomUUID(),
      expected: [crypto.randomUUID()],
      owner,
    }),
  ).rejects.toThrow("active salesperson");
  expect(rpc).not.toHaveBeenCalled();
});
it("does not fetch a catalog before migration and reports unmapped doors separately", async () => {
  rpc
    .mockResolvedValueOnce({ error: { code: "PGRST202" } })
    .mockResolvedValueOnce({ data: [] })
    .mockResolvedValueOnce({
      data: [
        { key: "single", visited: true, available: false },
        { key: "unknown", visited: false, available: true },
      ],
    });
  expect(await invoke(listTerritories, scope)).toBeNull();
  expect(overview).not.toHaveBeenCalled();
  expect(await invoke(listTerritories, scope)).toMatchObject({
    doors: [{ point: [-71.3, 42.1], visited: true }],
    missing: 1,
  });
});
