export type SalesAssignmentTarget = {
  address: string;
  leadId?: string;
  property?: { key: string; unit: string; address: string; snapshot: unknown };
};

export function canAssignPreLeadTo(
  actorRole: string | undefined,
  owner: {
    roleId: string;
    baseRole?: "admin" | "sales" | undefined;
    permissions?: readonly string[] | undefined;
  },
  self = false,
) {
  if (actorRole === "sales") return false;
  if (owner.roleId === "admin" || owner.roleId === "super_admin")
    return (
      actorRole === "super_admin" || (actorRole === "admin" && self && owner.roleId === "admin")
    );
  return owner.baseRole === "sales" && Boolean(owner.permissions?.includes("leads.edit"));
}

const compareAddress = new Intl.Collator("en", { numeric: true }).compare;

/** Stable, even distribution; a household always has one accountable owner. */
export function salesAssignmentPlan(targets: SalesAssignmentTarget[], owners: string[]) {
  const team = [...new Set(owners)];
  if (!team.length || team.length > 20) throw new Error("Choose 1–20 owners.");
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
  if (!unique.size || unique.size > 500) throw new Error("Select 1–500 households.");
  const households = [...unique.entries()].sort(
    ([a, x], [b, y]) => compareAddress(x.address, y.address) || a.localeCompare(b),
  );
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
