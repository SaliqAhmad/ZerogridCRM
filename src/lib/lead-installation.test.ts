import { expect, it } from "vitest";
import {
  effectiveTurnkeyPartner,
  installationAssignmentSchema,
  partnerStageLabels,
} from "./lead-installation";
import { DEFAULT_WORKFLOW_CONFIG, stagesForWorkflow, workflowTransitionError } from "./workflow";

it("defaults Turnkey partner consistently across handoff steps without assigning other workflows", () => {
  expect(effectiveTurnkeyPartner({ workflow_type: "turnkey" })).toBe("energy_hero");
  expect(
    effectiveTurnkeyPartner({ workflow_type: "turnkey", turnkey_partner: "colt_home_services" }),
  ).toBe("colt_home_services");
  expect(effectiveTurnkeyPartner({ workflow_type: "general_rebates" })).toBeNull();
  const stages = stagesForWorkflow(DEFAULT_WORKFLOW_CONFIG, "turnkey");
  const labels = partnerStageLabels(stages, {
    workflow_type: "turnkey",
    turnkey_partner: "colt_home_services",
  });
  expect(labels.find((s) => s.id === "energy_hero_docs")?.name).toContain("Colt Home Services");
  expect(stages.find((s) => s.id === "energy_hero_docs")?.name).toContain("Energy Hero");
  expect(labels.map((s) => s.id)).toEqual(stages.map((s) => s.id));
});
it("validates installer identity and contacts, accepts explicit unassignment and rejects unknown partners", () => {
  expect(installationAssignmentSchema.safeParse({ installer: { name: " " } }).success).toBe(false);
  expect(
    installationAssignmentSchema.safeParse({ installer: { name: "A", email: "invalid" } }).success,
  ).toBe(false);
  expect(installationAssignmentSchema.parse({ installer: null }).installer).toBeNull();
  expect(installationAssignmentSchema.safeParse({ turnkeyPartner: "unknown" }).success).toBe(false);
  expect(
    installationAssignmentSchema.parse({ installer: { name: " Installer " } }).installer?.name,
  ).toBe("Installer");
});
it("prevents a customized workflow from removing material-order and scheduling restrictions", () => {
  const stages = stagesForWorkflow(DEFAULT_WORKFLOW_CONFIG, "general_rebates").map((s) => ({
    ...s,
    adminOnly: false,
    required: false,
  }));
  for (const id of ["material_order", "scheduling"]) {
    expect(workflowTransitionError(stages, "permits", id, false)).toContain("Only admins");
    expect(workflowTransitionError(stages, id, id, false)).toContain("Only admins");
    expect(workflowTransitionError(stages, "permits", id, true)).toBeNull();
  }
  expect(workflowTransitionError(stages, "permits", "inspection_completed", false)).toContain(
    "Only Admins",
  );
  const configured = stagesForWorkflow(
    { ...DEFAULT_WORKFLOW_CONFIG, tracks: { general_rebates: stages } },
    "general_rebates",
  );
  expect(configured.find((s) => s.id === "scheduling")?.adminOnly).toBe(true);
});
