export type SalesAssignmentTarget = {
  address: string;
  leadId?: string;
  property?: { key: string; unit: string; address: string; snapshot: unknown };
};

/** Stable, even distribution; a household always has one accountable owner. */
export function salesAssignmentPlan(targets: SalesAssignmentTarget[], owners: string[]) {
  const team = [...new Set(owners)];
  if (!team.length || team.length > 20) throw new Error("Choose 1–20 salespeople.");
  const unique = new Map<string, SalesAssignmentTarget>();
  for (const target of targets) {
    const identity = target.leadId
      ? `lead:${target.leadId}`
      : target.property
        ? `property:${target.property.key}:${target.property.unit}`
        : "";
    if (!identity) throw new Error("Household identity is missing.");
    unique.set(identity, target);
  }
  const households = [...unique.entries()].sort(
    ([a, x], [b, y]) =>
      x.address.localeCompare(y.address, "en", { numeric: true }) || a.localeCompare(b),
  );
  if (!households.length || households.length > 500) throw new Error("Select 1–500 households.");
  const groups: {
    owner: string;
    leadIds: string[];
    properties: NonNullable<SalesAssignmentTarget["property"]>[];
  }[] = [];
  households.forEach(([, target], index) => {
    const owner = team[index % team.length]!;
    let group = groups.find(
      (item) => item.owner === owner && item.leadIds.length + item.properties.length < 100,
    );
    if (!group) {
      group = { owner, leadIds: [], properties: [] };
      groups.push(group);
    }
    if (target.leadId) group.leadIds.push(target.leadId);
    else group.properties.push(target.property!);
  });
  return { count: households.length, groups };
}
