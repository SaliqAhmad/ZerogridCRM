import { beforeEach, expect, it, vi } from "vitest";
import { assignLeadWorkflow } from "./workflow.functions";
import { requireOrgMembership } from "./org.server";
import { getOrgWorkflowConfig } from "./workflow.server";
import { getSupabaseAdmin } from "@/integrations/supabase/client.server";
import { DEFAULT_WORKFLOW_CONFIG } from "./workflow";

vi.mock("@tanstack/react-start", () => ({
  createServerFn: () => {
    let validate = (raw: unknown): unknown => raw;
    const chain = {
      middleware: () => chain,
      inputValidator: (fn: typeof validate) => {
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
