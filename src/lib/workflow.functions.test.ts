import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  assignLeadWorkflow,
  syncManualJTestDrive,
  updateWorkflowSettings,
} from "./workflow.functions";
import { requireOrgMembership } from "./org.server";
import {
  getOrgWorkflowConfig,
  getLeadWorkflow,
  saveOrgWorkflowConfig,
  updateLeadWorkflow,
} from "./workflow.server";
import { requireLeadRecord } from "./record-access.server";
import { getSupabaseAdmin } from "@/integrations/supabase/client.server";
import { DEFAULT_WORKFLOW_CONFIG, getColorPreset } from "./workflow";

vi.mock("@tanstack/react-start", () => ({
  createServerFn: () => {
    let validate = (raw: unknown): unknown => raw;
    const chain = {
      middleware: () => chain,
      validator: (fn: typeof validate) => {
        validate = fn;
        return chain;
      },
      handler: (fn: (args: unknown) => unknown) => (args: { data: unknown; context: unknown }) =>
        fn({ ...args, data: validate(args.data) }),
    };
    return chain;
  },
}));
vi.mock("@/integrations/supabase/auth-middleware", () => ({ requireSupabaseAuth: {} }));
vi.mock("@/integrations/supabase/client.server", () => ({ getSupabaseAdmin: vi.fn() }));
vi.mock("./org.server", () => ({ requireOrgMembership: vi.fn() }));
vi.mock("./record-access.server", () => ({ requireLeadRecord: vi.fn() }));
vi.mock("./workflow.server", () => ({
  getOrgWorkflowConfig: vi.fn(),
  saveOrgWorkflowConfig: vi.fn(),
  getLeadWorkflow: vi.fn(),
  updateLeadWorkflow: vi.fn(),
}));
const rpc = vi.fn();
const data = {
  orgId: "11111111-1111-4111-8111-111111111111",
  leadId: "22222222-2222-4222-8222-222222222222",
  workflowType: "general_rebates",
  stageId: "manual_j",
};
const call = (patch: object = {}) =>
  (assignLeadWorkflow as unknown as (args: unknown) => Promise<unknown>)({
    data: { ...data, ...patch },
    context: { userId: "actor", supabase: {} },
  });
beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(getSupabaseAdmin).mockReturnValue({ rpc } as unknown as ReturnType<
    typeof getSupabaseAdmin
  >);
  vi.mocked(getOrgWorkflowConfig).mockResolvedValue(DEFAULT_WORKFLOW_CONFIG);
  rpc.mockResolvedValue({ data: true, error: null });
});
afterEach(() => vi.unstubAllEnvs());

it.each(["preview", "development"])(
  "waits for a simulated upload and advances only the configured lead in %s",
  async (environment) => {
    vi.stubEnv("VERCEL_ENV", environment);
    vi.stubEnv("MANUAL_J_DRIVE_AUTOMATION_ENABLED", "true");
    vi.stubEnv("DEV", environment === "development");
    vi.stubEnv("MANUAL_J_TEST_DRIVE_FIXTURE", "");
    vi.stubEnv("MANUAL_J_TEST_ORG_ID", data.orgId);
    vi.stubEnv("MANUAL_J_TEST_LEAD_ID", data.leadId);
    const query = {
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      is: vi.fn().mockReturnThis(),
      maybeSingle: vi.fn().mockResolvedValue({
        data: { name: "Alisha Example", status: "qualified", is_prelead: false },
        error: null,
      }),
    };
    const supabase = { from: vi.fn(() => query) };
    vi.mocked(requireOrgMembership).mockResolvedValue({
      role: "admin",
    } as Awaited<ReturnType<typeof requireOrgMembership>>);
    const started = "2026-12-02T12:00:00.000Z";
    vi.mocked(getLeadWorkflow).mockResolvedValue({
      installation_stage: "manual_j",
      stage_updated_at: started,
      stage_due_date: null,
      stage_history: [],
    });
    const sync = (simulateUpload: boolean) =>
      (syncManualJTestDrive as unknown as (args: unknown) => Promise<unknown>)({
        data: { orgId: data.orgId, leadId: data.leadId, simulateUpload },
        context: { userId: "actor", supabase },
      });
    await expect(sync(false)).resolves.toBe("report_missing");
    expect(updateLeadWorkflow).not.toHaveBeenCalled();
    await expect(sync(true)).resolves.toBe("advanced");
    expect(requireLeadRecord).toHaveBeenCalledWith(supabase, "actor", data.orgId, data.leadId);
    expect(updateLeadWorkflow).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        orgId: data.orgId,
        leadId: data.leadId,
        manualJ: {
          stageUpdatedAt: started,
          report: expect.objectContaining({ fileName: "Alisha manual-j-report.pdf" }),
        },
      }),
    );
  },
);
it("requires an administrator before reading or assigning workflows", async () => {
  vi.mocked(requireOrgMembership).mockRejectedValueOnce(new Error("denied"));
  await expect(call()).rejects.toThrow("denied");
  expect(getOrgWorkflowConfig).not.toHaveBeenCalled();
  expect(rpc).not.toHaveBeenCalled();
});
it.each(["general_rebates", "turnkey", "custom_service"])(
  "blocks workflow reassignment through the retired endpoint: %s",
  async (workflowType) => {
    await expect(call({ workflowType })).rejects.toThrow("when moving a pre-lead to Leads");
    expect(getSupabaseAdmin).not.toHaveBeenCalled();
    expect(getOrgWorkflowConfig).not.toHaveBeenCalled();
    expect(rpc).not.toHaveBeenCalled();
  },
);

async function saveSettings(config: unknown) {
  return (updateWorkflowSettings as unknown as (args: unknown) => Promise<unknown>)({
    data: { orgId: data.orgId, config },
    context: { userId: "actor", supabase: {} },
  });
}

it.each([
  { tracks: {} },
  { stages: [] },
  { workflowNames: { turnkey: "Renamed" } },
  { stagePreferences: [{ workflowId: "turnkey", stageId: "manual_j", proposalStage: true }] },
  { stagePreferences: [{ workflowId: "turnkey", stageId: "manual_j", defaultDurationDays: -1 }] },
])("rejects locked or invalid workflow fields before saving (%j)", async (config) => {
  await expect(saveSettings(config)).rejects.toThrow();
  expect(saveOrgWorkflowConfig).not.toHaveBeenCalled();
});

it("requires an administrator and forwards only stage preferences to the writer", async () => {
  const config = {
    stagePreferences: [
      {
        workflowId: "turnkey",
        stageId: "manual_j",
        color: getColorPreset("blue").badgeClass,
        defaultDurationDays: 10,
      },
    ],
  };
  vi.mocked(requireOrgMembership).mockRejectedValueOnce(new Error("denied"));
  await expect(saveSettings(config)).rejects.toThrow("denied");
  expect(saveOrgWorkflowConfig).not.toHaveBeenCalled();
  await saveSettings(config);
  expect(requireOrgMembership).toHaveBeenLastCalledWith({}, "actor", data.orgId, "admin");
  expect(saveOrgWorkflowConfig).toHaveBeenCalledWith({ rpc }, data.orgId, config);
});
