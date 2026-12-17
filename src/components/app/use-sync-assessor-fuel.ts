import type { ParcelProperties } from "@/lib/parcels";
import type { useParcelAssessor } from "./use-parcel-assessor";
import { useEffect } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { syncPropertyCardFuel, syncTownMapFuel } from "@/lib/property-card-fuel-cache";

export function useSyncAssessorFuel(
  orgId: string,
  townId: ParcelProperties["townId"] | undefined,
  result: ReturnType<typeof useParcelAssessor>["data"],
) {
  const client = useQueryClient();
  useEffect(() => {
    const saved = result?.status === "found" ? result.savedFuel : undefined;
    if (!saved || saved.fuel === "unknown") return;
    syncPropertyCardFuel(client, orgId, [saved]);
    syncTownMapFuel(client, orgId, townId ?? null, [saved]);
    void client.invalidateQueries({ queryKey: ["explorer-fuel", orgId] });
  }, [result, client, orgId, townId]);
}
