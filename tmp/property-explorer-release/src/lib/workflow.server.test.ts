import type { SupabaseClient } from "@supabase/supabase-js";
import { expect, it, vi } from "vitest";
import { updateLeadWorkflow } from "./workflow.server";
import type { LeadWorkflowRecord } from "./workflow.server";

function client(current?: LeadWorkflowRecord) {
  const theme = { primary: "#123456", lead_workflows: current ? { lead: current } : {} };
  const update = vi.fn();
  const query = {
    select: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    single: vi.fn().mockResolvedValue({ data: { theme }, error: null }),
    update: update.mockReturnThis(),
  };
  return { admin: { from: vi.fn(() => query) } as unknown as SupabaseClient, update };
}
it("starts a workflow without inventing a prior history item or undefined note", async () => {
  const { admin, update } = client();
  const result = await updateLeadWorkflow({
    admin,
    orgId: "org",
    leadId: "lead",
    stageId: "assessment_booked",
  });
  expect(result.stage_history).toHaveLength(1);
  expect(result.stage_history[0]).toMatchObject({
    stageId: "assessment_booked",
    stageName: "assessment_booked",
  });
  expect(result.stage_history[0]).not.toHaveProperty("notes");
  expect(update.mock.calls[0]![0].theme.primary).toBe("#123456");
});
it("completes the previous stage while preserving its notes and recording the new stage", async () => {
  const prior: LeadWorkflowRecord = {
    installation_stage: "assessment_booked",
    stage_updated_at: "2026-11-01T00:00:00Z",
    stage_due_date: "2026-11-08",
    stage_history: [
      {
        stageId: "assessment_booked",
        stageName: "Booked",
        enteredAt: "2026-11-01T00:00:00Z",
        notes: "Original note",
      },
    ],
  };
  const { admin } = client(prior);
  const result = await updateLeadWorkflow({
    admin,
    orgId: "org",
    leadId: "lead",
    stageId: "assessment_completed",
    stageName: "Completed assessment",
    notes: "New note",
    stageDueDate: null,
  });
  expect(result.stage_history).toHaveLength(2);
  expect(result.stage_history[0]).toMatchObject({
    ...prior.stage_history[0],
    completedAt: expect.any(String),
  });
  expect(result.stage_history[1]).toMatchObject({
    stageName: "Completed assessment",
    notes: "New note",
  });
  expect(result.stage_due_date).toBeNull();
  expect(prior.stage_history[0]).not.toHaveProperty("completedAt");
});
it("updates a due date without duplicating stage history or resetting the stage start", async () => {
  const prior: LeadWorkflowRecord = {
    installation_stage: "assessment_booked",
    stage_updated_at: "2026-11-01T00:00:00Z",
    stage_due_date: null,
    stage_history: [],
  };
  const { admin } = client(prior);
  const result = await updateLeadWorkflow({
    admin,
    orgId: "org",
    leadId: "lead",
    stageId: "assessment_booked",
    stageDueDate: "2026-11-20",
  });
  expect(result.stage_history).toEqual([]);
  expect(result.stage_updated_at).toBe(prior.stage_updated_at);
  expect(result.stage_due_date).toBe("2026-11-20");
});
