/** Pipeline project value uses installation price, never savings or incentives. */
export function estimateLeadValue(payload: unknown): number | null {
  if (!payload || typeof payload !== "object") return null;
  const record = payload as Record<string, unknown>;
  let amount: unknown;
  if (record["method"] === "automatic-heating-screen-v1") {
    const optionId = record["selectedOptionId"] ?? record["recommendedOptionId"];
    const options = record["options"];
    const option = Array.isArray(options) ? options.find((o) => o?.id === optionId) : undefined;
    amount = option?.installedCost?.typical;
  } else {
    amount = (record["results"] as Record<string, unknown> | undefined)?.["installedPrice"];
  }
  return typeof amount === "number" &&
    Number.isFinite(amount) &&
    amount >= 0 &&
    amount <= 100_000_000
    ? Math.round(amount * 100) / 100
    : null;
}
