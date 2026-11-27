import { expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Quote } from "./proposals/types";
import { DEFAULT_WORKFLOW_CONFIG, stagesForWorkflow } from "./workflow";
import { deleteOrgProposal, saveOrgProposal } from "./proposals.server";

const quote = (patch: Partial<Quote> = {}) =>
  ({ id: "quote", leadId: "lead", customer: { name: "Test" }, tiers: [], ...patch }) as Quote;
function client(
  theme: Record<string, unknown>,
  lead: object | null = { id: "lead" },
  conflict = false,
) {
  const update = vi.fn();
  const activity = vi.fn().mockResolvedValue({ error: null });
  const filters: [string, unknown][] = [];
  const from = vi.fn((table: string) => {
    const chain = {
      select: () => chain,
      eq: (key: string, value: unknown) => {
        filters.push([key, value]);
        return chain;
      },
      is: (key: string, value: unknown) => {
        filters.push([key, value]);
        return chain;
      },
      or: (value: string) => {
        filters.push(["or", value]);
        return chain;
      },
      update: (value: unknown) => {
        update(value);
        return chain;
      },
      insert: activity,
      single: async () => ({ data: { theme }, error: null }),
      maybeSingle: async () => ({
        data: table === "leads" ? lead : conflict ? null : { id: "org" },
        error: null,
      }),
    };
    return chain;
  });
  const rpc = vi.fn(async () => ({
    data: conflict ? null : true,
    error: conflict ? { code: "40001" } : null,
  }));
  return { admin: { from, rpc } as unknown as SupabaseClient, update, rpc, activity, filters };
}

it("deletes against the authorized snapshot without requiring a linked Lead", async () => {
  const current = client({});
  const expected = quote();
  delete expected.leadId;
  await deleteOrgProposal(current.admin, "org", "quote", expected);
  expect(current.rpc).toHaveBeenCalledWith(
    "save_workspace_proposal",
    expect.objectContaining({
      p_expected: expected,
      p_next: null,
      p_lead: null,
    }),
  );
  const conflict = client({}, null, true);
  await expect(deleteOrgProposal(conflict.admin, "org", "quote", expected)).rejects.toThrow(
    "Refresh before deleting",
  );
});

it("rejects standalone, pre-lead and wrong-stage proposals before persistence", async () => {
  const current = client({
    lead_workflows: { lead: { workflow_type: "general_rebates", installation_stage: "manual_j" } },
  });
  const standalone = quote();
  delete standalone.leadId;
  await expect(saveOrgProposal(current.admin, "org", standalone)).rejects.toThrow(
    "Create proposals from a lead",
  );
  const prototypeName = quote({ id: "__proto__" });
  delete prototypeName.leadId;
  await expect(saveOrgProposal(current.admin, "org", prototypeName)).rejects.toThrow(
    "Create proposals from a lead",
  );
  await expect(saveOrgProposal(current.admin, "org", quote())).rejects.toThrow("Create a Proposal");
  expect(current.update).not.toHaveBeenCalled();
  const prelead = client({}, null);
  await expect(saveOrgProposal(prelead.admin, "org", quote())).rejects.toThrow(
    "Convert this pre-lead",
  );
  expect(prelead.filters).toContainEqual(["or", "is_prelead.eq.false"]);
  expect(prelead.filters).toContainEqual(["org_id", "org"]);
  expect(prelead.filters).toContainEqual(["deleted_at", null]);
});

it("saves an eligible lead with optimistic locking and a correctly scoped activity", async () => {
  const current = client({
    primary: "green",
    lead_workflows: { lead: { workflow_type: "turnkey", installation_stage: "proposal" } },
  });
  await saveOrgProposal(current.admin, "org", quote(), "actor");
  expect(current.rpc).toHaveBeenCalledOnce();
  expect(current.filters.some(([key]) => key === "theme")).toBe(false);
  expect(current.activity).toHaveBeenCalledWith(
    expect.objectContaining({
      org_id: "org",
      actor_id: "actor",
      lead_id: "lead",
      event_type: "proposal_generated",
    }),
  );
});

it("does not report success when workflow changes race with the proposal save", async () => {
  const current = client(
    { lead_workflows: { lead: { workflow_type: "turnkey", installation_stage: "proposal" } } },
    { id: "lead" },
    true,
  );
  await expect(saveOrgProposal(current.admin, "org", quote())).rejects.toThrow(
    "workspace or workflow changed",
  );
  expect(current.activity).not.toHaveBeenCalled();
});

it("preserves editing of existing proposals and prevents changing their lead association", async () => {
  const current = client({
    proposals: { quote: quote({ createdAt: "2026-01-01" }) },
    lead_workflows: { lead: { workflow_type: "turnkey", installation_stage: "funding" } },
  });
  const saved = await saveOrgProposal(current.admin, "org", quote({ createdAt: "spoof" }));
  expect(saved.createdAt).toBe("2026-01-01");
  await expect(
    saveOrgProposal(current.admin, "org", quote({ leadId: "another-lead" })),
  ).rejects.toThrow("cannot be moved");
  const unlinked = quote();
  delete unlinked.leadId;
  const old = client({ proposals: { quote: unlinked } });
  await expect(saveOrgProposal(old.admin, "org", unlinked)).resolves.toMatchObject({ id: "quote" });
});

it("enforces the configured proposal stage on the server when the old stage still exists", async () => {
  const tracks = {
    general_rebates: stagesForWorkflow(DEFAULT_WORKFLOW_CONFIG, "general_rebates").map((stage) => ({
      ...stage,
      proposalStage: stage.id === "coral_rebates",
    })),
  };
  const blocked = client({
    workflow_config: { tracks },
    lead_workflows: { lead: { workflow_type: "general_rebates", installation_stage: "proposal" } },
  });
  await expect(saveOrgProposal(blocked.admin, "org", quote())).rejects.toThrow(
    "Coral Instant Rebates",
  );
  expect(blocked.rpc).not.toHaveBeenCalled();
  const allowed = client({
    workflow_config: { tracks },
    lead_workflows: {
      lead: { workflow_type: "general_rebates", installation_stage: "coral_rebates" },
    },
  });
  await saveOrgProposal(allowed.admin, "org", quote());
  expect(allowed.rpc).toHaveBeenCalledOnce();
});
