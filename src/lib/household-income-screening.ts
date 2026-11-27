import { incomeReference } from "./household-estimates";

/** Internal ZIP-list screening, not an income or program-eligibility decision. */
export function incomeZipScreening(zip: string, town: string) {
  const location = incomeReference(zip, town, 1);
  if (location.status === "unavailable")
    return {
      status: "not_qualified" as const,
      label: zip.trim()
        ? "ZIP not listed in reference dataset"
        : "ZIP unavailable - screening incomplete",
      reason:
        "This ZIP is not in the supplied reference list. This does not establish ineligibility; program eligibility has not been determined.",
    };
  if (location.status === "review_required")
    return {
      status: "review_required" as const,
      label: "ZIP match needs review",
      reason:
        "The ZIP is listed, but its town or source record needs review before displaying income amounts.",
    };
  return {
    status: "qualified" as const,
    label: "Potential program match - verification needed",
    reason:
      "This ZIP matches the supplied reference list. Use the chart for annual income reference ranges by household size.",
  };
}

/** Reference matching is deliberately separate from program eligibility. Neither
 * ZIP nor assessor property attributes disclose a household's actual income. */
export function householdIncomeScreening(zip: string, town: string, householdSize?: number) {
  const reference = incomeReference(zip, town, householdSize);
  const zipScreening = incomeZipScreening(zip, town);
  return {
    householdSize: householdSize ?? null,
    qualification: "unconfirmed" as const,
    zipScreening,
    reference,
    reason:
      zipScreening.status !== "qualified"
        ? zipScreening.reason
        : reference.status === "missing_size"
          ? "Household size is not recorded. Property units are not the number of people living here."
          : reference.status === "unsupported_size"
            ? "The supplied reference covers household sizes from 1 to 8."
            : "A reference range is available. Actual household income and current program requirements still need verification.",
  };
}
export type HouseholdIncomeScreening = ReturnType<typeof householdIncomeScreening>;
