import { createHash } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { getOrgProposalCatalog, getOrgProposalSettings } from "./proposals.server";
import { fetchParcels, requireParcelAccess } from "./parcels.server";
import { isOutdoor } from "./proposals/catalog";
import type { LineItem } from "./proposals/types";
import {
  calculateEstimate,
  estimateInputsSchema,
  incomeReference,
  unitKey,
  validateHousehold,
  ESTIMATE_METHOD,
  INCOME_VERSION,
  type EstimateInputs,
  type EstimatePayload,
} from "./household-estimates";

export function estimateSchemaUnavailable(error: { code?: string } | null) {
  return Boolean(error && ["42P01", "PGRST205", "PGRST202", "42883"].includes(error.code ?? ""));
}
export async function prepareEstimate(
  admin: SupabaseClient,
  input: { orgId: string; objectId: number; expectedKey: string; inputs: EstimateInputs },
) {
  const inputs = estimateInputsSchema.parse(input.inputs);
  const [source, settings, catalog] = await Promise.all([
    fetchParcels({ mode: "detail", objectId: input.objectId }),
    getOrgProposalSettings(admin, input.orgId, true),
    getOrgProposalCatalog(admin, input.orgId, true),
  ]);
  const property = source.collection.features[0];
  if (!property?.properties.key || property.properties.key !== input.expectedKey)
    throw new Error("The parcel identifier changed. Refresh and reselect the property.");
  validateHousehold(property.properties, inputs);
  if (
    !Number.isFinite(settings.marginPct) ||
    settings.marginPct < 0 ||
    settings.marginPct > 95 ||
    !Number.isFinite(settings.laborRate) ||
    settings.laborRate < 0
  )
    throw new Error("Organization pricing settings are invalid");
  const items: LineItem[] = inputs.items.map((i, index) => {
    const record =
      i.kind === "equipment"
        ? catalog.equipment.find((e) => e.id === i.refId)
        : catalog.addons.find((a) => a.id === i.refId);
    if (!record)
      throw new Error(
        "A selected catalog item was removed. Reload pricing and review the estimate.",
      );
    const cost =
      i.kind === "equipment" ? (catalog.costOverrides[i.refId] ?? record.cost) : record.cost;
    if (!Number.isFinite(cost) || cost < 0)
      throw new Error("A selected catalog item has invalid pricing");
    const base: LineItem = {
      uid: `estimate-${index}`,
      refId: record.id,
      kind: i.kind,
      name: "name" in record ? record.name : `${record.brand} ${record.model}`,
      qty: i.qty,
      laborHours: i.laborHours,
      unitCost: cost,
    };
    return "brand" in record
      ? { ...base, detail: record.description, btu: record.btu, outdoor: isOutdoor(record) }
      : base;
  });
  const pricing = { items, marginPct: settings.marginPct, laborRate: settings.laborRate };
  const payload: EstimatePayload = {
    method: ESTIMATE_METHOD,
    pricingVersion: createHash("sha256").update(JSON.stringify(pricing)).digest("hex"),
    incomeVersion: INCOME_VERSION,
    inputs,
    results: calculateEstimate(inputs, items, settings),
    reference: incomeReference(
      property.properties.zip,
      property.properties.town,
      inputs.householdSize,
    ),
    pricing,
    property,
    propertyRetrievedAt: source.retrievedAt,
  };
  return { payload, unit: unitKey(inputs.householdType, inputs.unit), property };
}
export async function requireEstimateAccess(
  client: SupabaseClient,
  userId: string,
  orgId: string,
  write = false,
) {
  await requireParcelAccess(
    client,
    userId,
    orgId,
    write,
    write ? "proposals.create" : "proposals.view",
  );
}
