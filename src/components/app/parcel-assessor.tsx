import { LoadingSpinner } from "@/components/ui/loading-spinner";
import { ExternalLink } from "lucide-react";
import { assessorTown, type AssessorSection } from "@/lib/assessor";
import type { ParcelProperties } from "@/lib/parcels";
import { useParcelAssessor } from "./use-parcel-assessor";
import { useEffect } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { syncPropertyCardFuel, syncTownMapFuel } from "@/lib/property-card-fuel-cache";

const messages = {
  unmatched: "No assessor card could be confirmed for this assessment.",
  ambiguous: "Multiple assessor cards matched. Use the official search to verify the record.",
  unavailable: "The assessor site is temporarily unavailable.",
};

export function ParcelAssessor({ orgId, parcel }: { orgId: string; parcel: ParcelProperties }) {
  const query = useParcelAssessor(orgId, parcel);
  return <ParcelAssessorDetails orgId={orgId} parcel={parcel} query={query} />;
}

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

export function ParcelAssessorDetails({
  orgId,
  parcel,
  query,
}: {
  orgId: string;
  parcel: ParcelProperties;
  query: ReturnType<typeof useParcelAssessor>;
}) {
  const town = assessorTown(parcel.townId);
  useSyncAssessorFuel(orgId, parcel.townId, query.data);
  if (!town) return null;

  const result = query.data;
  const record = result?.status === "found" ? result.record : undefined;
  const buildingCount = record?.sections
    .find((section) => section.title === "Parcel summary")
    ?.rows.find(([label]) => /^building count\s*:?$/i.test(label ?? ""))?.[1];
  const message = !parcel.key
    ? "This parcel has no complete assessment identifier."
    : query.isError
      ? "Assessor details could not be loaded."
      : !result
        ? parcel.savedAssessment || query.fetchStatus === "idle"
          ? "No verified municipal assessment is saved."
          : "Loading assessor details…"
        : result.status !== "found"
          ? messages[result.status]
          : undefined;

  return (
    <section className="space-y-3 rounded-xl border border-border p-4">
      <div>
        <h3 className="text-sm font-semibold">{town.name} assessor record</h3>
        <p className="mt-1 text-xs text-muted-foreground">
          Vision Government Solutions
          {record && ` · Retrieved ${new Date(record.retrievedAt).toLocaleDateString()}`}
        </p>
      </div>
      {message && (
        <p className="flex items-center gap-2 text-xs text-muted-foreground" role="status">
          {Boolean(parcel.key) && query.isFetching && <LoadingSpinner className="size-3" />}
          {query.fetchStatus === "paused" && query.isPending
            ? "Waiting for a connection…"
            : message}
        </p>
      )}
      {record && (
        <>
          <div className="flex flex-wrap items-center justify-between gap-1 text-xs">
            <h4 className="font-semibold">Heating equipment</h4>
            {buildingCount && (
              <span className="text-muted-foreground">Buildings: {buildingCount}</span>
            )}
          </div>
          {record.heating.length ? (
            record.heating.map((heating, index) => {
              const building = record.sections.find(
                (section) => section.title === heating.building,
              );
              const livingArea = building?.rows.find(([label]) =>
                /^living area\s*:?$/i.test(label ?? ""),
              )?.[1];
              const attributes = record.sections.find(
                (section) => section.title === `${heating.building} · Building Attributes`,
              );
              const cooling = attributes?.rows.find(([label]) =>
                /^ac type\s*:?$/i.test(label ?? ""),
              )?.[1];
              return (
                <div
                  className="space-y-2 rounded-lg bg-muted/50 p-3"
                  key={`${heating.building}-${index}`}
                >
                  <p className="text-xs font-medium">{heating.building}</p>
                  <dl className="grid grid-cols-2 gap-3 text-xs">
                    <div>
                      <dt className="text-muted-foreground">Heating fuel</dt>
                      <dd>{heating.fuel || "Not recorded"}</dd>
                    </div>
                    <div>
                      <dt className="text-muted-foreground">Heating type</dt>
                      <dd>{heating.type || "Not recorded"}</dd>
                    </div>
                    {livingArea && (
                      <div>
                        <dt className="text-muted-foreground">Living area</dt>
                        <dd>{livingArea} sq ft</dd>
                      </div>
                    )}
                    {cooling && (
                      <div>
                        <dt className="text-muted-foreground">Cooling type</dt>
                        <dd>{cooling}</dd>
                      </div>
                    )}
                  </dl>
                </div>
              );
            })
          ) : (
            <p className="text-xs text-muted-foreground">Heating fuel and type are not recorded.</p>
          )}
          <p className="text-xs text-muted-foreground">
            Assessor-reported building data. Confirm equipment before using it in an estimate.
          </p>
          <details className="space-y-3 border-t border-border pt-3">
            <summary className="cursor-pointer text-sm font-semibold">Full assessor record</summary>
            {record.sections.map((section, index) => (
              <RecordSection key={`${section.title}-${index}`} section={section} />
            ))}
            {record.media.length > 0 && (
              <div className="space-y-2">
                {record.media.map(({ label, url }, index) => (
                  <SourceLink key={`${url}-${index}`} href={url}>
                    {label}
                  </SourceLink>
                ))}
              </div>
            )}
          </details>
        </>
      )}
      <SourceLink href={record?.url ?? new URL("Search.aspx", town.url).href}>
        {record ? "Open official assessor card" : "Search the official assessor database"}
      </SourceLink>
    </section>
  );
}

function SourceLink({ href, children }: { href: string; children: string }) {
  return (
    <a
      className="flex w-fit items-center gap-1 text-xs font-medium underline underline-offset-2"
      href={href}
      target="_blank"
      rel="noreferrer"
    >
      {children}
      <ExternalLink className="size-3 shrink-0" aria-hidden="true" />
    </a>
  );
}

function RecordSection({ section }: { section: AssessorSection }) {
  const { title, headers, rows } = section;
  return (
    <details className="rounded-lg border border-border p-2.5">
      <summary className="cursor-pointer text-xs font-semibold">{title}</summary>
      <div className="mt-2 overflow-x-auto">
        <table className="w-full text-left text-xs">
          {headers.length > 0 && (
            <thead>
              <tr className="border-b border-border">
                {headers.map((label, index) => (
                  <th className="px-1.5 py-1" key={index} scope="col">
                    {label}
                  </th>
                ))}
              </tr>
            </thead>
          )}
          <tbody>
            {rows.map((row, index) => (
              <tr key={index} className="border-b border-border last:border-0">
                {row.map((value, col) => (
                  <td className="px-1.5 py-1 align-top" key={col}>
                    {value || "—"}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}
