import type { QueryClient } from "@tanstack/react-query";
import type { FuelObservation } from "./parcel-fuel";
import type { PropertyCardPage } from "./parcels";

export function propertyCardFuelObservations(
  page: PropertyCardPage | undefined,
): FuelObservation[] {
  return (
    page?.cards.flatMap(
      ({ properties, fuel, fuelCheckedAt, fuelSourceUrl, heatingType, heatingCheckedAt }) =>
        properties.key && (fuelCheckedAt || heatingCheckedAt)
          ? [
              {
                parcel_key: properties.key,
                fuel: fuel ?? "unknown",
                checked_at: fuelCheckedAt ?? heatingCheckedAt!,
                source_url: fuelSourceUrl ?? null,
                ...(heatingCheckedAt
                  ? { heating_type: heatingType ?? null, heating_checked_at: heatingCheckedAt }
                  : {}),
              },
            ]
          : [],
    ) ?? []
  );
}

export function applyPropertyCardFuel(
  page: PropertyCardPage,
  known: ReadonlyMap<string, FuelObservation>,
): PropertyCardPage {
  let changed = false;
  const cards = page.cards.map((card) => {
    const updated = known.get(card.properties.key ?? "");
    if (!updated) return card;
    const newerFuel =
      updated.fuel !== "unknown" &&
      (!card.fuelCheckedAt || Date.parse(card.fuelCheckedAt) < Date.parse(updated.checked_at));
    const newerHeating =
      updated.heating_checked_at &&
      (updated.heating_type || !card.heatingType) &&
      (!card.heatingCheckedAt ||
        Date.parse(card.heatingCheckedAt) < Date.parse(updated.heating_checked_at));
    if (!newerFuel && !newerHeating) return card;
    changed = true;
    return {
      ...card,
      ...(newerFuel
        ? {
            fuel: updated.fuel,
            fuelCheckedAt: updated.checked_at,
            fuelSourceUrl: updated.source_url,
          }
        : {}),
      ...(newerHeating
        ? {
            heatingType: updated.heating_type ?? null,
            heatingCheckedAt: updated.heating_checked_at,
          }
        : {}),
    };
  });
  return changed ? { ...page, cards } : page;
}

export function syncTownMapFuel(
  client: QueryClient,
  orgId: string,
  townId: number | null,
  observations: readonly FuelObservation[],
) {
  if (!observations.length || townId === null) return;
  const key = ["town-map-fuel", orgId, townId];
  const prior = client.getQueryData<{ rows: FuelObservation[]; unavailable: boolean }>(key);
  if (!prior || prior.unavailable) return;
  const rows = new Map(prior.rows.map((row) => [row.parcel_key, row]));
  let changed = false;
  for (const row of observations) {
    if (row.fuel === "unknown") continue;
    const current = rows.get(row.parcel_key);
    if (
      !current ||
      current.fuel === "unknown" ||
      Date.parse(current.checked_at) < Date.parse(row.checked_at)
    ) {
      rows.set(row.parcel_key, row);
      changed = true;
    }
  }
  if (changed)
    client.setQueryData(
      key,
      { ...prior, rows: [...rows.values()] },
      {
        updatedAt: client.getQueryState(key)!.dataUpdatedAt,
      },
    );
}

export function syncPropertyCardFuel(
  client: QueryClient,
  orgId: string,
  observations: readonly FuelObservation[],
) {
  const known = new Map(
    observations
      .filter(({ fuel, heating_checked_at }) => fuel !== "unknown" || heating_checked_at)
      .map((row) => [row.parcel_key, row]),
  );
  if (!known.size) return;
  for (const [key, page] of client.getQueriesData<PropertyCardPage>({
    queryKey: ["property-card-page", orgId],
  })) {
    if (!page) continue;
    const next = applyPropertyCardFuel(page, known);
    if (next !== page)
      client.setQueryData(key, next, { updatedAt: client.getQueryState(key)!.dataUpdatedAt });
  }
}
