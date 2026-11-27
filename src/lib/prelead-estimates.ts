export const preLeadEstimateGenerationEnabled: boolean = false;

export const preLeadEstimatePausedMessage = "Pre-lead estimate generation is temporarily paused.";

export function requirePreLeadEstimateGeneration() {
  if (!preLeadEstimateGenerationEnabled) throw new Error(preLeadEstimatePausedMessage);
}
