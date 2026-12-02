import type { LeadStatus } from "./schemas";

export type InstallationStageId =
  | "not_started"
  | "initial_qualification"
  | "assessment_booked"
  | "assessment_completed"
  | "manual_j"
  | "disclosure_signed"
  | "weatherization"
  | "hpc_submission"
  | "completed";

export type InstallationStageDefinition = {
  id: string;
  name: string;
  description: string;
  defaultDurationDays: number;
  color: string;
  order: number;
  isTerminal?: boolean;
  adminOnly?: boolean;
  required?: boolean;
  proposalStage?: boolean;
};

export const WORKFLOW_TYPES = ["general_rebates", "turnkey"] as const;
export const WORKFLOW_ID_PATTERN = /^(general_rebates|turnkey|custom_[a-z0-9_]+)$/;
export type WorkflowType = (typeof WORKFLOW_TYPES)[number] | `custom_${string}`;
export const WORKFLOW_LABELS: Record<WorkflowType, string> = {
  general_rebates: "General Rebates",
  turnkey: "Turnkey",
};

export const DEFAULT_INSTALLATION_STAGES: [
  InstallationStageDefinition,
  ...InstallationStageDefinition[],
] = [
  {
    id: "not_started",
    name: "Not Started",
    description: "Lead received; installation planning has not started yet.",
    defaultDurationDays: 0,
    color: "bg-slate-500/10 text-slate-700 dark:text-slate-400 border-slate-500/20",
    order: 0,
  },
  {
    id: "initial_qualification",
    name: "Initial Qualification",
    description: "Eligibility review, utility territory, panel capacity & program fit.",
    defaultDurationDays: 3,
    color: "bg-blue-500/10 text-blue-700 dark:text-blue-400 border-blue-500/20",
    order: 1,
  },
  {
    id: "assessment_booked",
    name: "Assessment Booked",
    description: "On-site comprehensive energy audit appointment scheduled.",
    defaultDurationDays: 7,
    color: "bg-sky-500/10 text-sky-700 dark:text-sky-400 border-sky-500/20",
    order: 2,
  },
  {
    id: "assessment_completed",
    name: "Assessment Completed",
    description: "On-site measurements, blower-door test & inspection finished.",
    defaultDurationDays: 3,
    color: "bg-teal-500/10 text-teal-700 dark:text-teal-400 border-teal-500/20",
    order: 3,
  },
  {
    id: "manual_j",
    name: "Manual J Calculation",
    description: "ACCA Manual J thermodynamic room-by-room load calculations engineered.",
    defaultDurationDays: 4,
    color: "bg-indigo-500/10 text-indigo-700 dark:text-indigo-400 border-indigo-500/20",
    order: 4,
  },
  {
    id: "disclosure_signed",
    name: "Disclosure Signed",
    description: "Customer reviewed proposal, signed incentive disclosures & contract.",
    defaultDurationDays: 5,
    color: "bg-violet-500/10 text-violet-700 dark:text-violet-400 border-violet-500/20",
    order: 5,
  },
  {
    id: "weatherization",
    name: "Weatherization in Progress",
    description: "Air sealing, insulation, mechanical & heat pump installation underway.",
    defaultDurationDays: 10,
    color: "bg-amber-500/10 text-amber-700 dark:text-amber-400 border-amber-500/20",
    order: 6,
  },
  {
    id: "hpc_submission",
    name: "Documentation Submitted — HPC",
    description: "Rebate package & compliance documentation submitted to Home Performance program.",
    defaultDurationDays: 7,
    color: "bg-purple-500/10 text-purple-700 dark:text-purple-400 border-purple-500/20",
    order: 7,
  },
  {
    id: "completed",
    name: "Completed / Installed",
    description: "Final utility sign-off and rebate approval complete.",
    defaultDurationDays: 0,
    color: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border-emerald-500/20",
    order: 8,
    isTerminal: true,
  },
];

export type CustomLeadStatusDefinition = {
  id: string;
  name: string;
  description: string;
  color: string;
  isWon?: boolean | undefined;
  isLost?: boolean | undefined;
  isActive: boolean;
};

export const DEFAULT_LEAD_STATUSES: CustomLeadStatusDefinition[] = [
  {
    id: "new",
    name: "New",
    description: "Newly submitted inquiry or manually captured contact.",
    color: "bg-blue-500/15 text-blue-700 dark:text-blue-400 border-blue-500/30",
    isActive: true,
  },
  {
    id: "contacted",
    name: "Contacted",
    description: "Initial communication outreach made via phone, email or SMS.",
    color: "bg-purple-500/15 text-purple-700 dark:text-purple-400 border-purple-500/30",
    isActive: true,
  },
  {
    id: "qualified",
    name: "Qualified",
    description: "Customer interest and site feasibility confirmed.",
    color: "bg-indigo-500/15 text-indigo-700 dark:text-indigo-400 border-indigo-500/30",
    isActive: true,
  },
  {
    id: "quoted",
    name: "Quoted",
    description: "System design, proposal and price quote submitted to homeowner.",
    color: "bg-amber-500/15 text-amber-700 dark:text-amber-400 border-amber-500/30",
    isActive: true,
  },
  {
    id: "won",
    name: "Won",
    description: "Contract signed and deal closed.",
    color: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border-emerald-500/30",
    isWon: true,
    isActive: true,
  },
  {
    id: "lost",
    name: "Lost",
    description: "Lead cancelled, unresponsive or chose another provider.",
    color: "bg-rose-500/15 text-rose-700 dark:text-rose-400 border-rose-500/30",
    isLost: true,
    isActive: true,
  },
];

export type ColorPreset = {
  id: string;
  name: string;
  badgeClass: string;
  rowClass: string;
  textClass: string;
  previewBg: string;
};

const NEUTRAL_COLOR: ColorPreset = {
  id: "slate",
  name: "Slate (Neutral)",
  badgeClass: "bg-slate-500/15 text-slate-700 dark:text-slate-400 border-slate-500/30",
  rowClass: "hover:bg-muted/40 transition-colors",
  textClass: "text-muted-foreground",
  previewBg: "bg-slate-500",
};

export const COLOR_PRESETS: ColorPreset[] = [
  {
    id: "blue",
    name: "Blue",
    badgeClass: "bg-blue-500/15 text-blue-700 dark:text-blue-400 border-blue-500/30",
    rowClass:
      "bg-blue-500/[0.08] dark:bg-blue-950/30 hover:bg-blue-500/[0.14] border-l-4 border-l-blue-500 transition-colors",
    textClass: "text-blue-600 dark:text-blue-400",
    previewBg: "bg-blue-500",
  },
  {
    id: "sky",
    name: "Sky",
    badgeClass: "bg-sky-500/15 text-sky-700 dark:text-sky-400 border-sky-500/30",
    rowClass:
      "bg-sky-500/[0.08] dark:bg-sky-950/30 hover:bg-sky-500/[0.14] border-l-4 border-l-sky-500 transition-colors",
    textClass: "text-sky-600 dark:text-sky-400",
    previewBg: "bg-sky-500",
  },
  {
    id: "teal",
    name: "Teal",
    badgeClass: "bg-teal-500/15 text-teal-700 dark:text-teal-400 border-teal-500/30",
    rowClass:
      "bg-teal-500/[0.08] dark:bg-teal-950/30 hover:bg-teal-500/[0.14] border-l-4 border-l-teal-500 transition-colors",
    textClass: "text-teal-600 dark:text-teal-400",
    previewBg: "bg-teal-500",
  },
  {
    id: "emerald",
    name: "Emerald (Green)",
    badgeClass: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border-emerald-500/30",
    rowClass:
      "bg-emerald-500/[0.08] dark:bg-emerald-950/30 hover:bg-emerald-500/[0.14] border-l-4 border-l-emerald-500 transition-colors",
    textClass: "text-emerald-600 dark:text-emerald-400",
    previewBg: "bg-emerald-500",
  },
  {
    id: "yellow",
    name: "Yellow",
    badgeClass: "bg-yellow-500/15 text-yellow-700 dark:text-yellow-400 border-yellow-500/30",
    rowClass:
      "bg-yellow-500/[0.08] dark:bg-yellow-950/25 hover:bg-yellow-500/[0.14] border-l-4 border-l-yellow-400 transition-colors",
    textClass: "text-yellow-600 dark:text-yellow-400",
    previewBg: "bg-yellow-500",
  },
  {
    id: "amber",
    name: "Amber",
    badgeClass: "bg-amber-500/15 text-amber-700 dark:text-amber-400 border-amber-500/30",
    rowClass:
      "bg-amber-500/[0.10] dark:bg-amber-950/35 hover:bg-amber-500/[0.16] border-l-4 border-l-amber-500 transition-colors",
    textClass: "text-amber-600 dark:text-amber-400",
    previewBg: "bg-amber-500",
  },
  {
    id: "orange",
    name: "Orange",
    badgeClass: "bg-orange-500/15 text-orange-700 dark:text-orange-400 border-orange-500/30",
    rowClass:
      "bg-orange-500/[0.10] dark:bg-orange-950/35 hover:bg-orange-500/[0.16] border-l-4 border-l-orange-500 transition-colors",
    textClass: "text-orange-600 dark:text-orange-400",
    previewBg: "bg-orange-500",
  },
  {
    id: "rose",
    name: "Rose (Pink/Red)",
    badgeClass: "bg-rose-500/15 text-rose-700 dark:text-rose-400 border-rose-500/30",
    rowClass:
      "bg-rose-500/[0.12] dark:bg-rose-950/40 hover:bg-rose-500/[0.18] border-l-4 border-l-rose-600 transition-colors",
    textClass: "text-rose-600 dark:text-rose-400",
    previewBg: "bg-rose-500",
  },
  {
    id: "red",
    name: "Red (Crimson)",
    badgeClass: "bg-red-500/15 text-red-700 dark:text-red-400 border-red-500/30",
    rowClass:
      "bg-red-500/[0.14] dark:bg-red-950/45 hover:bg-red-500/[0.20] border-l-4 border-l-red-600 transition-colors",
    textClass: "text-red-600 dark:text-red-400",
    previewBg: "bg-red-600",
  },
  {
    id: "purple",
    name: "Purple",
    badgeClass: "bg-purple-500/15 text-purple-700 dark:text-purple-400 border-purple-500/30",
    rowClass:
      "bg-purple-500/[0.10] dark:bg-purple-950/35 hover:bg-purple-500/[0.16] border-l-4 border-l-purple-500 transition-colors",
    textClass: "text-purple-600 dark:text-purple-400",
    previewBg: "bg-purple-500",
  },
  {
    id: "indigo",
    name: "Indigo",
    badgeClass: "bg-indigo-500/15 text-indigo-700 dark:text-indigo-400 border-indigo-500/30",
    rowClass:
      "bg-indigo-500/[0.10] dark:bg-indigo-950/35 hover:bg-indigo-500/[0.16] border-l-4 border-l-indigo-500 transition-colors",
    textClass: "text-indigo-600 dark:text-indigo-400",
    previewBg: "bg-indigo-500",
  },
  NEUTRAL_COLOR,
];

export function getColorPreset(idOrClass?: string): ColorPreset {
  if (!idOrClass) return NEUTRAL_COLOR; // slate
  const found = COLOR_PRESETS.find((c) => c.id === idOrClass);
  if (found) return found;
  for (const p of COLOR_PRESETS) {
    if (idOrClass.includes(p.id)) return p;
  }
  return NEUTRAL_COLOR;
}

export type DeadlineRulesConfig = {
  enabled: boolean;
  warningThresholdDays: number; // e.g. 2 days before due
  severeThresholdDays: number; // e.g. 5 days overdue
  warningColor: string; // color preset id, e.g. "yellow"
  overdueColor: string; // color preset id, e.g. "amber"
  severeColor: string; // color preset id, e.g. "rose"
  normalColor: string; // color preset id, e.g. "slate"
};

export const DEFAULT_DEADLINE_RULES: DeadlineRulesConfig = {
  enabled: true,
  warningThresholdDays: 2,
  severeThresholdDays: 5,
  warningColor: "yellow",
  overdueColor: "amber",
  severeColor: "rose",
  normalColor: "slate",
};

export type OrgWorkflowConfig = {
  stages: InstallationStageDefinition[];
  leadStatuses: CustomLeadStatusDefinition[];
  deadlines: DeadlineRulesConfig;
  tracks?: Partial<Record<WorkflowType, InstallationStageDefinition[]>>;
  workflowNames?: Partial<Record<WorkflowType, string>>;
};

export const DEFAULT_WORKFLOW_CONFIG: OrgWorkflowConfig = {
  stages: DEFAULT_INSTALLATION_STAGES,
  leadStatuses: DEFAULT_LEAD_STATUSES,
  deadlines: DEFAULT_DEADLINE_RULES,
};

/** Use the same defaults for dashboard and lead-detail workflow configuration. */
export function resolveWorkflowConfig(
  config?:
    | (Partial<Omit<OrgWorkflowConfig, "deadlines">> & { deadlines?: Partial<DeadlineRulesConfig> })
    | null,
): OrgWorkflowConfig {
  return {
    stages: config?.stages?.length ? config.stages : DEFAULT_WORKFLOW_CONFIG.stages,
    leadStatuses: config?.leadStatuses?.length
      ? config.leadStatuses
      : DEFAULT_WORKFLOW_CONFIG.leadStatuses,
    deadlines: { ...DEFAULT_WORKFLOW_CONFIG.deadlines, ...config?.deadlines },
    ...(config?.tracks ? { tracks: config.tracks } : {}),
    ...(config?.workflowNames ? { workflowNames: config.workflowNames } : {}),
  };
}

export const ASSESSMENT_STAGE_ID = "assessment";
export const MANUAL_J_STAGE_ID = "manual_j";
export const MANUAL_J_WAIT_MESSAGE = "Manual J will advance when a matching report is found.";

const assessment = (type: WorkflowType): [string, string, string] => [
  ASSESSMENT_STAGE_ID,
  "Assessment",
  type === "turnkey"
    ? "In-person assessment with Energy Hero."
    : "In-person assessment with Colt Home Services or Energy Hero.",
];
type StageSeed = [
  id: string,
  name: string,
  description?: string,
  days?: number,
  admin?: boolean,
  required?: boolean,
];
const installation: StageSeed[] = [
  ["permits", "Apply for Permits"],
  ["material_order", "Send Material Order to Supplier", "", 0, true],
  [
    "scheduling",
    "Scheduling",
    "Coordinate with the sales rep, customer, installer, and admins.",
    0,
    true,
  ],
  ["install_commission", "Install and Commissioning", "", 0, true],
  ["inspection_scheduled", "Inspections Scheduled", "", 0, true],
  ["inspection_completed", "Inspections Completed", "", 0, true],
];
const stageSeeds: Record<(typeof WORKFLOW_TYPES)[number], StageSeed[]> = {
  general_rebates: [
    assessment("general_rebates"),
    [MANUAL_J_STAGE_ID, "Manual J", "Optional."],
    ["proposal", "Create a Proposal"],
    ["coral_rebates", "Coral Instant Rebates"],
    ["contract", "Sign Contract"],
    [
      "heat_loan",
      "Apply for Mass Save HEAT Loan",
      "Approval usually takes 2–3 days per the workflow reference.",
      3,
    ],
    ...installation.flatMap((stage): StageSeed[] =>
      stage[0] === "install_commission"
        ? [stage, ["coral_photo_submission", "Coral Photo Submission"]]
        : [stage],
    ),
  ],
  turnkey: [
    assessment("turnkey"),
    [MANUAL_J_STAGE_ID, "Manual J", "Required before moving past this stage.", 0, false, true],
    ["proposal", "Create a Proposal"],
    ["disclosure", "Sign Disclosure and Documents"],
    ["sign_proposal", "Sign Proposal"],
    ["send_to_hpc", "Send Signed Proposal and Disclosure to HPC"],
    ["energy_hero_docs", "Send Documents and Proposal to Energy Hero"],
    [
      "funding",
      "Mass Save Funding Approved by HPC",
      "Allow 6–8 weeks per the workflow reference.",
      56,
    ],
    ...installation,
    ["funding_release", "Send Installation Photo to HPC for Funding Release"],
  ],
};

export function installationStageKind(stage: { id: string; name: string }) {
  const seeds = Object.values(stageSeeds).flat();
  const knownId = seeds.find(([id]) => id === stage.id);
  if (knownId) return knownId[0];
  return seeds.find(([, name]) => name.toLowerCase() === stage.name.trim().toLowerCase())?.[0] ?? stage.id;
}

export function stagesForWorkflow(config: OrgWorkflowConfig, type?: WorkflowType) {
  if (!type) return config.stages;
  const configuredStages =
    config.tracks?.[type] ??
    (type === "general_rebates" || type === "turnkey" ? stageSeeds[type] : []).map(
      ([id, name, description = "", days = 0, adminOnly, required], order) => ({
        id,
        name,
        description,
        order,
        defaultDurationDays: days,
        color: getColorPreset("blue").badgeClass,
        ...(adminOnly ? { adminOnly } : {}),
        ...(required ? { required } : {}),
        ...(id === "proposal" ? { proposalStage: true } : {}),
      }),
    );
  const stages =
    type === "general_rebates" &&
    !configuredStages.some((stage) => installationStageKind(stage) === "coral_photo_submission")
      ? configuredStages.flatMap((stage) =>
          stage.id === "install_commission"
            ? [
                stage,
                {
                  id: "coral_photo_submission",
                  name: "Coral Photo Submission",
                  description: "",
                  color: getColorPreset("blue").badgeClass,
                  defaultDurationDays: 0,
                  order: 0,
                },
              ]
            : [stage],
        )
      : configuredStages;
  // Existing tracks without a role flag retain their original proposal stage.
  // Once configured, the explicit role takes precedence over IDs and labels.
  const hasProposalRole = stages.some((stage) => typeof stage.proposalStage === "boolean");
  return stages.map((stage, order) => ({
    ...stage,
    proposalStage: hasProposalRole ? stage.proposalStage === true : installationStageKind(stage) === "proposal",
    ...(["material_order", "scheduling"].includes(installationStageKind(stage)) ? { adminOnly: true } : {}),
    order,
    isTerminal: order === stages.length - 1,
  }));
}

export function isPastContractSigning(stages: InstallationStageDefinition[], stageId: string) {
  const currentIndex = stages.findIndex((stage) => stage.id === stageId);
  const signingIndex = stages.findIndex((stage) =>
    ["contract", "sign_proposal", "disclosure_signed"].includes(installationStageKind(stage)),
  );
  return signingIndex >= 0 && currentIndex > signingIndex;
}

export function workflowOptions(config: OrgWorkflowConfig) {
  return [
    ...WORKFLOW_TYPES,
    ...(Object.keys(config.tracks ?? {}).filter((id) =>
      /^custom_[a-z0-9_]+$/.test(id),
    ) as WorkflowType[]),
  ].map((id) => ({
    id,
    name: config.workflowNames?.[id] ?? WORKFLOW_LABELS[id] ?? "Custom workflow",
  }));
}

export function configuredWorkflow(config: OrgWorkflowConfig, type: string): type is WorkflowType {
  return workflowOptions(config).some((option) => option.id === type);
}

export type WorkflowStagePreference = {
  workflowId: string;
  stageId: string;
  color?: string | undefined;
  defaultDurationDays?: number | undefined;
};

export const stageCompletionPrompts: Record<string, string> = {
  [ASSESSMENT_STAGE_ID]: "Record the assessment date.",
  proposal: "Record the proposal number or reference.",
  contract: "Record the contract signature date.",
  disclosure: "Record the signed disclosure date or reference.",
  sign_proposal: "Record the proposal signature date.",
  send_to_hpc: "Record the date the signed proposal and disclosure were sent.",
  permits: "Record the permit application date or reference.",
  material_order: "Record the supplier and order reference.",
  scheduling: "Record the confirmed installation date.",
  install_commission: "Record the installation date and commissioning result.",
  inspection_scheduled: "Record the scheduled inspection date.",
  inspection_completed: "Record the inspection date and result.",
  funding: "Record the funding approval date and reference.",
  funding_release: "Record when the installation photos were submitted to HPC.",
};

export const SKIPPED_INSTALLATION_STAGE = "energy_hero_docs";

export function nextInstallationStage(stages: InstallationStageDefinition[], currentId: string) {
  const position = stages.findIndex((stage) => stage.id === currentId);
  if (position < 0 && currentId !== "not_started") return undefined;
  return stages
    .slice(position + 1)
    .find((stage) => stage.id !== "not_started" && stage.id !== SKIPPED_INSTALLATION_STAGE);
}

export function workflowCompletionStages(
  stages: InstallationStageDefinition[],
  currentId: string,
  targetId: string,
  complete: boolean,
) {
  const current = stages.findIndex((stage) => stage.id === currentId);
  const target = stages.findIndex((stage) => stage.id === targetId);
  if (current < 0 || target < current) return [];
  return stages
    .slice(current, target + Number(complete))
    .filter(
      (stage) =>
        stage.id !== SKIPPED_INSTALLATION_STAGE &&
        (stage.required || stage.isTerminal || stageCompletionPrompts[stage.id]),
    );
}

export function proposalStageError(
  config: OrgWorkflowConfig,
  workflow?: { workflow_type?: WorkflowType; installation_stage: string },
) {
  if (!workflow?.workflow_type || !configuredWorkflow(config, workflow.workflow_type))
    return "Assign a workflow to this lead before creating a proposal.";
  const stages = stagesForWorkflow(config, workflow.workflow_type);
  const stage = stages.find((s) => s.id === workflow.installation_stage);
  const proposalStage = stages.find((item) => item.proposalStage);
  return stage?.proposalStage
    ? null
    : proposalStage
      ? `Move this lead to ${proposalStage.name} before creating a proposal.`
      : "Configure a proposal creation stage for this workflow before creating a proposal.";
}

export function workflowTransitionError(
  stages: InstallationStageDefinition[],
  currentId: string,
  targetId: string,
  isAdmin: boolean,
) {
  const target = stages.findIndex((stage) => stage.id === targetId);
  if (target < 0) return "Select a stage in this lead’s workflow.";
  if (targetId === SKIPPED_INSTALLATION_STAGE && currentId !== targetId)
    return "This stage is skipped in the current workflow.";
  const current = stages.findIndex((stage) => stage.id === currentId);
  const restricted = (stage: InstallationStageDefinition | undefined) =>
    stage?.adminOnly || stage?.id === "material_order" || stage?.id === "scheduling";
  if ((restricted(stages[target]) || restricted(stages[current])) && !isAdmin)
    return "Only admins can update this stage.";
  if (
    !isAdmin &&
    (target < current ||
      (target > current && targetId !== nextInstallationStage(stages, currentId)?.id))
  )
    return "Only Admins and Super Admins can skip or revisit pipeline steps.";
  if (
    target > current &&
    stages
      .slice(current + 1, target)
      .some(
        (stage) =>
          stage.id !== SKIPPED_INSTALLATION_STAGE &&
          (stage.id === ASSESSMENT_STAGE_ID || stage.required || (restricted(stage) && !isAdmin)),
      )
  ) {
    return "Complete the required stages and ask an admin to advance through restricted stages.";
  }
  return null;
}

export type DeadlineSeverity = "normal" | "warning" | "overdue" | "critical";

export type StageDeadlineInfo = {
  severity: DeadlineSeverity;
  daysRemaining: number | null;
  daysInStage: number;
  dueDate: string | null;
  dueDateFormatted: string | null;
  label: string;
  isOverdue: boolean;
  rowClass: string;
  badgeClass: string;
  textClass: string;
};

export type StageHistoryItem = {
  stageId: string;
  stageName: string;
  enteredAt: string;
  completedAt?: string;
  notes?: string;
  resetForTesting?: true;
};

/**
 * Returns Tailwind CSS background and border classes for deadline row styling.
 */
export function getDeadlineRowClasses(
  severity: DeadlineSeverity,
  rules?: DeadlineRulesConfig,
): string {
  if (rules && !rules.enabled) return "hover:bg-muted/40 transition-colors";

  switch (severity) {
    case "critical": {
      const preset = getColorPreset(rules?.severeColor ?? "rose");
      return preset.rowClass;
    }
    case "overdue": {
      const preset = getColorPreset(rules?.overdueColor ?? "amber");
      return preset.rowClass;
    }
    case "warning": {
      const preset = getColorPreset(rules?.warningColor ?? "yellow");
      return preset.rowClass;
    }
    case "normal":
    default: {
      const preset = getColorPreset(rules?.normalColor ?? "slate");
      return preset.rowClass;
    }
  }
}

/**
 * Returns Tailwind CSS text classes for deadline indicators.
 */
export function getDeadlineTextClasses(
  severity: DeadlineSeverity,
  rules?: DeadlineRulesConfig,
): string {
  switch (severity) {
    case "critical":
      return getColorPreset(rules?.severeColor ?? "rose").textClass;
    case "overdue":
      return getColorPreset(rules?.overdueColor ?? "amber").textClass;
    case "warning":
      return getColorPreset(rules?.warningColor ?? "yellow").textClass;
    case "normal":
    default:
      return getColorPreset(rules?.normalColor ?? "slate").textClass;
  }
}

/**
 * Returns Tailwind CSS badge classes for deadline indicators.
 */
export function getDeadlineBadgeClasses(
  severity: DeadlineSeverity,
  rules?: DeadlineRulesConfig,
): string {
  switch (severity) {
    case "critical":
      return getColorPreset(rules?.severeColor ?? "rose").badgeClass;
    case "overdue":
      return getColorPreset(rules?.overdueColor ?? "amber").badgeClass;
    case "warning":
      return getColorPreset(rules?.warningColor ?? "yellow").badgeClass;
    case "normal":
    default:
      return getColorPreset(rules?.normalColor ?? "slate").badgeClass;
  }
}

/**
 * Computes deadline and row highlighting severity for a lead.
 */
export function calculateStageDeadline(params: {
  installationStage: string | null | undefined;
  stageStartedAt: string | null | undefined;
  customDueDate: string | null | undefined;
  workflowConfig?: OrgWorkflowConfig | null;
  calendarDay?: string;
}): StageDeadlineInfo {
  const {
    installationStage = "not_started",
    stageStartedAt,
    customDueDate,
    workflowConfig,
    calendarDay,
  } = params;

  const config = workflowConfig ?? DEFAULT_WORKFLOW_CONFIG;
  const stage =
    config.stages.find((s) => s.id === installationStage) ?? DEFAULT_INSTALLATION_STAGES[0];
  const rules = config.deadlines ?? DEFAULT_DEADLINE_RULES;

  // If deadlines disabled, or stage is Not Started or Terminal (Completed), no overdue highlighting
  if (
    !rules.enabled ||
    stage.id === "not_started" ||
    stage.isTerminal ||
    (!customDueDate && stage.defaultDurationDays === 0)
  ) {
    return {
      severity: "normal",
      daysRemaining: null,
      daysInStage: 0,
      dueDate: null,
      dueDateFormatted: null,
      label: stage.name,
      isOverdue: false,
      rowClass: getDeadlineRowClasses("normal", rules),
      badgeClass: getDeadlineBadgeClasses("normal", rules),
      textClass: getDeadlineTextClasses("normal", rules),
    };
  }

  const now = new Date();
  const startTime = stageStartedAt ? new Date(stageStartedAt) : now;
  const daysInStage = Math.max(
    0,
    Math.floor((now.getTime() - startTime.getTime()) / (1000 * 60 * 60 * 24)),
  );

  let targetDue: Date;
  if (customDueDate) {
    targetDue = new Date(customDueDate);
  } else {
    targetDue = new Date(startTime.getTime() + stage.defaultDurationDays * 24 * 60 * 60 * 1000);
  }

  // Calculate days remaining (positive = upcoming, negative = overdue)
  const dueDate = targetDue.toISOString().slice(0, 10);
  const diffMs = calendarDay
    ? Date.parse(dueDate) - Date.parse(calendarDay)
    : targetDue.getTime() - now.getTime();
  const daysRemaining = Math.ceil(diffMs / (1000 * 60 * 60 * 24));

  const dueDateFormatted = targetDue.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    ...(calendarDay ? { timeZone: "UTC" } : {}),
  });

  const warningDays = rules.warningThresholdDays;
  const severeDays = rules.severeThresholdDays;

  if (daysRemaining < -severeDays) {
    return {
      severity: "critical",
      daysRemaining,
      daysInStage,
      dueDate,
      dueDateFormatted,
      label: `Severely Overdue: ${Math.abs(daysRemaining)} days past deadline for ${stage.name}`,
      isOverdue: true,
      rowClass: getDeadlineRowClasses("critical", rules),
      badgeClass: getDeadlineBadgeClasses("critical", rules),
      textClass: getDeadlineTextClasses("critical", rules),
    };
  }

  if (daysRemaining < 0) {
    return {
      severity: "overdue",
      daysRemaining,
      daysInStage,
      dueDate,
      dueDateFormatted,
      label: `Overdue by ${Math.abs(daysRemaining)} ${Math.abs(daysRemaining) === 1 ? "day" : "days"} (${stage.name})`,
      isOverdue: true,
      rowClass: getDeadlineRowClasses("overdue", rules),
      badgeClass: getDeadlineBadgeClasses("overdue", rules),
      textClass: getDeadlineTextClasses("overdue", rules),
    };
  }

  if (daysRemaining <= warningDays) {
    return {
      severity: "warning",
      daysRemaining,
      daysInStage,
      dueDate,
      dueDateFormatted,
      label: `Due in ${daysRemaining} ${daysRemaining === 1 ? "day" : "days"} (${stage.name})`,
      isOverdue: false,
      rowClass: getDeadlineRowClasses("warning", rules),
      badgeClass: getDeadlineBadgeClasses("warning", rules),
      textClass: getDeadlineTextClasses("warning", rules),
    };
  }

  return {
    severity: "normal",
    daysRemaining,
    daysInStage,
    dueDate,
    dueDateFormatted,
    label: `On Schedule (${stage.name})`,
    isOverdue: false,
    rowClass: getDeadlineRowClasses("normal", rules),
    badgeClass: getDeadlineBadgeClasses("normal", rules),
    textClass: getDeadlineTextClasses("normal", rules),
  };
}
