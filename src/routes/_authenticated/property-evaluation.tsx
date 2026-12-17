import {
  preLeadEstimateGenerationEnabled,
  preLeadEstimatePausedMessage,
} from "@/lib/prelead-estimates";
import { userErrorMessage } from "@/lib/user-error";
import { LoadingSpinner } from "@/components/ui/loading-spinner";
import { crmUuid } from "@/lib/validation";
import { useEffect, useRef, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { ArrowLeft, Search } from "lucide-react";
import { z } from "zod";
import { useWorkspace, StickyPageHeader } from "@/components/app/workspace";
import { AutomaticEvaluation } from "@/components/app/automatic-evaluation";
import { ParcelAssessor } from "@/components/app/parcel-assessor";
import { EvaluationActions } from "@/components/app/evaluation-actions";
import { PreLeadLoading } from "@/components/app/prelead-feedback";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  confirmEvaluationParcel,
  openPropertyEvaluation,
  type EvaluationContext,
} from "@/lib/property-evaluation.functions";
import { queryParcels } from "@/lib/parcels.functions";
import { searchLocation, singleParcelSelection, type ParcelFeature } from "@/lib/parcels";

const searchSchema = z.object({
  intake: crmUuid().optional().catch(undefined),
  household: crmUuid().optional().catch(undefined),
  inquiry: crmUuid().optional().catch(undefined),
  parcel: z.coerce.number().int().positive().optional().catch(undefined),
  key: z.string().min(1).max(250).optional().catch(undefined),
  from: z.enum(["properties", "inquiries", "evaluations", "assigned"]).optional().catch(undefined),
});

export const Route = createFileRoute("/_authenticated/property-evaluation")({
  validateSearch: (search) => searchSchema.parse(search),
  component: PropertyEvaluationPage,
});

function PropertyEvaluationPage() {
  const search = Route.useSearch();
  const [evaluationPhase, setEvaluationPhase] = useState<string | null>("Loading estimate...");
  const { activeOrg, hasPermission } = useWorkspace();
  const orgId = activeOrg.org_id;
  const canView = hasPermission("inbox.view") && hasPermission("proposals.view");
  const canGenerate =
    preLeadEstimateGenerationEnabled &&
    hasPermission("inbox.qualify") &&
    hasPermission("proposals.create");
  const open = useServerFn(openPropertyEvaluation);
  const locator = search.intake
    ? { kind: "intake" as const, id: search.intake }
    : search.household
      ? { kind: "household" as const, id: search.household }
      : search.inquiry
        ? { kind: "inquiry" as const, id: search.inquiry }
        : search.parcel && search.key
          ? { kind: "parcel" as const, objectId: search.parcel, key: search.key }
          : null;
  const query = useQuery({
    queryKey: ["property-evaluation", orgId, locator],
    queryFn: () => open({ data: { orgId, locator: locator! } }),
    enabled: canView && Boolean(locator),
    refetchOnWindowFocus: false,
    retry: false,
  });
  const client = useQueryClient();
  const updated = (patch?: Partial<EvaluationContext>) => {
    if (patch)
      client.setQueryData<EvaluationContext>(["property-evaluation", orgId, locator], (current) =>
        current ? { ...current, ...patch } : current,
      );
    void client.invalidateQueries({ queryKey: ["property-evaluations", orgId] });
  };
  const record = query.data;
  const returnView = search.from === "inquiries" ? "assigned" : (search.from ?? "evaluations");
  const returnLabel = {
    properties: "Property explorer",
    inquiries: "Households",
    assigned: "Households",
    evaluations: "Estimates",
  }[returnView];
  const returnRecord =
    search.from === "inquiries" ? (search.inquiry ?? record?.inquiry?.id) : undefined;
  const p = record?.parcel?.properties;
  const sourceRecords = (
    <>
      {record?.inquiry && (
        <section className="space-y-2 rounded-xl border bg-card p-4">
          <h2 className="font-semibold">Incoming inquiry</h2>
          <p className="text-sm font-medium">{record.inquiry.name}</p>
          <p className="text-sm text-muted-foreground">
            {record.inquiry.address || "Address needed"}
          </p>
          {record.inquiry.email && <p className="break-words text-sm">{record.inquiry.email}</p>}
          {record.inquiry.phone && <p className="text-sm">{record.inquiry.phone}</p>}
          {record.inquiry.notes && (
            <details className="text-sm">
              <summary className="cursor-pointer font-medium">Inquiry notes</summary>
              <p className="mt-2 whitespace-pre-wrap break-words">{record.inquiry.notes}</p>
            </details>
          )}
        </section>
      )}
      {p && (
        <details className="rounded-xl border bg-card p-4">
          <summary className="cursor-pointer text-sm font-semibold">
            Assessor details & source record
          </summary>
          <div className="mt-3">
            <ParcelAssessor orgId={orgId} parcel={p} />
          </div>
        </details>
      )}
    </>
  );
  const parcelMatch = canGenerate && record?.inquiry && record.id && !record.householdId && (
    <ParcelMatch
      key={record.id}
      orgId={orgId}
      id={record.id}
      address={record.inquiry.address}
      current={record.parcel}
      onSelect={(parcel) => updated({ parcel })}
    />
  );

  useEffect(() => {
    if (record && !record.parcel) setEvaluationPhase(null);
  }, [record]);
  return (
    <div className="mx-auto max-w-screen-2xl space-y-5 px-4 py-5 sm:px-7">
      <StickyPageHeader className="flex flex-wrap items-center justify-between gap-3 rounded-xl border p-4">
        <Button asChild size="sm" variant="ghost" className="-ml-2 min-h-11">
          <Link
            to="/inbox"
            search={{ view: returnView, ...(returnRecord ? { record: returnRecord } : {}) }}
          >
            <ArrowLeft className="size-4" aria-hidden="true" /> {returnLabel}
          </Link>
        </Button>
        <div>
          <p className="text-xs font-semibold uppercase tracking-widest text-muted-foreground">
            Property estimation · preliminary
          </p>
          <h1 className="mt-1 break-words text-2xl font-semibold tracking-tight sm:text-3xl">
            {p?.address ||
              record?.inquiry?.address ||
              record?.inquiry?.name ||
              "Estimate a property"}
          </h1>
          {p && (
            <p className="mt-1 text-sm text-muted-foreground">
              {p.town}, MA {p.zip}
            </p>
          )}
        </div>
        {record && !evaluationPhase && !record.unavailable && (record.householdId || record.id) && (
          <EvaluationActions
            key={record.householdId ?? record.id}
            orgId={orgId}
            id={(record.householdId ?? record.id)!}
            kind={record.householdId ? "household" : "intake"}
            recordedOwner={p?.owner ?? ""}
          />
        )}
      </StickyPageHeader>
      {canView && !preLeadEstimateGenerationEnabled && (
        <p role="status" className="rounded-xl border bg-card p-4 text-sm text-muted-foreground">
          {preLeadEstimatePausedMessage}
        </p>
      )}
      {!canView ? (
        <p>You do not have permission to view property estimates.</p>
      ) : !locator ? (
        <section className="space-y-3 rounded-xl border bg-card p-4">
          <p className="text-sm text-muted-foreground">
            Open a household in Property Explorer or Households, or reopen a saved estimate.
          </p>
          <div className="flex flex-wrap gap-2">
            <Button asChild className="min-h-11">
              <Link to="/inbox" search={{ view: "properties" }}>
                Find a property
              </Link>
            </Button>
            <Button asChild variant="outline" className="min-h-11">
              <Link to="/inbox" search={{ view: "evaluations" }}>
                Saved estimates
              </Link>
            </Button>
          </div>
        </section>
      ) : query.isPending || (query.isFetching && query.isError) ? (
        <PreLeadLoading
          title="Opening property estimate…"
          paused={query.fetchStatus === "paused"}
        />
      ) : query.isError ? (
        <div role="alert" className="space-y-3 rounded-xl border bg-card p-5">
          <p>
            {userErrorMessage(query.error, "We couldn’t load the property evaluation. Try again.")}
          </p>
          <Button variant="outline" size="sm" onClick={() => void query.refetch()}>
            Try again
          </Button>
        </div>
      ) : record?.unavailable ? (
        <p role="status" className="rounded-xl border bg-card p-5">
          Apply migration 0017 to start or reopen pending property estimates.
        </p>
      ) : record ? (
        <>
          {record.parcel && evaluationPhase && (
            <div role="status" className="flex min-h-96 items-center justify-center gap-3">
              <LoadingSpinner className="size-6" />
              <p>{evaluationPhase}</p>
            </div>
          )}
          <div className={record.parcel && evaluationPhase ? "hidden" : undefined}>
            {record.parcel ? (
              <AutomaticEvaluation
                key={`${orgId}:${record.id ?? record.householdId}:${p?.key}`}
                orgId={orgId}
                parcel={record.parcel}
                canGenerate={canGenerate}
                {...(record.id ? { intakeId: record.id } : {})}
                {...(record.householdId ? { householdId: record.householdId } : {})}
                onPhase={setEvaluationPhase}
                onSaved={(householdId) => updated({ householdId })}
                parcelMatch={parcelMatch}
                sourceRecords={sourceRecords}
              />
            ) : (
              <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1.85fr)_minmax(280px,1fr)]">
                <section
                  className="min-w-0 space-y-4 rounded-2xl border bg-card p-4 sm:p-6"
                  aria-label="Heating estimate"
                >
                  {parcelMatch}
                  {!canGenerate && preLeadEstimateGenerationEnabled && (
                    <p className="text-sm text-muted-foreground">
                      This estimate is waiting for a confirmed parcel.
                    </p>
                  )}
                </section>
                {record.inquiry && (
                  <aside className="min-w-0" aria-label="Inquiry record">
                    {sourceRecords}
                  </aside>
                )}
              </div>
            )}
          </div>
        </>
      ) : null}
    </div>
  );
}

function ParcelMatch({
  orgId,
  id,
  address,
  current,
  onSelect,
}: {
  orgId: string;
  id: string;
  address: string | null;
  current: ParcelFeature | null;
  onSelect: (parcel: ParcelFeature) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(address ?? "");
  const [submitted, setSubmitted] = useState(searchLocation(address ?? "") ? address! : "");
  const location = searchLocation(submitted);
  const find = useServerFn(queryParcels);
  const confirm = useServerFn(confirmEvaluationParcel);
  const matches = useQuery({
    queryKey: ["evaluation-parcels", orgId, submitted],
    queryFn: ({ signal }) =>
      find({
        data: {
          orgId,
          query: {
            mode: "search",
            town: location!.town,
            term: submitted,
            field: "address",
            category: "all",
          },
        },
        signal,
      }),
    enabled: Boolean(location && (!current || editing)),
    retry: false,
  });
  const attach = useMutation({
    mutationFn: (feature: ParcelFeature) =>
      confirm({
        data: {
          orgId,
          id,
          objectId: feature.properties.objectId,
          key: feature.properties.key!,
          previousKey: current?.properties.key ?? null,
        },
      }),
    onSuccess: (parcel) => {
      setEditing(false);
      onSelect(parcel);
    },
  });
  const attemptedMatch = useRef(false);
  const attachParcel = attach.mutate;
  useEffect(() => {
    if (current || editing || attemptedMatch.current || !matches.data) return;
    const match = singleParcelSelection(
      matches.data,
      matches.data.collection.features,
      "search",
      "all",
    );
    if (match?.properties.category === "residential") {
      attemptedMatch.current = true;
      attachParcel(match);
    }
  }, [current, editing, matches.data, attachParcel]);
  if (current && !editing) {
    return (
      <Button variant="outline" size="sm" onClick={() => setEditing(true)}>
        Change matched parcel
      </Button>
    );
  }
  const candidates =
    matches.data?.collection.features.filter(
      (feature) => feature.properties.key && feature.properties.category === "residential",
    ) ?? [];
  return (
    <div className="space-y-3">
      <h2 className="font-semibold">Confirm the household’s parcel</h2>
      <form
        className="space-y-2"
        onSubmit={(event) => {
          event.preventDefault();
          const term = value.trim();
          if (term === submitted) void matches.refetch();
          else setSubmitted(term);
        }}
      >
        <Label htmlFor="evaluation-address">Street address and town</Label>
        <div className="flex gap-2">
          <Input
            id="evaluation-address"
            value={value}
            onChange={(event) => setValue(event.target.value)}
            placeholder="47 Cidalia Dr, Lowell"
            maxLength={160}
            required
          />
          <Button
            type="submit"
            disabled={!searchLocation(value) || attach.isPending}
            aria-label="Find matching parcels"
          >
            <Search className="size-4" />
          </Button>
        </div>
      </form>
      {matches.isFetching && (
        <p role="status" className="text-sm text-muted-foreground">
          Finding parcels…
        </p>
      )}
      {matches.isError && (
        <p role="alert" className="text-sm text-destructive">
          {userErrorMessage(matches.error, "We couldn’t find matching leads. Try again.")}
        </p>
      )}
      {matches.isSuccess && candidates.length === 0 && (
        <p className="text-sm text-muted-foreground">
          No residential assessment found. Check the street address and town.
        </p>
      )}
      {matches.isSuccess && candidates.length > 0 && (
        <ul className="max-h-64 divide-y overflow-y-auto rounded-lg border">
          {candidates.map((parcel) => (
            <li key={parcel.properties.objectId}>
              <button
                type="button"
                className="w-full px-3 py-2 text-left hover:bg-muted"
                disabled={attach.isPending}
                onClick={() => attach.mutate(parcel)}
              >
                <span className="block text-sm font-medium">{parcel.properties.address}</span>
                <span className="text-xs text-muted-foreground">
                  {parcel.properties.town} · {parcel.properties.propertyId} ·{" "}
                  {parcel.properties.useDescription}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {attach.isPending && (
        <p role="status" className="text-sm">
          Confirming parcel…
        </p>
      )}
      {attach.isError && (
        <p role="alert" className="text-sm text-destructive">
          {userErrorMessage(
            attach.error,
            "We couldn’t link this lead. Check your selection and try again.",
          )}
        </p>
      )}
    </div>
  );
}
