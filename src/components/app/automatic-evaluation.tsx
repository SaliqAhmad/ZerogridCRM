import { formatBusinessTimestamp } from "@/lib/crm-time";
import { preLeadEstimateGenerationEnabled } from "@/lib/prelead-estimates";
import { userErrorMessage } from "@/lib/user-error";
import { LoadingSpinner } from "@/components/ui/loading-spinner";
import { PropertyEstimateSummary } from "./property-estimate-summary";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { RotateCw, Sparkles, Wallet, TrendingUp, CircleHelp, CheckCircle2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  generateAutomaticEvaluation,
  getAutomaticEvaluationHistory,
  getAutomaticEvaluationBrand,
  selectEstimateOption,
} from "@/lib/automatic-evaluation.functions";

import { isManualEstimate, type SavedEvaluationVersion } from "@/lib/household-estimates";
import {
  effectivePropertyInputs,
  savedOptionId,
  type AutomaticPayload,
  type Range,
} from "@/lib/automatic-evaluation";
import type { ParcelFeature } from "@/lib/parcels";
import type { Settings } from "@/lib/proposals/types";
import { usd } from "@/lib/proposals/pricing";
import {
  loadEstimateHistory,
  requireSavedEstimateVersion,
  savedEstimateReady,
} from "@/lib/estimate-loading";

import { VersionOverview } from "./household-estimates";
import { IncomeQualification } from "./income-qualification";

function rangeLabel(range: Range | null, unit: "money" | "years" | "percent" = "money") {
  if (!range) return "Unavailable";
  if (unit === "money") return `${usd(range.low)}–${usd(range.high)}`;
  return `${Math.round(range.low * 10) / 10}–${Math.round(range.high * 10) / 10}${unit === "years" ? " years" : "%"}`;
}

export function AutomaticEvaluation({
  orgId,
  parcel,
  intakeId,
  householdId,
  canGenerate,
  onSaved,
  onPhase,
  parcelMatch,
  sourceRecords,
}: {
  orgId: string;
  parcel: ParcelFeature;
  intakeId?: string;
  householdId?: string;
  canGenerate: boolean;
  onSaved: (id: string) => void;
  onPhase?: (status: string | null) => void;
  parcelMatch: ReactNode;
  sourceRecords: ReactNode;
}) {
  const client = useQueryClient();
  const generateFn = useServerFn(generateAutomaticEvaluation);
  const historyFn = useServerFn(getAutomaticEvaluationHistory);
  const optionsFn = useServerFn(getAutomaticEvaluationBrand);
  const selectFn = useServerFn(selectEstimateOption);
  const [savedId, setSavedId] = useState(householdId);
  const [savedVersion, setSavedVersion] = useState<number>();
  const requiredVersion = useRef<{ householdId: string; version: number } | null>(null);
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState("");
  const [stage, setStage] = useState("Loading saved estimate...");
  const [editing, setEditing] = useState(false);
  const corrections = useRef<
    | {
        area?: number;
        fuel?: "Gas" | "Oil" | "Propane" | "Electricity";
        type?: string;
        source: string;
      }
    | undefined
  >(undefined);
  const started = useRef(false);
  const request = useRef<{ id: string; expected: number; recalculate: boolean } | null>(null);
  const history = useQuery({
    queryKey: ["household-estimates", orgId, "automatic-history", savedId, page],
    queryFn: ({ signal }) =>
      loadEstimateHistory(async (requestSignal) => {
        const result = await historyFn({
          data: { orgId, householdId: savedId!, page },
          signal: requestSignal,
        });
        const expected = requiredVersion.current;
        requireSavedEstimateVersion(
          result.latest.version,
          expected && expected.householdId === savedId ? expected.version : undefined,
        );
        return result;
      }, signal),
    enabled: Boolean(savedId),
    refetchOnWindowFocus: false,
    staleTime: 60_000,
    retry: false,
  });
  const options = useQuery({
    queryKey: ["evaluation-brand", orgId],
    queryFn: () => optionsFn({ data: { orgId } }),
    retry: false,
    staleTime: 60000,
  });
  const generate = useMutation({
    mutationFn: (recalculate: boolean) => {
      setStage("Generating and saving estimate...");
      if (!request.current || request.current.recalculate !== recalculate)
        request.current = {
          id: crypto.randomUUID(),
          expected: history.data?.latest.version ?? 0,
          recalculate,
          ...(corrections.current ? { overrides: corrections.current } : {}),
        };
      return generateFn({
        signal: AbortSignal.timeout(45000),
        data: {
          orgId,
          objectId: parcel.properties.objectId,
          expectedKey: parcel.properties.key!,
          ...(intakeId ? { intakeId } : {}),
          ...(savedId ? { householdId: savedId } : {}),
          requestId: request.current.id,
          expectedVersion: request.current.expected,
          recalculate,
          ...(corrections.current ? { overrides: corrections.current } : {}),
        },
      });
    },
    onSuccess: (result) => {
      setStage("Opening the saved estimate...");
      // Commit the confirmed identity before any read. A history failure must
      // never turn a successful save into a failed mutation or repeat creation.
      const historyKey = ["household-estimates", orgId, "automatic-history", result.householdId];
      requiredVersion.current = { householdId: result.householdId, version: result.version };
      // A read started before the save can return the previous version. Cancel
      // it before invalidating; subsequent queries use their own bounded read.
      void client.cancelQueries({ queryKey: historyKey });
      request.current = null;
      corrections.current = undefined;
      setSavedId(result.householdId);
      setSavedVersion(result.version);
      setSelected("");
      setPage(1);
      void Promise.all([
        client.invalidateQueries({ queryKey: historyKey }),
        client.invalidateQueries({
          queryKey: ["household-estimates", orgId],
          predicate: (query) => query.queryKey[2] !== "automatic-history",
        }),
        client.invalidateQueries({ queryKey: ["property-evaluations", orgId] }),
      ]);
      setEditing(false);
      onSaved(result.householdId);
    },
  });
  const startGeneration = generate.mutate;
  useEffect(() => {
    if (!started.current && !householdId && canGenerate) {
      started.current = true;
      startGeneration(false);
    }
  }, [householdId, canGenerate, startGeneration]);
  const latest = history.isError ? undefined : history.data?.latest;
  const ready = savedEstimateReady(latest?.version, savedVersion);
  const older = history.data?.versions.find((v) => v.id === selected);
  const effective =
    latest && !isManualEstimate(latest)
      ? effectivePropertyInputs(latest.payload as AutomaticPayload)
      : undefined;
  const choiceRequest = useRef<{ option: string; version: number; id: string } | null>(null);
  const saveChoice = useMutation({
    mutationFn: (review: { optionId?: string; householdSize?: number | null }) => {
      const optionId = JSON.stringify(review);
      if (
        !choiceRequest.current ||
        choiceRequest.current.option !== optionId ||
        choiceRequest.current.version !== latest!.version
      )
        choiceRequest.current = {
          option: optionId,
          version: latest!.version,
          id: crypto.randomUUID(),
        };
      return selectFn({
        data: {
          orgId,
          householdId: savedId!,
          ...review,
          expectedVersion: choiceRequest.current.version,
          requestId: choiceRequest.current.id,
        },
      });
    },
    onSuccess: async () => {
      choiceRequest.current = null;
      await client.invalidateQueries({ queryKey: ["household-estimates", orgId] });
      void client.invalidateQueries({ queryKey: ["property-evaluations", orgId] });
    },
  });
  const opening = Boolean(savedId) && !ready && !history.isError;
  const paused = generate.isPaused || (opening && history.fetchStatus === "paused");
  const pending = (generate.isPending && !generate.isPaused) || (opening && !paused);
  useEffect(() => {
    onPhase?.(
      generate.isError ||
        history.isError ||
        paused ||
        (!canGenerate && !savedId) ||
        (ready && !pending)
        ? null
        : stage,
    );
  }, [
    generate.isError,
    history.isError,
    ready,
    pending,
    paused,
    stage,
    onPhase,
    canGenerate,
    savedId,
  ]);
  if (pending || (!savedId && canGenerate && !generate.isError && !generate.isPaused))
    return (
      <div role="status" className="flex min-h-64 items-center justify-center gap-3">
        <LoadingSpinner className="size-5" />
        <p>{stage}</p>
      </div>
    );
  const summaryPayload =
    latest && ready && !isManualEstimate(latest) ? (latest.payload as AutomaticPayload) : null;
  return (
    <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1.85fr)_minmax(280px,1fr)]">
      <section
        className="order-2 min-w-0 space-y-5 rounded-2xl border bg-card p-4 sm:p-6 lg:order-none"
        aria-label="Heating estimate"
      >
        {parcelMatch}
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold">Your property estimate</h2>
            <p className="text-sm text-muted-foreground">
              Compare the system, budget and potential benefit. Figures remain preliminary.
            </p>
          </div>
          {latest && ready && canGenerate && (
            <Button
              size="sm"
              variant="outline"
              disabled={pending || history.isFetching}
              onClick={() => generate.mutate(true)}
            >
              <RotateCw className="size-4" /> Recalculate
            </Button>
          )}
        </div>
        {generate.isError && (
          <div role="alert" className="space-y-2 rounded-lg border border-destructive p-3">
            <p>
              {userErrorMessage(generate.error, "We couldn’t generate the evaluation. Try again.")}
            </p>
            <Button
              size="sm"
              variant="outline"
              onClick={() => generate.mutate(request.current?.recalculate ?? false)}
            >
              Retry save
            </Button>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                request.current = null;
                void history.refetch();
              }}
            >
              Refresh saved history
            </Button>
          </div>
        )}
        {history.isError && (
          <div role="alert" className="space-y-2 rounded-lg border border-destructive p-3">
            {savedVersion && (
              <p>
                Estimate v{savedVersion} was saved successfully. Its details could not be opened.
              </p>
            )}
            <p>
              {userErrorMessage(
                history.error,
                "We couldn’t load the evaluation history. Try again.",
              )}
            </p>
            <Button size="sm" variant="outline" onClick={() => void history.refetch()}>
              Retry opening saved estimate
            </Button>
          </div>
        )}
        {paused && (
          <p role="status" className="rounded-lg border p-4 text-sm">
            {savedId
              ? "You are offline. The saved estimate will open when your connection returns."
              : "You are offline. Estimate generation will resume when your connection returns."}
          </p>
        )}
        {preLeadEstimateGenerationEnabled && !canGenerate && !savedId && (
          <p>This property is waiting for a team member with estimate permission.</p>
        )}
        {latest && ready && (
          <>
            <p className="text-xs text-muted-foreground">
              Latest · v{latest.version} · {formatBusinessTimestamp(latest.created_at)} ·{" "}
              {latest.author}
            </p>
            {canGenerate && (
              <Button size="sm" variant="outline" onClick={() => setEditing(!editing)}>
                Update property information
              </Button>
            )}
            {editing && (
              <form
                className="space-y-3 rounded-xl border bg-muted/30 p-4"
                onSubmit={(event) => {
                  event.preventDefault();
                  const data = new FormData(event.currentTarget);
                  const area = String(data.get("area") ?? "").trim();
                  const fuel = String(data.get("fuel") ?? "").trim();
                  const type = String(data.get("type") ?? "").trim();
                  const recordedFuel =
                    effective?.fuel === "Natural Gas"
                      ? "Gas"
                      : effective?.fuel === "Fuel Oil"
                        ? "Oil"
                        : effective?.fuel;
                  const areaChanged = Boolean(area) && Number(area) !== effective?.area;
                  const fuelChanged = Boolean(fuel) && fuel !== recordedFuel;
                  const typeChanged = Boolean(type) && type !== effective?.type;
                  if (!areaChanged && !fuelChanged && !typeChanged) {
                    setEditing(false);
                    return;
                  }
                  corrections.current = {
                    ...(areaChanged ? { area: Number(area) } : {}),
                    ...(fuelChanged
                      ? { fuel: fuel as "Gas" | "Oil" | "Propane" | "Electricity" }
                      : {}),
                    ...(typeChanged ? { type } : {}),
                    source: String(data.get("source") ?? "").trim(),
                  };
                  request.current = null;
                  generate.mutate(true);
                }}
              >
                <h3 className="font-semibold">Property information in use</h3>
                <p className="text-sm text-muted-foreground">
                  Available values are filled automatically. Update only missing or inaccurate
                  details. Corrections preserve the source records and are saved in this estimate's
                  history.
                </p>
                {latest && !isManualEstimate(latest) && (
                  <p className="text-xs text-muted-foreground">
                    Area: {(latest.payload as AutomaticPayload).area?.source ?? "Missing"} ·
                    Heating:
                    {(latest.payload as AutomaticPayload).corrections?.source ??
                      "Assessor record, where available"}
                  </p>
                )}
                <label className="block text-sm">
                  Residential area (sq ft)
                  <input
                    className="mt-1 block h-10 w-full rounded border bg-background px-3"
                    name="area"
                    defaultValue={effective?.area ?? ""}
                    type="number"
                    min="1"
                    max="100000"
                  />
                </label>
                <label className="block text-sm">
                  Heating fuel
                  <select
                    className="mt-1 block h-10 w-full rounded border bg-background px-3"
                    name="fuel"
                    defaultValue={
                      effective?.fuel === "Natural Gas"
                        ? "Gas"
                        : effective?.fuel === "Fuel Oil"
                          ? "Oil"
                          : (effective?.fuel ?? "")
                    }
                  >
                    <option value="">Use recorded fuel</option>
                    {["Gas", "Oil", "Propane", "Electricity"].map((fuel) => (
                      <option key={fuel}>{fuel}</option>
                    ))}
                  </select>
                </label>
                <label className="block text-sm">
                  Heating type
                  <input
                    className="mt-1 block h-10 w-full rounded border bg-background px-3"
                    name="type"
                    defaultValue={effective?.type ?? ""}
                    maxLength={100}
                    placeholder="For example, Forced Air or Hot Water"
                  />
                </label>
                <label className="block text-sm">
                  Confirmation source
                  <input
                    className="mt-1 block h-10 w-full rounded border bg-background px-3"
                    name="source"
                    minLength={3}
                    maxLength={500}
                    required
                    placeholder="Site visit or household confirmation"
                  />
                </label>
                <Button type="submit">Save corrections & recalculate</Button>
                <Button type="button" variant="ghost" onClick={() => setEditing(false)}>
                  Cancel
                </Button>
              </form>
            )}
            <SavedEvaluation
              key={latest.id}
              version={latest}
              company={options.data?.company}
              showPropertySummary={false}
              onEdit={() => setEditing(true)}
              onSaveChoice={
                canGenerate
                  ? (id) => saveChoice.mutateAsync({ optionId: id }).then(() => undefined)
                  : undefined
              }
              onSaveHouseholdSize={
                canGenerate
                  ? (householdSize) =>
                      saveChoice.mutateAsync({ householdSize }).then(() => undefined)
                  : undefined
              }
            />
            {saveChoice.isError && (
              <p role="alert" className="text-sm text-destructive">
                {userErrorMessage(
                  saveChoice.error,
                  "We couldn’t save the evaluation choice. Try again.",
                )}
              </p>
            )}
            <details className="rounded-lg border p-3">
              <summary className="cursor-pointer font-medium">
                Estimate history ({history.data?.total})
              </summary>
              <label className="mt-3 block text-sm" htmlFor="automatic-evaluation-history">
                Compare a saved version with latest
              </label>
              <select
                id="automatic-evaluation-history"
                className="my-2 h-10 w-full rounded-md border bg-background px-2 text-sm"
                value={selected}
                onChange={(e) => setSelected(e.target.value)}
              >
                <option value="">Choose a version</option>
                {history.data?.versions
                  .filter((v) => v.id !== latest.id)
                  .map((v) => (
                    <option key={v.id} value={v.id}>
                      v{v.version} · {formatBusinessTimestamp(v.created_at)} ·{" "}
                      {isManualEstimate(v) ? "Manual" : "Automatic"}
                    </option>
                  ))}
              </select>
              {(history.data?.total ?? 0) > 5 && (
                <div className="flex justify-between">
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={page === 1 || history.isFetching}
                    onClick={() => setPage(page - 1)}
                  >
                    Previous
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={page * 5 >= history.data!.total || history.isFetching}
                    onClick={() => setPage(page + 1)}
                  >
                    Next
                  </Button>
                </div>
              )}
              {older && (
                <div className="mt-4 space-y-3">
                  <h3 className="font-semibold">Earlier estimate · v{older.version}</h3>
                  <SavedEvaluation version={older} company={options.data?.company} />
                </div>
              )}
            </details>
          </>
        )}
      </section>
      <aside
        className="order-1 min-w-0 space-y-4 lg:order-none"
        aria-label="Property and source records"
      >
        <PropertyEstimateSummary
          property={latest && ready ? latest.payload.property.properties : parcel.properties}
          assessor={summaryPayload?.assessor}
          estimateArea={summaryPayload?.area}
          unit={summaryPayload?.inputs.householdType === "unit"}
          showAssessmentId
        />
        {sourceRecords}
      </aside>
    </div>
  );
}

function SavedEvaluation({
  version,
  company,
  onEdit,
  onSaveChoice,
  onSaveHouseholdSize,
  showPropertySummary = true,
}: {
  onSaveHouseholdSize?: ((size: number | null) => Promise<void>) | undefined;
  onSaveChoice?: ((id: string) => Promise<void>) | undefined;
  onEdit?: () => void;
  version: SavedEvaluationVersion;
  company: Settings["company"] | undefined;
  showPropertySummary?: boolean;
}) {
  if (isManualEstimate(version))
    return (
      <div className="space-y-4">
        {showPropertySummary && (
          <PropertyEstimateSummary property={version.payload.property.properties} />
        )}
        <VersionOverview version={version} company={company} />
      </div>
    );
  return (
    <div className="space-y-4">
      {showPropertySummary && (
        <PropertyEstimateSummary
          property={version.payload.property.properties}
          assessor={(version.payload as AutomaticPayload).assessor}
          estimateArea={(version.payload as AutomaticPayload).area}
          unit={(version.payload as AutomaticPayload).inputs.householdType === "unit"}
        />
      )}
      <AutomaticResult
        key={version.id}
        version={version}
        payload={version.payload as AutomaticPayload}
        company={company}
        onSaveChoice={onSaveChoice}
        onSaveHouseholdSize={onSaveHouseholdSize}
        {...(onEdit ? { onEdit } : {})}
      />
    </div>
  );
}

export function AutomaticResult({
  version,
  payload,
  company,
  onEdit,
  onSaveChoice,
  onSaveHouseholdSize,
}: {
  onSaveHouseholdSize?: ((size: number | null) => Promise<void>) | undefined;
  onSaveChoice?: ((id: string) => Promise<void>) | undefined;
  version: SavedEvaluationVersion;
  payload: AutomaticPayload;
  onEdit?: () => void;
  company: Settings["company"] | undefined;
}) {
  const [review, setReview] = useState(false);
  const [reviewRequest, setReviewRequest] = useState(0);
  const reviewPanel = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!reviewRequest) return;
    const panel = reviewPanel.current;
    panel?.focus({ preventScroll: true });
    panel?.scrollIntoView({
      block: "start",
      behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches
        ? "instant"
        : "smooth",
    });
  }, [reviewRequest]);
  const [printing, setPrinting] = useState(false);
  const [printError, setPrintError] = useState("");
  const [selectedOption, setSelectedOption] = useState(savedOptionId(payload));
  const [saving, setSaving] = useState(false);
  const unsaved = selectedOption !== savedOptionId(payload);
  const selectedSystem = payload.options.find((option) => option.id === selectedOption);
  const exportPdf = async () => {
    setPrinting(true);
    setPrintError("");
    try {
      const { downloadEvaluationPdf } = await import("@/lib/evaluation-pdf");
      await downloadEvaluationPdf(version, payload, company, selectedOption);
      setReview(false);
    } catch {
      setPrintError("The PDF could not be generated. Please try again.");
    } finally {
      setPrinting(false);
    }
  };
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 rounded-full border bg-muted/40 px-3 py-1 text-xs font-medium">
          {payload.status === "needs_review" ? (
            <CircleHelp className="size-3.5" />
          ) : (
            <CheckCircle2 className="size-3.5" />
          )}
          {payload.status === "needs_review"
            ? "Saved screening · information incomplete"
            : "Saved preliminary estimate"}
        </span>
        <Button
          size="sm"
          variant="outline"
          disabled={printing || unsaved || !selectedOption}
          onClick={() => {
            setReview(true);
            setReviewRequest((value) => value + 1);
          }}
        >
          Review & export PDF
        </Button>
      </div>
      {selectedSystem && (
        <section
          aria-label="Estimate highlights"
          className="overflow-hidden rounded-2xl bg-primary text-primary-foreground"
        >
          <div className="px-5 pb-4 pt-5 sm:px-6">
            <p className="flex items-center gap-2 text-xs font-medium uppercase tracking-widest opacity-80">
              <Sparkles className="size-4" />{" "}
              {unsaved
                ? "Alternative preview"
                : payload.recommendedOptionId === selectedOption
                  ? "Recommended system"
                  : "Selected system"}
            </p>
            <h3 className="mt-2 text-xl font-semibold leading-snug sm:text-2xl">
              {selectedSystem.name}
            </h3>
            <p className="mt-2 text-sm opacity-80">{selectedSystem.applicability}</p>
            <div className="mt-4 flex flex-wrap gap-2 text-xs">
              {payload.area && (
                <span className="rounded-full border border-primary-foreground/20 px-2.5 py-1">
                  {payload.area.value.toLocaleString()} sq ft in estimate
                </span>
              )}
              {payload.reportedHeating && (
                <span className="rounded-full border border-primary-foreground/20 px-2.5 py-1">
                  Current:{" "}
                  {[payload.reportedHeating.fuel, payload.reportedHeating.type]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
              )}
              <span className="rounded-full border border-primary-foreground/20 px-2.5 py-1">
                {payload.inputs.householdType === "building"
                  ? "Building scope · unit unconfirmed"
                  : payload.inputs.householdType === "unit"
                    ? `Unit ${payload.inputs.unit}`
                    : "Single household"}
              </span>
            </div>
          </div>
          <dl className="grid gap-px bg-primary-foreground/15 sm:grid-cols-2">
            <div className="bg-primary px-5 py-5 sm:px-6">
              <dt className="flex items-center gap-2 text-xs opacity-80">
                <Wallet className="size-4" /> Estimated installation
              </dt>
              <dd className="mt-2 text-2xl font-semibold tabular-nums">
                {rangeLabel(selectedSystem.installedCost)}
              </dd>
              <p className="mt-1 text-xs opacity-70">
                Equipment, labor and allowances · before incentives
              </p>
            </div>
            <div className="bg-primary px-5 py-5 sm:px-6">
              <dt className="flex items-center gap-2 text-xs opacity-80">
                <TrendingUp className="size-4" /> Estimated annual heating savings
              </dt>
              <dd className="mt-2 text-2xl font-semibold tabular-nums">
                {selectedSystem.annualSavings
                  ? rangeLabel(selectedSystem.annualSavings)
                  : "Not calculated"}
              </dd>
              <p className="mt-1 text-xs opacity-70">
                {selectedSystem.annualSavings
                  ? "Scenario range · actual operating costs can differ"
                  : "More reliable heating and energy data is needed"}
              </p>
            </div>
          </dl>
        </section>
      )}
      <details className="rounded-xl border bg-card p-4" open>
        <summary className="cursor-pointer text-sm font-semibold">
          Income & program screening
        </summary>
        <div className="mt-3">
          {" "}
          <IncomeQualification
            zip={payload.property.properties.zip}
            town={payload.property.properties.town}
            screening={payload.incomeScreening}
            onSave={onSaveHouseholdSize}
          />
        </div>
      </details>
      {payload.recommendationReason && (
        <details className="rounded-xl border bg-muted/20 p-4 text-sm">
          <summary className="cursor-pointer font-semibold">Why this system?</summary>
          <p className="mt-2 leading-relaxed text-muted-foreground">
            {payload.recommendationReason}
          </p>
        </details>
      )}
      <details className="rounded-lg border p-3 text-sm">
        <summary className="cursor-pointer font-medium">Whole-home replacement alternative</summary>
        <p className="mt-2 text-muted-foreground">
          Ducted or multi-zone replacement can be considered after a load calculation and
          distribution review. The comparison packages below retain backup heating unless explicitly
          stated; their prices and savings do not represent a confirmed whole-home replacement.
          Panel upgrades and removal of existing heating require separate pricing.
        </p>
      </details>
      {printError && (
        <p role="alert" className="text-sm text-destructive">
          {printError}
        </p>
      )}
      {payload.missing.length > 0 && (
        <div className="rounded-lg border bg-muted/40 p-3 text-sm">
          <p className="flex items-center gap-2 font-medium">
            <CircleHelp className="size-4 shrink-0" /> {payload.missing.length}{" "}
            {payload.missing.length === 1 ? "detail" : "details"} to verify
          </p>
          <ul className="mt-2 list-disc space-y-1 pl-5">
            {payload.missing.map((text) => (
              <li key={text}>{text}</li>
            ))}
          </ul>
        </div>
      )}
      <p className="text-sm text-muted-foreground">
        {payload.area
          ? `${payload.area.value.toLocaleString()} sq ft · ${payload.area.source}`
          : "Property area unavailable"}
        {payload.reportedHeating
          ? ` · ${payload.reportedHeating.fuel}, ${payload.reportedHeating.type}`
          : ""}
      </p>
      <p className="text-xs text-muted-foreground">
        Heating estimates before incentives · Assumed installation allowances included · Each option
        has a different scope.
      </p>
      {review && (
        <section
          role="region"
          ref={reviewPanel}
          tabIndex={-1}
          aria-label="Review estimate before export"
          className="space-y-3 rounded-xl border-2 border-primary bg-card p-5"
        >
          <h3 className="font-semibold">Review before export</h3>
          <p className="text-sm">
            Export the selected option with its available figures and disclosed assumptions. Missing
            information is listed below.
          </p>
          <ul className="list-disc pl-5 text-sm">
            {payload.missing.map((text) => (
              <li key={text}>{text}</li>
            ))}
          </ul>
          <label className="block text-sm">
            Heating option
            <select
              className="mt-1 h-10 w-full rounded-md border bg-background px-2"
              value={selectedOption}
              onChange={(event) => setSelectedOption(event.target.value)}
            >
              <option value="" disabled>
                Choose an option to review
              </option>
              {payload.options.map((option) => (
                <option key={option.id} value={option.id}>
                  {option.name}
                </option>
              ))}
            </select>
          </label>
          <Button
            disabled={printing || unsaved || !selectedOption}
            onClick={() => void exportPdf()}
          >
            {printing ? "Preparing PDF..." : "Continue with available data"}
          </Button>
          {onEdit && (
            <Button
              variant="outline"
              onClick={() => {
                setReview(false);
                onEdit();
              }}
            >
              Add missing information
            </Button>
          )}
          <Button variant="ghost" disabled={printing} onClick={() => setReview(false)}>
            Cancel
          </Button>
        </section>
      )}
      {payload.options.length > 1 && (
        <label className="block text-sm font-medium">
          Compare heating options
          <select
            className="mt-2 h-11 w-full rounded-lg border bg-background px-3"
            value={selectedOption}
            onChange={(event) => setSelectedOption(event.target.value)}
          >
            <option value="" disabled>
              Choose an option to review
            </option>
            {payload.options.map((option) => (
              <option key={option.id} value={option.id}>
                {option.name}
              </option>
            ))}
          </select>
        </label>
      )}
      {unsaved && (
        <div className="flex flex-wrap items-center gap-3 rounded-lg border p-3 text-sm">
          <p>
            Previewing an alternative. Save it before exporting; earlier versions remain available.
          </p>
          {onSaveChoice && (
            <Button
              size="sm"
              disabled={saving || !selectedOption}
              onClick={async () => {
                setSaving(true);
                try {
                  await onSaveChoice(selectedOption);
                } catch {
                  /* Parent displays the save error. */
                } finally {
                  setSaving(false);
                }
              }}
            >
              {saving ? "Saving…" : "Save selected system"}
            </Button>
          )}
          <Button
            size="sm"
            variant="ghost"
            onClick={() => setSelectedOption(savedOptionId(payload))}
          >
            Return to saved system
          </Button>
        </div>
      )}
      <details className="rounded-xl border p-4">
        <summary className="cursor-pointer font-semibold text-sm">
          Equipment & calculation details
        </summary>{" "}
        {payload.options
          .filter((option) => option.id === selectedOption)
          .map((option) => (
            <article key={option.id} className="space-y-3 rounded-xl border p-4">
              <h3 className="font-semibold">Equipment & installation scope</h3>
              {payload.recommendedOptionId === option.id && (
                <p className="text-xs font-medium text-primary">
                  Recommended preliminary option · retain existing heating where compatible
                </p>
              )}
              <p className="text-sm text-muted-foreground">{option.applicability}</p>
              <dl className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <ResultMetric
                  label="Current annual heating cost"
                  value={rangeLabel(option.annualBaseline)}
                />
                <ResultMetric
                  label="Projected annual heating cost"
                  value={rangeLabel(option.annualProposed)}
                />
                <ResultMetric
                  label="Assumed share of heating covered"
                  value={rangeLabel(option.heatingCoverage, "percent")}
                />
                <ResultMetric label="Simple payback" value={rangeLabel(option.payback, "years")} />
              </dl>
              {option.annualSavings && option.annualSavings.low <= 0 && (
                <p className="text-xs text-muted-foreground">
                  Some scenarios increase operating costs. Payback is unavailable across the full
                  scenario range.
                </p>
              )}
              <details className="text-sm">
                <summary className="cursor-pointer font-medium">
                  Equipment, pricing and assumptions
                </summary>
                <ul className="mt-2 space-y-1">
                  {option.items.map((item) => (
                    <li key={item.uid}>
                      {item.qty} × {item.name}
                    </li>
                  ))}
                </ul>
                <p className="mt-2">
                  Catalog equipment and labor subtotal · {usd(option.catalogSubtotal)}
                </p>
                <p>Installation allowance and additional labor · {rangeLabel(option.allowance)}</p>
                {option.components?.map((text) => (
                  <p key={text} className="mt-2 text-muted-foreground">
                    {text}
                  </p>
                ))}
                <ul className="mt-2 list-disc space-y-1 pl-5">
                  {option.assumptions.map((text) => (
                    <li key={text}>{text}</li>
                  ))}
                </ul>
                <a
                  className="mt-2 inline-block underline"
                  href={option.performanceSource}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  Equipment reference
                </a>
              </details>
            </article>
          ))}
        <details className="rounded-lg border p-3 text-sm" open={payload.options.length === 0}>
          <summary className="cursor-pointer font-medium">
            Model assumptions and data sources
          </summary>
          <ul className="mt-2 list-disc space-y-2 pl-5">
            {payload.assumptions.map((text) => (
              <li key={text}>{text}</li>
            ))}
          </ul>
          <p className="mt-3">
            {payload.reference.count} comparable simulated homes · effective sample{" "}
            {payload.reference.effectiveCount} · {payload.reference.geography}
          </p>
          <p className="mt-2">{payload.rates.periods}</p>
          <p>Reference electricity · ${payload.rates.electricityKwh}/kWh</p>
          <p className="mt-2 break-all">
            Method · {payload.method} · Dataset · {payload.reference.version}
          </p>
          <div className="mt-2 flex flex-wrap gap-3">
            <a
              className="underline"
              href={payload.reference.source}
              target="_blank"
              rel="noopener noreferrer"
            >
              Energy model source
            </a>
            <a
              className="underline"
              href={payload.rates.electricitySource}
              target="_blank"
              rel="noopener noreferrer"
            >
              Electricity reference
            </a>
            <a
              className="underline"
              href={payload.rates.gasSource}
              target="_blank"
              rel="noopener noreferrer"
            >
              Gas reference
            </a>
            <a
              className="underline"
              href={payload.rates.oilPropaneSource}
              target="_blank"
              rel="noopener noreferrer"
            >
              Oil and propane reference
            </a>
          </div>
        </details>
      </details>
    </div>
  );
}

function ResultMetric({ label, value }: { label: string; value: string }) {
  if (value === "Unavailable") return null;
  return (
    <div>
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="mt-1 font-semibold tabular-nums">{value}</dd>
    </div>
  );
}
