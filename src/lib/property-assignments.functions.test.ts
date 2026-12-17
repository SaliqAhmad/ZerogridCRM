import { expect, it, vi } from "vitest";
import { getSupabaseAdmin } from "@/integrations/supabase/client.server";
import {
  filterMapPropertyAssignments,
  getHouseholdPropertyDetails,
  getAssignmentGeometry,
  getPropertyAssignments,
  getSalesPerformance,
  getTownHouseholdStatuses,
  getStatewideOverview,
  listAssignedMapProperties,
  listAssignmentNavigation,
} from "./household-sales.functions";
import { fetchParcelsByKeys, savedAssignmentParcels } from "./parcels.server";
import { readStatewideOverview, readTownMapOverview } from "./parcel-town-snapshot.server";
import { mapFilterBatches, matchesParcelCrmFilter } from "./parcel-crm-filter";
import { prioritizeDueFollowups } from "./assignment-navigation";
import { requireOrgMembership } from "./org.server";
import { loadOrgTrainingSummaries } from "./training-summary.server";

vi.mock("@tanstack/react-start", () => ({
  createServerFn: () => {
    let validate = (value: unknown) => value;
    const chain = {
      middleware: () => chain,
      validator: (fn: typeof validate) => {
        validate = fn;
        return chain;
      },
      handler:
        (fn: (args: { data: unknown; context: unknown }) => unknown) =>
        (args: { data: unknown; context: unknown }) =>
          fn({ ...args, data: validate(args.data) }),
    };
    return chain;
  },
}));
vi.mock("@/integrations/supabase/auth-middleware", () => ({ requireSupabaseAuth: {} }));
vi.mock("@/integrations/supabase/client.server", () => ({ getSupabaseAdmin: vi.fn(() => ({})) }));
vi.mock("./org.server", () => ({
  requireOrgMembership: vi.fn(),
  requireOrgMembershipWithTheme: async (...args: Parameters<typeof requireOrgMembership>) => ({
    access: await requireOrgMembership(...args),
    theme: {},
  }),
}));
vi.mock("./parcels.server", () => ({
  fetchParcels: vi.fn(),
  fetchParcelsByKeys: vi.fn(),
  savedAssignmentParcels: vi.fn(async () => new Map()),
  requireParcelAccess: vi.fn(async (...args: Parameters<typeof requireOrgMembership>) => ({
    access: await requireOrgMembership(...args),
    theme: {},
  })),
}));
vi.mock("./parcel-town-snapshot.server", () => ({
  readTownMapOverview: vi.fn(),
  readStatewideOverview: vi.fn(),
}));
vi.mock("./training-summary.server", () => ({
  loadOrgTrainingSummaries: vi.fn(async () => ({ unavailable: true })),
}));
vi.mock("./activity-actors.server", () => ({
  loadActivityProfiles: async () => new Map([["sales", { name: "Riley", avatarPath: null }]]),
  activityActorProfile: (profiles: Map<string, { name: string }>, id: string) => profiles.get(id),
}));

it.each(["sales-assigned", "sales-unassigned", "admin"] as const)(
  "reads household details with one scoped lookup for %s",
  async (scenario) => {
    const orgId = "11111111-1111-4111-8111-111111111111";
    const leadId = "22222222-2222-4222-8222-222222222222";
    const userId = "current-user";
    const role = scenario === "admin" ? "admin" : "sales";
    const membership = vi.mocked(requireOrgMembership);
    membership.mockClear().mockResolvedValue({
      role,
      customRoleId: role,
    } as Awaited<ReturnType<typeof requireOrgMembership>>);
    const lead = {
      id: leadId,
      assigned_to: scenario === "sales-assigned" ? userId : "other-user",
      property_key: null,
    };
    const query = {
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      is: vi.fn().mockReturnThis(),
      maybeSingle: vi.fn(async () => ({
        data: query.eq.mock.calls.some(
          ([column, value]) => column === "assigned_to" && value !== lead.assigned_to,
        )
          ? null
          : lead,
        error: null,
      })),
    };
    const from = vi.fn(() => query);
    const rpc = vi.fn(async () => ({ data: true, error: null }));
    const run = getHouseholdPropertyDetails as unknown as (
      args: unknown,
    ) => ReturnType<typeof getHouseholdPropertyDetails>;

    const result = run({ data: { orgId, leadId }, context: { supabase: { from, rpc }, userId } });
    if (scenario === "sales-unassigned") await expect(result).rejects.toThrow("not assigned");
    else await expect(result).resolves.toMatchObject({ lead });
    expect(membership).toHaveBeenCalledTimes(1);
    expect(from).toHaveBeenCalledExactlyOnceWith("leads");
    expect(query.eq).toHaveBeenCalledWith("org_id", orgId);
    expect(query.eq).toHaveBeenCalledWith("id", leadId);
    expect(query.is).toHaveBeenCalledExactlyOnceWith("deleted_at", null);
    if (role === "sales") {
      expect(rpc).toHaveBeenCalledExactlyOnceWith("crm_access_ready");
      expect(query.eq).toHaveBeenCalledWith("assigned_to", userId);
    } else {
      expect(rpc).not.toHaveBeenCalled();
      expect(query.eq).not.toHaveBeenCalledWith("assigned_to", expect.anything());
    }
  },
);

it.each(["sales", "admin", "super_admin"] as const)(
  "scopes the performance report and training lookup for %s",
  async (roleId) => {
    const orgId = "11111111-1111-4111-8111-111111111111";
    const canViewTeam = roleId !== "sales";
    const rows = [
      { user_id: "sales", assigned: 1 },
      { user_id: "other", assigned: 2 },
    ];
    const eq = vi.fn().mockResolvedValue({ data: rows, error: null });
    const rpc = vi.fn((name: string) => {
      if (name === "crm_sales_performance") return { eq };
      if (name === "crm_sales_performance_page") return { data: { rows, total: 3 }, error: null };
      return { data: true, error: null };
    });
    vi.mocked(requireOrgMembership).mockResolvedValueOnce({
      role: canViewTeam ? "admin" : "sales",
      customRoleId: roleId,
    } as Awaited<ReturnType<typeof requireOrgMembership>>);
    const timing = vi
      .fn()
      .mockResolvedValue({ data: { sales: { conversion: 3600 } }, error: null });
    vi.mocked(getSupabaseAdmin).mockReturnValueOnce({ rpc: timing } as unknown as ReturnType<
      typeof getSupabaseAdmin
    >);
    const run = getSalesPerformance as unknown as (
      args: unknown,
    ) => ReturnType<typeof getSalesPerformance>;
    const result = await run({
      data: { orgId, page: 2, search: "other" },
      context: { supabase: { rpc }, userId: "sales" },
    });
    const visibleIds = canViewTeam ? ["sales", "other"] : ["sales"];
    if (canViewTeam) {
      expect(timing).toHaveBeenCalledWith("crm_sales_timing", {
        p_org: orgId,
        p_users: visibleIds,
      });
      expect(result.rows[0]?.timing?.["conversion"]).toBe(3600);
    } else {
      expect(timing).not.toHaveBeenCalled();
      expect(result.rows[0]?.timing).toBeNull();
    }
    expect(result.canViewTeam).toBe(canViewTeam);
    expect(result.total).toBe(canViewTeam ? 3 : 1);
    expect(result.rows.map((row) => row.user_id)).toEqual(visibleIds);
    expect(loadOrgTrainingSummaries).toHaveBeenLastCalledWith(orgId, visibleIds);
    if (canViewTeam)
      expect(rpc).toHaveBeenCalledWith("crm_sales_performance_page", {
        p_org: orgId,
        p_page: 2,
        p_size: 5,
        p_search: "other",
      });
    else {
      expect(rpc).not.toHaveBeenCalledWith("crm_sales_performance_page", expect.anything());
      expect(eq).toHaveBeenCalledExactlyOnceWith("user_id", "sales");
    }
  },
);

it("combines direct assignments and estimate/prospect links without returning unassigned Sales records", async () => {
  const orgId = "11111111-1111-4111-8111-111111111111";
  vi.mocked(requireOrgMembership).mockResolvedValue({
    role: "sales",
    customRoleId: "sales",
  } as Awaited<ReturnType<typeof requireOrgMembership>>);
  const direct = { id: "direct", property_unit: "unit:A", assigned_to: "sales", is_prelead: true };
  const converted = {
    id: "converted",
    property_unit: null,
    assigned_to: "sales",
    is_prelead: false,
  };
  const read = (data: unknown) => ({
    select: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    is: vi.fn().mockReturnThis(),
    in: vi.fn().mockReturnThis(),
    filter: vi.fn().mockReturnThis(),
    not: vi.fn().mockReturnThis(),
    then: (resolve: (result: unknown) => void) => resolve({ data, error: null }),
  });
  const directRead = read([direct]);
  const linkedRead = read([converted]);
  const estimates = read([{ evaluation_lead_id: "converted", unit_key: "unit:B" }]);
  const prospects = read([{ lead_id: "direct" }, { lead_id: "outside-sales-scope" }]);
  const from = vi
    .fn()
    .mockReturnValueOnce(directRead)
    .mockReturnValueOnce(estimates)
    .mockReturnValueOnce(prospects)
    .mockReturnValueOnce(linkedRead);
  const run = getPropertyAssignments as unknown as (args: unknown) => Promise<unknown>;
  const result = await run({
    data: {
      orgId,
      key: '[56,"F_1","parcel-a"]',
      map: { footprint: "footprint", relatedKeys: ['[56,"F_1","parcel-b"]'] },
    },
    context: { supabase: { from }, userId: "sales" },
  });
  const exactKeys = String.raw`("[56,\"F_1\",\"parcel-a\"]","[56,\"F_1\",\"parcel-b\"]")`;
  expect(directRead.filter).toHaveBeenCalledWith("property_key", "in", exactKeys);
  expect(prospects.filter).toHaveBeenCalledWith("parcel_key", "in", exactKeys);
  expect(estimates.eq).toHaveBeenCalledWith("footprint", "footprint");
  expect(linkedRead.in).toHaveBeenCalledWith("id", ["converted", "outside-sales-scope"]);
  for (const leadQuery of [directRead, linkedRead]) {
    expect(leadQuery.eq).toHaveBeenCalledWith("org_id", orgId);
    expect(leadQuery.eq).toHaveBeenCalledWith("assigned_to", "sales");
    expect(leadQuery.is).toHaveBeenCalledWith("deleted_at", null);
  }
  expect(result).toEqual([
    { ...direct, owner: { name: "Riley", avatarPath: null } },
    { ...converted, property_unit: "unit:B", owner: { name: "Riley", avatarPath: null } },
  ]);
});

it("rejects other owners and unassigned searches for a Sales session before querying records", async () => {
  vi.mocked(requireOrgMembership).mockResolvedValue({
    role: "sales",
    customRoleId: "sales",
    permissions: ["inbox.view", "leads.view"],
  } as Awaited<ReturnType<typeof requireOrgMembership>>);
  const from = vi.fn();
  const run = filterMapPropertyAssignments as unknown as (args: unknown) => Promise<unknown>;
  for (const owner of ["all", "unassigned", "22222222-2222-4222-8222-222222222222"]) {
    await expect(
      run({
        data: {
          orgId: "11111111-1111-4111-8111-111111111111",
          keys: ["parcel"],
          owner,
          stage: "all",
        },
        context: { supabase: { from }, userId: "sales" },
      }),
    ).rejects.toThrow("Sales can only filter their own assignments");
  }
  expect(from).not.toHaveBeenCalled();
});

it("requires stage and owner to match the same underlying household", () => {
  const records = [
    { assigned_to: "sales", is_prelead: true },
    { assigned_to: null, is_prelead: false },
  ];
  expect(matchesParcelCrmFilter(records, "sales", "lead")).toBe(false);
  expect(matchesParcelCrmFilter(records, "sales", "prelead")).toBe(true);
  expect(matchesParcelCrmFilter(records, "unassigned", "lead")).toBe(true);
  expect(matchesParcelCrmFilter([], "unassigned", "all")).toBe(true);
  expect(matchesParcelCrmFilter([], "unassigned", "prelead")).toBe(false);
});

it("combines unit outcomes and keeps town markers scoped to the salesperson", async () => {
  const orgId = "11111111-1111-4111-8111-111111111111";
  const userId = "sales";
  const key = '[347,"MULTI"]';
  const other = '[347,"CONVERTED"]';
  vi.mocked(requireOrgMembership).mockResolvedValue({
    role: "sales",
    customRoleId: "sales",
    permissions: ["inbox.view"],
  } as Awaited<ReturnType<typeof requireOrgMembership>>);
  const leads = {
    select: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    is: vi.fn().mockReturnThis(),
    like: vi.fn().mockReturnThis(),
    order: vi.fn().mockReturnThis(),
    range: vi.fn().mockResolvedValue({
      data: [
        {
          id: "a",
          assigned_to: userId,
          property_key: key,
          is_prelead: true,
          outreach_status: "interested",
        },
        {
          id: "b",
          assigned_to: userId,
          property_key: key,
          is_prelead: true,
          outreach_status: "visited",
        },
        { id: "c", assigned_to: userId, property_key: other, is_prelead: false },
      ],
      error: null,
    }),
  };
  const links = {
    select: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    not: vi.fn().mockReturnThis(),
    like: vi.fn().mockReturnThis(),
    order: vi.fn().mockReturnThis(),
    range: vi.fn().mockResolvedValue({ data: [], error: null }),
  };
  const from = vi.fn((table: string) => (table === "leads" ? leads : links));
  const run = getTownHouseholdStatuses as unknown as (args: unknown) => Promise<unknown>;
  const data = { orgId, townId: 347, owner: "mine", stage: "all", category: "all" };
  const context = { supabase: { from }, userId };
  await expect(run({ data: { ...data, owner: "all" }, context })).rejects.toThrow(
    "only filter their own assignments",
  );
  expect(from).not.toHaveBeenCalled();
  const result = await run({ data, context });
  expect(leads.eq).toHaveBeenCalledWith("assigned_to", userId);
  expect(result).toEqual({ statuses: { [key]: "mixed" }, points: [] });
  const point = {
    key,
    footprint: "building",
    location: [-71.15, 42.48] as [number, number],
    category: "residential" as const,
  };
  vi.mocked(readTownMapOverview).mockResolvedValueOnce({
    points: [point, { ...point, key: "unassigned", footprint: "next door" }],
    complete: true,
  });
  leads.range.mockClear();
  await expect(run({ data: { ...data, includeMatches: true }, context })).resolves.toMatchObject({
    statuses: { [key]: "mixed" },
    points: [point],
    matches: { count: 1, complete: true, points: [{ footprint: "building" }] },
  });
  expect(leads.range).toHaveBeenCalledTimes(1);
  vi.mocked(readTownMapOverview).mockResolvedValueOnce({ points: [point], complete: true });
  await expect(
    run({
      data: { ...data, includeMatches: true, compactOnly: true, bounds: [-71.1, 42.3, -71, 42.4] },
      context,
    }),
  ).resolves.toMatchObject({
    matches: { count: 0, points: [] },
    statuses: { [key]: "mixed" },
  });
  expect(readTownMapOverview).toHaveBeenLastCalledWith(347, true);
  const otherAssignments = {
    select: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    neq: vi.fn().mockReturnThis(),
    is: vi.fn().mockReturnThis(),
    like: vi.fn().mockReturnThis(),
    order: vi.fn().mockReturnThis(),
    range: vi.fn().mockResolvedValue({
      data: [
        { property_key: '[347,"lot","private-unit"]', name: "Private name" },
        { property_key: '[347,"lot","other-unit"]' },
        { property_key: '[160,"wrong-town","unit"]' },
        { property_key: "invalid" },
      ],
    }),
  };
  vi.mocked(getSupabaseAdmin).mockReturnValueOnce({ from: () => otherAssignments } as never);
  vi.mocked(readTownMapOverview).mockResolvedValueOnce({
    points: [{ ...point, key: '[347,"lot","private-unit"]', footprint: '[347,"lot"]' }],
    complete: true,
  });
  const limited = await run({ data: { ...data, showRestricted: true }, context });
  expect(limited).toEqual({
    statuses: { [key]: "mixed" },
    points: [],
    restricted: [{ footprint: '[347,"lot"]', location: point.location }],
  });
  expect(otherAssignments.select).toHaveBeenCalledExactlyOnceWith("property_key");
  expect(otherAssignments.eq).toHaveBeenCalledWith("org_id", orgId);
  expect(otherAssignments.neq).toHaveBeenCalledWith("assigned_to", userId);
  expect(otherAssignments.neq).toHaveBeenCalledWith("status", "lost");
  expect(otherAssignments.is).toHaveBeenCalledWith("deleted_at", null);
});

it("promotes due follow-ups while preserving the list order within both groups", () => {
  const records = ["d", "c", "b", "a"].map((id) => ({ id }));
  expect(prioritizeDueFollowups(records, new Set(["a", "c"]))).toEqual([
    { id: "c", followupDue: true },
    { id: "a", followupDue: true },
    { id: "d", followupDue: false },
    { id: "b", followupDue: false },
  ]);
});

it("keeps the owner and outreach filters across pages and promotes a due household from a later page", async () => {
  const orgId = "11111111-1111-4111-8111-111111111111";
  const owner = "22222222-2222-4222-8222-222222222222";
  vi.mocked(requireOrgMembership).mockResolvedValue({
    role: "admin",
    customRoleId: "admin",
  } as Awaited<ReturnType<typeof requireOrgMembership>>);
  const leads = {
    select: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    is: vi.fn().mockReturnThis(),
    or: vi.fn().mockReturnThis(),
    order: vi.fn().mockReturnThis(),
    range: vi
      .fn()
      .mockResolvedValueOnce({
        data: Array.from({ length: 250 }, (_, index) => ({ id: `row-${index}` })),
        error: null,
      })
      .mockResolvedValueOnce({ data: [{ id: "later-due" }], error: null }),
  };
  const tasks = {
    select: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    lte: vi.fn().mockReturnThis(),
    order: vi.fn().mockReturnThis(),
    range: vi.fn().mockResolvedValue({ data: [{ lead_id: "later-due" }], error: null }),
  };
  const from = vi.fn((table: string) => (table === "leads" ? leads : tasks));
  const run = listAssignmentNavigation as unknown as (
    args: unknown,
  ) => Promise<{ id: string; followupDue: boolean }[]>;
  const queue = await run({
    data: { orgId, navigation: { owner, search: "Main", status: "follow_up" } },
    context: { supabase: { from }, userId: "manager" },
  });
  expect(leads.eq).toHaveBeenCalledWith("assigned_to", owner);
  expect(leads.eq).toHaveBeenCalledWith("outreach_status", "follow_up");
  expect(leads.or).toHaveBeenCalledWith(
    'name.ilike."%Main%",address.ilike."%Main%",email.ilike."%Main%",phone.ilike."%Main%"',
  );
  expect(leads.range).toHaveBeenNthCalledWith(2, 250, 499);
  expect(queue).toHaveLength(251);
  expect(queue.slice(0, 2)).toEqual([
    { id: "later-due", followupDue: true },
    { id: "row-0", followupDue: false },
  ]);
});

it("loads workspace assignments by owner and stage, resolving exact parcels while keeping unmapped records", async () => {
  const orgId = "11111111-1111-4111-8111-111111111111";
  const userId = "22222222-2222-4222-8222-222222222222";
  vi.mocked(requireOrgMembership).mockResolvedValue({
    role: "sales",
    customRoleId: "sales",
    permissions: ["inbox.view", "leads.view"],
  } as Awaited<ReturnType<typeof requireOrgMembership>>);
  const exact = '[56,"F_1","parcel-a"]';
  const remote = {
    type: "Feature",
    properties: { key: exact },
    geometry: {
      type: "Polygon",
      coordinates: [
        [
          [-73, 42],
          [-73, 43],
          [-72, 42],
          [-73, 42],
        ],
      ],
    },
  } as unknown as Awaited<ReturnType<typeof fetchParcelsByKeys>>[number];
  vi.mocked(fetchParcelsByKeys).mockResolvedValueOnce([remote]);
  const leads = {
    select: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    is: vi.fn().mockReturnThis(),
    neq: vi.fn().mockReturnThis(),
    order: vi.fn().mockReturnThis(),
    range: vi.fn().mockResolvedValue({
      data: [
        {
          id: "mapped",
          name: "Remote",
          address: "Remote address",
          is_prelead: false,
          property_key: exact,
        },
        { id: "unmapped", name: "Unmapped", address: null, is_prelead: false, property_key: null },
      ],
      error: null,
    }),
  };
  const links = {
    select: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    not: vi.fn().mockReturnThis(),
    or: vi.fn().mockResolvedValue({ data: [], error: null }),
    in: vi.fn().mockResolvedValue({ data: [], error: null }),
  };
  const tasks = {
    select: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    lte: vi.fn().mockReturnThis(),
    order: vi.fn().mockReturnThis(),
    range: vi.fn().mockResolvedValue({ data: [{ lead_id: "unmapped" }], error: null }),
  };
  const from = vi.fn((table: string) =>
    table === "leads" ? leads : table === "lead_tasks" ? tasks : links,
  );
  const run = listAssignedMapProperties as unknown as (args: unknown) => Promise<unknown>;
  const context = { supabase: { from }, userId };
  await expect(
    run({ data: { orgId, owner: "33333333-3333-4333-8333-333333333333", stage: "lead" }, context }),
  ).rejects.toThrow("only view their own assignments");
  expect(from).not.toHaveBeenCalled();
  const result = await run({ data: { orgId, owner: "mine", stage: "lead" }, context });
  expect(leads.eq).toHaveBeenCalledWith("assigned_to", userId);
  expect(leads.eq).toHaveBeenCalledWith("is_prelead", false);
  expect(fetchParcelsByKeys).toHaveBeenCalledWith([exact]);
  expect(tasks.eq).toHaveBeenCalledWith("status", "open");
  expect(tasks.lte).toHaveBeenCalledWith("due_date", expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/));
  expect(result).toMatchObject({
    parcels: [remote],
    records: [
      { id: "unmapped", parcelKeys: [], followupDue: true },
      { id: "mapped", parcelKeys: [exact], followupDue: false },
    ],
    geometryUnavailable: false,
  });
  leads.range.mockResolvedValueOnce({
    data: [
      {
        id: "unmapped",
        name: "Unmapped",
        address: null,
        is_prelead: true,
        property_key: null,
        property_unit: "unit:2",
        updated_at: "2026-12-17T09:52:40.511488+00:00",
        outreach_status: "interested",
      },
    ],
    error: null,
  });
  const queue = await run({
    data: { orgId, owner: "mine", stage: "prelead", queue: true },
    context,
  });
  expect(leads.neq).toHaveBeenCalledWith("status", "lost");
  expect(leads.eq).toHaveBeenCalledWith("is_prelead", true);
  vi.mocked(fetchParcelsByKeys).mockClear();
  const deferred = await run({
    data: {
      orgId,
      owner: "mine",
      stage: "prelead",
      queue: true,
      residentialOnly: true,
      deferGeometry: true,
    },
    context,
  });
  expect(deferred).toMatchObject({
    missingKeys: [exact],
    parcels: [],
    records: [{ id: "mapped", parcelKeys: [exact] }],
  });
  expect(fetchParcelsByKeys).not.toHaveBeenCalled();
  expect(queue).toMatchObject({
    parcels: [],
    records: [
      {
        id: "unmapped",
        parcelKeys: [],
        unit: "unit:2",
        outcome: "interested",
        followupDue: true,
        observedUpdate: "2026-12-17T09:52:40.511488+00:00",
      },
    ],
  });
});

it("authorizes a large filter once while keeping individual reads scoped and bounded", async () => {
  const orgId = "11111111-1111-4111-8111-111111111111";
  vi.mocked(requireOrgMembership)
    .mockClear()
    .mockResolvedValue({
      role: "sales",
      customRoleId: "sales",
      permissions: ["inbox.view", "leads.view"],
    } as Awaited<ReturnType<typeof requireOrgMembership>>);
  const keys = Array.from({ length: 400 }, (_, i) => JSON.stringify([160, "lot", String(i)]));
  const query = {
    select: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    is: vi.fn().mockReturnThis(),
    not: vi.fn().mockReturnThis(),
    filter: vi.fn().mockResolvedValue({ data: [], error: null }),
  };
  const run = filterMapPropertyAssignments as unknown as (args: unknown) => Promise<unknown>;
  const rpc = vi.fn().mockResolvedValue({ error: { code: "PGRST202" } });
  const context = { supabase: { from: () => query, rpc }, userId: "sales" };
  const data = { orgId, owner: "mine", stage: "all", keys };
  await expect(run({ data, context })).resolves.toEqual({ keys: [] });
  expect(requireOrgMembership).toHaveBeenCalledTimes(1);
  expect(rpc).toHaveBeenCalledWith("explorer_assignment_filter", {
    p_org_id: orgId,
    p_keys: keys,
    p_mine: true,
  });
  const groups = mapFilterBatches(keys).length;
  expect(groups).toBeLessThan(10);
  expect(query.filter).toHaveBeenCalledTimes(3 * groups);
  rpc.mockResolvedValueOnce({
    data: [
      [keys[1], "sales", true],
      [keys[2], "sales", false],
    ],
    error: null,
  });
  await expect(run({ data: { ...data, stage: "lead" }, context })).resolves.toEqual({
    keys: [keys[2]],
  });
  rpc.mockResolvedValueOnce({ error: { code: "42501" } });
  await expect(run({ data, context })).rejects.toThrow("Could not check CRM filters");
  expect(query.filter).toHaveBeenCalledTimes(3 * groups);
  expect(query.eq.mock.calls.filter(([field]) => field === "assigned_to")).toHaveLength(groups);
  expect(() => run({ data: { ...data, keys: [...keys, ...keys, "overflow"] }, context })).toThrow();
  expect(requireOrgMembership).toHaveBeenCalledTimes(3);
});

it("retains residential shapes on partial upstream failure", async () => {
  vi.mocked(requireOrgMembership).mockResolvedValue({
    role: "admin",
    customRoleId: "admin",
    permissions: ["inbox.view"],
  } as Awaited<ReturnType<typeof requireOrgMembership>>);
  const residential = { properties: { key: "one", category: "residential" } };
  vi.mocked(fetchParcelsByKeys)
    .mockResolvedValueOnce([residential, { properties: { category: "commercial" } }] as Awaited<
      ReturnType<typeof fetchParcelsByKeys>
    >)
    .mockRejectedValueOnce(new Error("timeout"));
  const run = getAssignmentGeometry as unknown as (args: unknown) => Promise<unknown>;
  const data = {
    orgId: "11111111-1111-4111-8111-111111111111",
    keys: Array.from({ length: 26 }, (_, i) => String(i)),
  };
  await expect(run({ data, context: { supabase: {}, userId: "admin" } })).resolves.toEqual({
    parcels: [residential],
    unavailable: true,
  });
});

it("keeps saved Sales queue shapes when live geometry fails for another key", async () => {
  const saved = { properties: { key: "saved", category: "residential" } } as ParcelShape;
  type ParcelShape = Awaited<ReturnType<typeof fetchParcelsByKeys>>[number];
  vi.mocked(savedAssignmentParcels).mockResolvedValueOnce(new Map([["saved", saved]]));
  vi.mocked(fetchParcelsByKeys).mockRejectedValueOnce(new Error("timeout"));
  const run = getAssignmentGeometry as unknown as (args: unknown) => Promise<unknown>;
  const data = { orgId: "11111111-1111-4111-8111-111111111111", keys: ["saved", "missing"] };
  await expect(run({ data, context: { supabase: {}, userId: "admin" } })).resolves.toEqual({
    parcels: [saved],
    unavailable: true,
  });
  expect(fetchParcelsByKeys).toHaveBeenLastCalledWith(["missing"]);
});

it("never reads the statewide grid for an assignment-only rep", async () => {
  const run = getStatewideOverview as unknown as (args: unknown) => Promise<unknown>;
  const request = {
    data: { orgId: "11111111-1111-4111-8111-111111111111" },
    context: { supabase: {}, userId: "sales" },
  };
  vi.mocked(requireOrgMembership).mockResolvedValueOnce({
    role: "sales",
    customRoleId: "sales",
    permissions: ["inbox.view"],
  } as Awaited<ReturnType<typeof requireOrgMembership>>);
  await expect(run(request)).rejects.toThrow("Team map access required");
  expect(readStatewideOverview).not.toHaveBeenCalled();
  vi.mocked(requireOrgMembership).mockResolvedValueOnce({
    role: "admin",
    customRoleId: "super_admin",
    permissions: ["inbox.view"],
  } as Awaited<ReturnType<typeof requireOrgMembership>>);
  vi.mocked(readStatewideOverview).mockResolvedValueOnce([[1, 2, 3]]);
  await expect(run(request)).resolves.toEqual([[1, 2, 3]]);
});
