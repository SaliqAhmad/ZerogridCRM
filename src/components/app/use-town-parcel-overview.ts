import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { getTownParcelPage, getTownParcelSnapshot } from "@/lib/parcels.functions";
import type { ParcelCollection, ParcelFeature } from "@/lib/parcels";
import {
  readTownSnapshotPages,
  townSnapshotNetworkOptions,
} from "@/lib/parcel-town-snapshot-download";

export function useTownParcelOverview(orgId: string, townId: number | null) {
  const getSnapshot = useServerFn(getTownParcelSnapshot);
  const getLivePage = useServerFn(getTownParcelPage);
  const [progress, setProgress] = useState<{ town: number; read: number; total?: number } | null>(
    null,
  );
  const query = useQuery({
    queryKey: ["parcel-town-overview", orgId, townId],
    enabled: townId !== null,
    staleTime: 10 * 60_000,
    gcTime: 10 * 60_000,
    retry: false,
    structuralSharing: false,
    queryFn: async ({ signal }): Promise<ParcelCollection> => {
      if (townId === null) throw new Error("Choose a town first.");
      setProgress({ town: townId, read: 0 });
      const snapshot = await getSnapshot({ data: { orgId, townId, wholeTown: true }, signal });
      const records = new Map<number, ParcelFeature>();
      const network = townSnapshotNetworkOptions();
      const batchSize = network.prefetch ? 10 : network.batchSize;
      const append = (features: ParcelFeature[]) => {
        signal.throwIfAborted();
        for (const feature of features) {
          if (feature.properties.townId !== townId)
            throw new Error("The property data does not match this town.");
          records.set(feature.properties.objectId, feature);
        }
        setProgress({
          town: townId,
          read: records.size,
          ...(snapshot ? { total: snapshot.recordCount } : {}),
        });
      };
      if (snapshot) {
        let nextFile = 0;
        let stopped = false;
        const readFile = (offset: number) => {
          const fileSignal =
            typeof AbortSignal.any === "function"
              ? AbortSignal.any([signal, AbortSignal.timeout(25_000)])
              : signal;
          return readTownSnapshotPages(snapshot, offset, fileSignal, 1, false);
        };
        const loadFile = async () => {
          while (!stopped && nextFile < snapshot.urls.length) {
            signal.throwIfAborted();
            const offset = nextFile++;
            const page = await readFile(offset).catch((error: unknown) => {
              if (stopped || signal.aborted) throw error;
              return readFile(offset);
            });
            if (!stopped) append(page.features);
          }
        };
        try {
          await Promise.all(
            Array.from({ length: Math.min(batchSize, snapshot.urls.length) }, loadFile),
          );
        } catch (error) {
          stopped = true;
          throw error;
        }
        if (records.size !== snapshot.recordCount)
          throw new Error("The saved town map is incomplete.");
      } else {
        let cursor: number | null = 0;
        while (cursor !== null) {
          signal.throwIfAborted();
          const page: { features: ParcelFeature[]; next: number | null } = await getLivePage({
            data: { orgId, townId, after: cursor },
            signal,
          });
          if (page.next !== null && page.next <= cursor)
            throw new Error("Town parcel loading could not continue.");
          append(page.features);
          cursor = page.next;
        }
      }
      return {
        type: "FeatureCollection",
        features: [...records.values()].sort(
          (a, b) => a.properties.objectId - b.properties.objectId,
        ),
      };
    },
  });
  return { ...query, progress: progress?.town === townId ? progress : null };
}
