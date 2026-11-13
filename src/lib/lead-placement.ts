const intakeSources = "(website,csv-import,pre-lead,inquiry,import)";

export function leadPlacementFilter(
  mode: "pipeline" | "inbox",
  inboxTab: "pending" | "archived" | "all" = "all",
  legacy = false,
) {
  if (mode === "pipeline") {
    return legacy
      ? `source.not.in.${intakeSources},status.not.in.(new,lost)`
      : "is_prelead.eq.false";
  }
  const intake = legacy ? `source.in.${intakeSources}` : "is_prelead.eq.true";
  if (inboxTab === "archived") return `and(${intake},status.eq.lost)`;
  if (inboxTab === "pending") return `and(${intake},status.${legacy ? "eq.new" : "neq.lost"})`;
  return legacy ? `and(${intake},status.in.(new,lost))` : intake;
}

export async function withLeadPlacement<
  T extends { error: { code?: string; message: string } | null },
>(run: (legacy: boolean) => PromiseLike<T>) {
  const result = await run(false);
  const error = result.error;
  return (error?.code === "42703" || error?.code === "PGRST204") &&
    error.message.includes("is_prelead")
    ? run(true)
    : result;
}
