import { createHash } from "node:crypto";
import { getSupabaseAdmin } from "@/integrations/supabase/client.server";
import { fetchStreetForAssignment, fetchStreetForParcel } from "./parcels.server";
import { householdAssignmentEligibility } from "./properties/household";
import type { SalesAssignmentTarget } from "./sales-assignment";

export type StreetRequest = { residentialOnly?: boolean | undefined } & (
  | { town: string; street: string; magicKey?: string | undefined }
  | { objectId: number; expectedFootprint: string }
);
export async function loadStreetAssignment(orgId: string, request: StreetRequest, confirm = false) {
  const signal = AbortSignal.timeout(25_000);
  const result =
    "objectId" in request
      ? await fetchStreetForParcel(request.objectId, request.expectedFootprint, signal)
      : await fetchStreetForAssignment(request.street, request.town, signal);
  if (result.truncated)
    throw new Error(
      "The street result is incomplete. Narrow the search or assign selected households instead.",
    );
  const parcels = [
    ...new Map(
      result.collection.features
        .filter(
          ({ properties }) =>
            (!request.residentialOnly || properties.category === "residential") &&
            householdAssignmentEligibility(properties) &&
            properties.key,
        )
        .map((feature) => [feature.properties.key, feature]),
    ).values(),
  ];
  if (parcels.length > 500)
    throw new Error("This street exceeds 500 properties. Assign smaller selections instead.");
  const keys = [...new Set(parcels.map((p) => p.properties.key!))];
  const { data, error } = keys.length
    ? await getSupabaseAdmin()
        .rpc("crm_sales_assignment_matches", { p_org: orgId, p_keys: keys })
        .abortSignal(signal)
    : { data: [], error: null };
  signal.throwIfAborted();
  if (error?.code === "PGRST202")
    throw new Error("Apply migration 0030 to enable street and team assignment.");
  if (error) throw new Error("Could not check existing street assignments.");
  const matches = (data ?? []) as {
    key: string;
    unit: string;
    id: string;
    is_prelead: boolean;
    assigned_to: string | null;
    status: string;
  }[];
  const targets: (SalesAssignmentTarget & { owner: string | null; unit: string })[] = [];
  let unitReview = 0,
    converted = 0,
    ambiguous = 0,
    archived = 0;
  for (const parcel of parcels) {
    const property = parcel.properties;
    const rows = matches.filter((row) => row.key === property.key);
    const units =
      householdAssignmentEligibility(property) === "unit"
        ? [...new Set(rows.filter((r) => r.unit.startsWith("unit:")).map((r) => r.unit))]
        : ["single"];
    if (!units.length) {
      unitReview++;
      continue;
    }
    for (const unit of units) {
      const linked = rows.filter((row) => row.unit === unit);
      if (linked.length > 1) {
        ambiguous++;
        continue;
      }
      const existing = linked[0];
      if (existing?.status === "lost") {
        archived++;
        continue;
      }
      if (existing && !existing.is_prelead) {
        converted++;
        continue;
      }
      targets.push(
        existing
          ? { leadId: existing.id, address: property.address, owner: existing.assigned_to, unit }
          : {
              address: property.address,
              owner: null,
              unit,
              property: { key: property.key!, unit, address: property.address, snapshot: parcel },
            },
      );
    }
  }
  if (targets.length > 500)
    throw new Error("This street has more than 500 households. Assign smaller selections instead.");
  if (confirm && "snapshots" in result) {
    const pending = targets.flatMap((t) => (t.property ? [t.property] : []));
    const byKey = new Map(parcels.map((p) => [p.properties.key, p.properties.objectId]));
    const snapshots = await result.snapshots(new Set(pending.map((p) => byKey.get(p.key)!)));
    for (const property of pending) {
      const parcel = snapshots.get(byKey.get(property.key)!);
      if (
        !parcel ||
        parcel.properties.key !== property.key ||
        householdAssignmentEligibility(parcel.properties) !== "household"
      )
        throw new Error("Street records changed. Refresh the preview before assigning.");
      property.snapshot = parcel;
    }
  }
  const fingerprint = createHash("sha256")
    .update(
      JSON.stringify(targets.map((t) => [t.leadId ?? t.property?.key, t.unit, t.owner]).sort()),
    )
    .digest("hex");
  return {
    label: result.label,
    fingerprint,
    targets,
    unitReview,
    converted,
    ambiguous,
    archived,
    assigned: targets.filter((t) => t.owner).length,
  };
}
