import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { assessorTown } from "@/lib/assessor";
import {
  checkParcelFuels,
  listParcelFuels,
  listTownParcelFuels,
} from "@/lib/parcel-fuel.functions";
import type { ParcelFeature } from "@/lib/parcels";
import { combineParcelFuels, type FuelObservation, type ParcelFuel } from "@/lib/parcel-fuel";
import { syncPropertyCardFuel } from "@/lib/property-card-fuel-cache";

const noFuelByFootprint: Record<string, ParcelFuel> = {};

export function useExplorerFuel(
  orgId: string,
  townId: number | null,
  features: ParcelFeature[],
  neighborhood: ParcelFeature[],
  enabled: boolean,
  selectedKey: string | null | undefined,
) {
  const list = useServerFn(listParcelFuels);
  const listTown = useServerFn(listTownParcelFuels);
  const check = useServerFn(checkParcelFuels);
  const client = useQueryClient();
  const keys = useMemo(
    () =>
      [
        ...new Set([
          ...(selectedKey && !enabled ? [selectedKey] : []),
          ...(enabled
            ? features.flatMap(({ properties }) =>
                properties.townId !== townId && properties.key ? [properties.key] : [],
              )
            : []),
        ]),
      ].sort(),
    [enabled, features, selectedKey, townId],
  );
  const queryKey = ["explorer-fuel", orgId, townId, keys] as const;
  const townQueryKey = ["town-map-fuel", orgId, townId] as const;
  const townFuel = useQuery({
    queryKey: townQueryKey,
    enabled: enabled && townId !== null,
    queryFn: ({ signal }) => listTown({ data: { orgId, townId: townId! }, signal }),
    staleTime: 5 * 60_000,
    gcTime: 10 * 60_000,
    refetchOnWindowFocus: false,
    retry: false,
  });
  const query = useQuery({
    enabled: keys.length > 0,
    queryKey,
    queryFn: async ({ signal }) => {
      const pages = await Promise.all(
        Array.from({ length: Math.ceil(keys.length / 500) }, (_, index) =>
          list({ data: { orgId, keys: keys.slice(index * 500, (index + 1) * 500) }, signal }),
        ),
      );
      return {
        rows: pages.flatMap((page) => page.rows),
        unavailable: pages.some((page) => page.unavailable),
      };
    },
    staleTime: 60_000,
    retry: false,
  });
  const selectedFuelRequested = Boolean(selectedKey && keys.includes(selectedKey));
  const townRows = enabled ? townFuel.data?.rows : undefined;
  const rows = useMemo(
    () =>
      new Map(
        [...(townRows ?? []), ...(query.data?.rows ?? [])].map((row) => [
          row.parcel_key,
          row,
        ]),
      ),
    [townRows, query.data],
  );
  useEffect(() => {
    if (townFuel.data && !townFuel.data.unavailable)
      syncPropertyCardFuel(client, orgId, townFuel.data.rows);
  }, [client, orgId, townFuel.data]);
  const byFootprint = useMemo(() => {
    if (!enabled || !townFuel.data || townFuel.data.unavailable) return noFuelByFootprint;
    const values = new Map<string, ParcelFuel[]>();
    for (const { properties } of features) {
      const key = properties.footprint;
      if (!values.has(key)) values.set(key, []);
      values.get(key)!.push((properties.key && rows.get(properties.key)?.fuel) || "unknown");
    }
    return Object.fromEntries([...values].map(([key, fuels]) => [key, combineParcelFuels(fuels)]));
  }, [enabled, features, rows, townFuel.data]);
  const candidates = useMemo(
    () =>
      enabled
        ? [
            ...new Map(
              neighborhood.flatMap(({ properties: p }) => {
                if (!p.key || p.category !== "residential" || !assessorTown(p.townId)) return [];
                const row = rows.get(p.key);
                const ttl = row?.fuel === "unknown" ? 1 : 30;
                return !row || Date.now() - Date.parse(row.checked_at) >= ttl * 86_400_000
                  ? [[p.key, { key: p.key, objectId: p.objectId }] as const]
                  : [];
              }),
            ).values(),
          ]
        : [],
    [enabled, neighborhood, rows],
  );
  const abort = useRef<AbortController | null>(null);
  const [progress, setProgress] = useState({ checked: 0, total: 0, unavailable: 0 });
  const [attempted, setAttempted] = useState(new Set<string>());
  const available = candidates.filter(({ key }) => !attempted.has(key));
  useEffect(() => () => abort.current?.abort(), []);
  const mutation = useMutation({
    onSettled: () => {
      void client.invalidateQueries({ queryKey: ["explorer-fuel", orgId] });
      void client.invalidateQueries({ queryKey: ["town-map-fuel", orgId] });
      void client.invalidateQueries({ queryKey: ["property-assignments", orgId, "town-map"] });
    },
    mutationFn: async () => {
      const parcels = available.slice(0, 40);
      const controller = new AbortController();
      abort.current = controller;
      let unavailable = 0;
      setProgress({ checked: 0, total: parcels.length, unavailable });
      try {
        for (let i = 0; i < parcels.length && !controller.signal.aborted; i += 4) {
          const batch = parcels.slice(i, i + 4);
          const result = await check({
            data: { orgId, parcels: batch },
            signal: controller.signal,
          });
          unavailable += result.unavailableCount;
          syncPropertyCardFuel(client, orgId, result.rows);
          client.setQueryData<{ rows: FuelObservation[]; unavailable: boolean }>(
            townQueryKey,
            (prior) => ({
              unavailable: false,
              rows: [
                ...new Map(
                  [...(prior?.rows ?? []), ...result.rows].map((row) => [row.parcel_key, row]),
                ).values(),
              ],
            }),
          );
          setAttempted((previous) => new Set([...previous, ...batch.map(({ key }) => key)]));
          setProgress({ checked: i + batch.length, total: parcels.length, unavailable });
        }
      } catch (error) {
        if (!controller.signal.aborted) throw error;
      } finally {
        abort.current = null;
      }
    },
  });
  return {
    rows,
    townFuel,
    selectedFuelPending: selectedFuelRequested && query.isFetching,
    selectedFuelUnavailable:
      selectedFuelRequested && (query.isError || Boolean(query.data?.unavailable)),
    query: {
      isFetching: townFuel.isFetching || query.isFetching,
      isError: townFuel.isError || query.isError,
      data: townFuel.data && {
        unavailable: townFuel.data.unavailable || Boolean(query.data?.unavailable),
      },
      refetch: () => Promise.all([townFuel.refetch(), ...(keys.length ? [query.refetch()] : [])]),
    },
    byFootprint,
    available: available.length,
    progress,
    mutation,
    stop: () => abort.current?.abort(),
    retryUnchecked: () => setAttempted(new Set()),
  };
}
