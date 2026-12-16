import { normalizeParcelResponse, type ParcelFeature } from "./parcels.ts";
import { startupCoverage } from "./parcel-town-snapshot.ts";

export function decodeStartup(raw: unknown, town: number, version: string) {
  const file = raw as Record<string, unknown>;
  const rows = file["features"];
  if (
    file["town"] !== town ||
    file["version"] !== version ||
    JSON.stringify(file["bounds"]) !== JSON.stringify(startupCoverage(town)) ||
    !Array.isArray(rows) ||
    !rows.length ||
    rows.length !== file["count"]
  )
    throw Error("Invalid startup coverage.");
  const features: ParcelFeature[] = [];
  for (let i = 0; i < rows.length; i += 500) {
    const page = normalizeParcelResponse({
      type: "FeatureCollection",
      features: rows.slice(i, i + 500),
    });
    features.push(...page.collection.features);
  }
  if (
    features.some((f) => f.properties.townId !== town) ||
    new Set(features.map((f) => f.properties.objectId)).size !== rows.length
  )
    throw Error("Incomplete startup assessments.");
  return features;
}
