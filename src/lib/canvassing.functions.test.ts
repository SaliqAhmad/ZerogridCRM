import { beforeEach, expect, it, vi } from "vitest";
import { getFieldSummary, syncDoorVisit, recordDoor } from "./canvassing.functions";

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
const orgId = crypto.randomUUID(),
  userId = crypto.randomUUID(),
  leadId = crypto.randomUUID(),
  key = "parcel";
const context = { supabase: {}, userId };
const invoke = (fn: unknown, data: unknown) =>
  (fn as (args: unknown) => Promise<unknown>)({ data, context });
beforeEach(() => {
  vi.resetAllMocks();
  membership.mockResolvedValue({
    role: "sales",
    permissions: ["inbox.view", "leads.create", "leads.edit"],
  });
  rpc.mockResolvedValue({ data: leadId, error: null });
});
it("degrades without migration 0061 but reports unexpected database failures", async () => {
  rpc
    .mockResolvedValueOnce({ error: { code: "PGRST202" } })
    .mockResolvedValueOnce({ error: { code: "PGRST202" } })
    .mockResolvedValueOnce({ error: { code: "42501" } });
  expect(await invoke(getFieldSummary, { orgId })).toBeNull();
  await expect(invoke(getFieldSummary, { orgId })).rejects.toThrow("restrictions");
});
it("requires admin authorization before lifting a block", async () => {
  membership.mockRejectedValueOnce(new Error("Denied"));
  await expect(invoke(recordDoor, { orgId, key, action: "lift" })).rejects.toThrow("Denied");
  expect(membership).toHaveBeenCalledWith(context.supabase, userId, orgId, "admin");
  expect(rpc).not.toHaveBeenCalled();
});
it("validates visits and sends a single atomic request without client coordinates", async () => {
  const request = crypto.randomUUID();
  const input = {
    orgId,
    key,
    leadId,
    request,
    note: " hello ",
    action: "follow_up",
    position: [1, 2],
  };
  await expect(invoke(recordDoor, input)).rejects.toThrow("date");
  await invoke(recordDoor, { ...input, due: "2030-03-10" });
  expect(rpc).toHaveBeenCalledExactlyOnceWith("crm_record_door", {
    p_org: orgId,
    p_actor: userId,
    p_key: key,
    p_lead: leadId,
    p_request: request,
    p_note: "hello",
    p_action: "follow_up",
    p_due: "2030-03-10",
  });
});

const queued = {
  orgId,
  key,
  leadId,
  actorId: userId,
  action: "missed",
  request: crypto.randomUUID(),
  captured: "2026-12-12T01:23:45.000Z",
  expected: "not_contacted",
  note: " hi ",
};
it("refuses another actor and never queues a restriction removal", async () => {
  expect(await invoke(syncDoorVisit, { ...queued, actorId: leadId })).toBe("access");
  await expect(invoke(syncDoorVisit, { ...queued, action: "lift" })).rejects.toThrow();
  expect(rpc).not.toHaveBeenCalled();
});
it("preserves the original time and request, and separates conflicts from outages", async () => {
  rpc
    .mockResolvedValueOnce({ data: "changed" })
    .mockResolvedValueOnce({ error: { code: "PGRST202" } })
    .mockResolvedValueOnce({ error: { code: "503" } });
  expect(await invoke(syncDoorVisit, queued)).toBe("changed");
  expect(rpc).toHaveBeenCalledWith("crm_sync_door", {
    p_org: orgId,
    p_actor: userId,
    p_lead: leadId,
    p_key: key,
    p_note: "hi",
    p_action: "missed",
    p_due: null,
    p_captured: queued.captured,
    p_expected: queued.expected,
    p_request: queued.request,
  });
  expect(await invoke(syncDoorVisit, queued)).toBe("migration");
  await expect(invoke(syncDoorVisit, queued)).rejects.toThrow("interrupted");
});
it("uses the online-only summary when 0063 is missing", async () => {
  rpc.mockResolvedValueOnce({ error: { code: "PGRST202" } }).mockResolvedValueOnce({
    data: {
      attempted: [],
      blocked: [],
      visited: [],
      knocks: 0,
      conversations: 0,
      missed: 0,
      interested: 0,
      followups: 0,
    },
  });
  expect(await invoke(getFieldSummary, { orgId })).toMatchObject({ offline: false });
});

it.each(["admin", "super_admin"])(
  "uses online visits until %s replay is supported",
  async (customRoleId) => {
    membership.mockResolvedValue({
      role: "admin",
      customRoleId,
      permissions: ["inbox.view", "leads.edit"],
    });
    const summary = {
      attempted: [],
      blocked: [],
      visited: [],
      knocks: 0,
      conversations: 0,
      missed: 0,
      interested: 0,
      followups: 0,
      offline: true,
    };
    rpc
      .mockResolvedValueOnce({ data: summary })
      .mockResolvedValueOnce({ data: { ...summary, adminOffline: true } })
      .mockResolvedValueOnce({ data: "saved" });
    expect(await invoke(getFieldSummary, { orgId })).toMatchObject({ offline: false });
    expect(await invoke(getFieldSummary, { orgId })).toMatchObject({ offline: true });
    expect(await invoke(syncDoorVisit, queued)).toBe("saved");
    expect(rpc).toHaveBeenLastCalledWith(
      "crm_sync_door",
      expect.objectContaining({ p_actor: userId, p_lead: leadId }),
    );
  },
);
