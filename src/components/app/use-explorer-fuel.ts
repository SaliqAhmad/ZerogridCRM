import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { assessorTown } from "@/lib/assessor";
import { checkParcelFuels, listParcelFuels } from "@/lib/parcel-fuel.functions";
import type { ParcelFeature } from "@/lib/parcels";
import { combineParcelFuels, type FuelObservation, type ParcelFuel } from "@/lib/parcel-fuel";

export function useExplorerFuel(orgId: string, features: ParcelFeature[], enabled: boolean) {
  const list = useServerFn(listParcelFuels);
  const check = useServerFn(checkParcelFuels);
  const client = useQueryClient();
  const keys = [
    ...new Set(features.flatMap(({ properties }) => (properties.key ? [properties.key] : []))),
  ].sort();
  const queryKey = ["explorer-fuel", orgId, keys] as const;
  const query = useQuery({
    enabled: enabled && keys.length > 0,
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
  const rows = useMemo(
    () => new Map(query.data?.rows.map((row) => [row.parcel_key, row])),
    [query.data],
  );
  const byFootprint = useMemo(() => {
    const values = new Map<string, ParcelFuel[]>();
    for (const { properties } of features) {
      const key = properties.footprint;
      if (!values.has(key)) values.set(key, []);
      values.get(key)!.push((properties.key && rows.get(properties.key)?.fuel) || "unknown");
    }
    return Object.fromEntries([...values].map(([key, fuels]) => [key, combineParcelFuels(fuels)]));
  }, [features, rows]);
  const candidates = [
    ...new Map(
      features.flatMap(({ properties: p }) => {
        if (!p.key || p.category !== "residential" || !assessorTown(p.townId)) return [];
        const row = rows.get(p.key);
        const ttl = row?.fuel === "unknown" ? 1 : 30;
        return !row || Date.now() - Date.parse(row.checked_at) >= ttl * 86_400_000
          ? [[p.key, { key: p.key, objectId: p.objectId }] as const]
          : [];
      }),
    ).values(),
  ];
  const abort = useRef<AbortController | null>(null);
  const [progress, setProgress] = useState({ checked: 0, total: 0, unavailable: 0 });
  const [attempted, setAttempted] = useState(new Set<string>());
  const available = candidates.filter(({ key }) => !attempted.has(key));
  useEffect(() => () => abort.current?.abort(), []);
  const mutation = useMutation({
    onSettled: () => {
      void client.invalidateQueries({ queryKey: ["town-map-fuel", orgId] });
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
          client.setQueryData<{ rows: FuelObservation[]; unavailable: boolean }>(
            queryKey,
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
    query,
    rows,
    byFootprint,
    available: available.length,
    progress,
    mutation,
    stop: () => abort.current?.abort(),
    retryUnchecked: () => setAttempted(new Set()),
  };
}
