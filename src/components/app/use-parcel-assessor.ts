import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { assessorTown } from "@/lib/assessor";
import { getParcelAssessorRecord } from "@/lib/parcels.functions";
import type { ParcelProperties } from "@/lib/parcels";

export function useParcelAssessor(
  orgId: string,
  parcel: ParcelProperties | undefined,
  liveLookup = true,
) {
  const getRecord = useServerFn(getParcelAssessorRecord);
  return useQuery({
    queryKey: ["parcel-assessor", orgId, parcel?.key, parcel?.objectId],
    queryFn: ({ signal }) =>
      getRecord({
        data: {
          orgId,
          objectId: parcel!.objectId,
          expectedKey: parcel!.key!,
          location:
            parcel!.townId && parcel!.address.trim() && parcel!.address.trim().length <= 160
              ? { townId: parcel!.townId, address: parcel!.address }
              : undefined,
        },
        signal,
      }),
    initialData: parcel?.savedAssessment?.municipal
      ? { status: "found", record: parcel.savedAssessment.municipal }
      : undefined,
    enabled: Boolean(
      liveLookup && parcel?.key && assessorTown(parcel.townId) && !parcel.savedAssessment,
    ),
    staleTime: 60_000,
    refetchOnWindowFocus: false,
    retry: false,
  });
}
