import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { assessorTown } from "@/lib/assessor";
import { getParcelAssessorRecord } from "@/lib/parcels.functions";
import type { ParcelProperties } from "@/lib/parcels";

export function useParcelAssessor(orgId: string, parcel: ParcelProperties) {
  const getRecord = useServerFn(getParcelAssessorRecord);
  const { objectId, key, townId } = parcel;
  return useQuery({
    queryKey: ["parcel-assessor", orgId, key, objectId],
    queryFn: ({ signal }) => getRecord({ data: { orgId, objectId, expectedKey: key! }, signal }),
    enabled: Boolean(assessorTown(townId) && key),
    staleTime: 60_000,
    retry: false,
  });
}
