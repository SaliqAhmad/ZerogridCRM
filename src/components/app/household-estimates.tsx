import { formatBusinessTimestamp } from "@/lib/crm-time";
import { userErrorMessage } from "@/lib/user-error";
import { LoadingSpinner } from "@/components/ui/loading-spinner";
import { ProfileAvatar } from "@/components/app/profile-avatar";
import { useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  getEstimateOptions,
  getEstimateHistory,
  generateHouseholdEstimate,
  listEvaluatedHouseholds,
  getHouseholdEstimateTarget,
} from "@/lib/household-estimates.functions";
import {
  estimateInputsSchema,
  estimateItemsSchema,
  incomeReference,
  priceEstimateScope,
  resolveEstimateItems,
  type EstimateInputs,
  type EstimateVersion,
} from "@/lib/household-estimates";
import { estimateHouseholdDefaults, isMultifamily, unitKey } from "@/lib/properties/household";
import type { ParcelFeature } from "@/lib/parcels";
import { defaultEquipmentLabor } from "@/lib/proposals/catalog";
import { usd, retailFromCost } from "@/lib/proposals/pricing";
import type { Settings } from "@/lib/proposals/types";
import { useParcelAssessor } from "./use-parcel-assessor";

type Row = { kind: "equipment" | "addon"; refId: string; qty: string; hours: string };
const fieldClass = "h-9 w-full rounded-md border border-input bg-background px-2 text-xs";
export default function HouseholdEstimates({
  orgId,
  parcel,
  canGenerate,
  intakeId,
  initialHouseholdId,
  onSaved,
  linkExisting,
  linkedInquiry,
}: {
  orgId: string;
  parcel: ParcelFeature;
  canGenerate: boolean;
  intakeId?: string;
  initialHouseholdId?: string;
  onSaved?: (householdId: string) => void;
  linkExisting?: (householdId: string) => void;
  linkedInquiry?: boolean;
}) {
  const client = useQueryClient();
  const optionsFn = useServerFn(getEstimateOptions);
  const listFn = useServerFn(listEvaluatedHouseholds);
  const targetFn = useServerFn(getHouseholdEstimateTarget);
  const historyFn = useServerFn(getEstimateHistory);
  const generateFn = useServerFn(generateHouseholdEstimate);
  const p = parcel.properties;
  const multi = isMultifamily(p);
  const householdDefaults = estimateHouseholdDefaults(p);
  const assessor = useParcelAssessor(orgId, p);
  const heating = assessor.data?.status === "found" ? assessor.data.record.heating : [];
  const reportedHeating = !multi && heating.length === 1 ? heating[0] : undefined;
  const [formOpen, setFormOpen] = useState(false);
  const [householdType, setHouseholdType] = useState(householdDefaults.householdType);
  const [unit, setUnit] = useState(householdDefaults.unit);
  const [size, setSize] = useState("");
  const [mode, setMode] = useState<EstimateInputs["incentiveMode"]>("none");
  const [rows, setRows] = useState<Row[]>([]);
  const [scope, setScope] = useState("");
  const [seed, setSeed] = useState<EstimateInputs | null>(null);
  const [revision, setRevision] = useState(0);
  const [householdId, setHouseholdId] = useState<string | null>(initialHouseholdId ?? null);
  const [olderId, setOlderId] = useState("");
  const [historyPage, setHistoryPage] = useState(1);
  const [householdsPage, setHouseholdsPage] = useState(1);
  const request = useRef<{ signature: string; id: string; expected: number } | null>(null);
  const options = useQuery({
    queryKey: ["estimate-options", orgId],
    queryFn: () => optionsFn({ data: { orgId } }),
    retry: false,
    staleTime: 60_000,
  });
  const households = useQuery({
    queryKey: ["household-estimates", orgId, p.key, householdsPage],
    queryFn: () => listFn({ data: { orgId, parcelKey: p.key!, page: householdsPage } }),
    enabled: Boolean(p.key),
    retry: false,
  });
  const target = useQuery({
    queryKey: ["household-estimates", orgId, "target", p.key, householdType, unit],
    queryFn: () =>
      targetFn({
        data: { orgId, parcelKey: p.key!, unit: unitKey(householdType as "single" | "unit", unit) },
      }),
    enabled: Boolean(
      formOpen && p.key && householdType && (householdType === "single" || unit.trim()),
    ),
    retry: false,
    staleTime: 0,
  });
  const history = useQuery({
    queryKey: ["household-estimates", orgId, "history", householdId, historyPage],
    queryFn: () => historyFn({ data: { orgId, householdId: householdId!, page: historyPage } }),
    enabled: Boolean(householdId),
    retry: false,
  });
  const generate = useMutation({
    mutationFn: (inputs: EstimateInputs) => {
      const signature = JSON.stringify({ key: p.key, inputs });
      if (request.current?.signature !== signature)
        request.current = {
          signature,
          id: crypto.randomUUID(),
          expected: target.data?.household?.latest_version ?? 0,
        };
      return generateFn({
        data: {
          orgId,
          objectId: p.objectId,
          expectedKey: p.key!,
          requestId: request.current.id,
          ...(intakeId ? { intakeId } : {}),
          expectedVersion: request.current.expected,
          inputs,
        },
      });
    },
    onSuccess: async (result) => {
      setHouseholdId(result.householdId);
      setHistoryPage(1);
      setOlderId("");
      setFormOpen(false);
      request.current = null;
      await client.invalidateQueries({ queryKey: ["household-estimates", orgId] });
      onSaved?.(result.householdId);
      toast.success(`Estimate v${result.version} saved`);
    },
    onError: (e) =>
      toast.error(userErrorMessage(e, "We couldn’t save the estimate change. Try again.")),
  });
  const start = (inputs?: EstimateInputs, candidate = "") => {
    const savedInputs = inputs ?? (linkedInquiry ? history.data?.latest.payload.inputs : undefined);
    request.current = null;
    setSeed(inputs ?? null);
    setRevision((n) => n + 1);
    setHouseholdType(savedInputs?.householdType ?? householdDefaults.householdType);
    setUnit(savedInputs?.unit ?? householdDefaults.unit);
    setSize(savedInputs?.householdSize === undefined ? "" : String(savedInputs.householdSize));
    setMode(inputs?.incentiveMode ?? "none");
    setScope(inputs?.scope ?? candidate);
    setRows(
      inputs?.items.map((i) => ({
        kind: i.kind,
        refId: i.refId,
        qty: String(i.qty),
        hours: String(i.laborHours),
      })) ?? [],
    );
    setFormOpen(true);
    void client.invalidateQueries({ queryKey: ["estimate-options", orgId] });
  };
  const refresh = () => {
    request.current = null;
    void client.invalidateQueries({ queryKey: ["household-estimates", orgId] });
    void client.invalidateQueries({ queryKey: ["estimate-options", orgId] });
  };
  const reference = incomeReference(p.zip, p.town, size ? Number(size) : undefined);
  if (!p.key || p.category !== "residential")
    return (
      <p className="p-4 text-xs text-muted-foreground">
        Select a residential assessment with a complete parcel identifier to create household
        estimates.
      </p>
    );
  const unavailable = options.data?.unavailable || households.data?.unavailable;
  const latest = history.data?.latest;
  const confirmedHeating = latest?.payload.inputs.existingHeating;
  const existing = confirmedHeating ?? reportedHeating;
  const reportedHeatingLabel = [reportedHeating?.fuel, reportedHeating?.type]
    .filter(Boolean)
    .join(" · ");
  const heatingType = existing?.type ?? "";
  const ducted =
    /forced[\s-]+air|\bducted\b/i.test(heatingType) &&
    !/non[-\s]?ducted|ductless/i.test(heatingType);
  const hydronic = /steam|hot water|hydronic|radiat/i.test(heatingType);
  const scenarios = [
    {
      title: "Ducted heat pump",
      reason: ducted
        ? "The recorded system uses forced air or ducts. Verify duct condition, sizing, and whether ducts serve the full space."
        : "Consider where suitable ducts are present or can be installed. Confirm duct layout, condition, and airflow.",
    },
    {
      title: "Ductless heat pump",
      reason: hydronic
        ? "The recorded system uses steam or hydronic distribution. Explore ductless zones and confirm room coverage and outdoor unit placement."
        : "Consider where ducts are absent or only selected rooms need coverage. Confirm indoor zones and outdoor unit placement.",
    },
    {
      title: "Supplemental heat pump",
      reason:
        "Keep existing heat for part of the load. Confirm backup operation, controls, and which rooms the heat pump would serve.",
    },
  ];
  if (hydronic) [scenarios[0], scenarios[1]] = [scenarios[1]!, scenarios[0]!];
  const canStart =
    canGenerate &&
    (!linkedInquiry || Boolean(latest)) &&
    Boolean(options.data?.settings) &&
    !generate.isPending;
  const older = history.data?.versions.find((v) => v.id === olderId);
  const items = rows.map((row) => ({
    kind: row.kind,
    refId: row.refId,
    qty: Number(row.qty),
    laborHours: row.hours.trim() ? Number(row.hours) : undefined,
  }));
  const priceInput = estimateItemsSchema.safeParse(items);
  let installedPrice: number | undefined;
  let pricingError: string | undefined;
  if (priceInput.success && options.data?.catalog && options.data.settings && !options.isFetching) {
    try {
      const lines = resolveEstimateItems(priceInput.data, options.data.catalog);
      installedPrice = priceEstimateScope(lines, options.data.settings).subtotal;
    } catch (error) {
      pricingError = error instanceof Error ? error.message : "Could not price this scope";
    }
  }
  const canSubmit =
    canGenerate &&
    !generate.isPending &&
    !options.isFetching &&
    Boolean(options.data?.settings) &&
    !target.isFetching &&
    target.isSuccess &&
    !target.data.unavailable;
  const submit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const text = (name: string) => String(form.get(name) ?? "").trim();
    const parsed = estimateInputsSchema.safeParse({
      householdType,
      unit: householdType === "unit" ? unit : "",
      householdSize: size ? Number(size) : undefined,
      currentAnnualCost: text("current") ? Number(text("current")) : undefined,
      proposedAnnualCost: text("proposed") ? Number(text("proposed")) : undefined,
      currentCostSource: text("currentSource"),
      proposedCostSource: text("proposedSource"),
      incentiveMode: mode,
      incentiveAmount:
        mode === "none" ? 0 : text("incentive") ? Number(text("incentive")) : undefined,
      incentiveEvidence: mode === "none" ? "" : text("evidence"),
      scope,
      ...(text("heatingFuel") || text("heatingType") || text("heatingSource")
        ? {
            existingHeating: {
              fuel: text("heatingFuel"),
              type: text("heatingType"),
              source: text("heatingSource"),
            },
          }
        : {}),
      items,
    });
    if (!parsed.success) {
      toast.error(parsed.error.issues[0]?.message ?? "Complete all required inputs");
      return;
    }
    if (!canSubmit) {
      toast.error("Wait for the latest pricing and household check before saving");
      return;
    }
    generate.mutate(parsed.data);
  };
  return (
    <div className="min-h-0 flex-1 space-y-3 text-sm">
      {!formOpen && !latest && (
        <section className="space-y-2" aria-labelledby="heat-pump-options">
          <h3 id="heat-pump-options" className="text-base font-semibold">
            Heating recommendation
          </h3>
          <p className="text-muted-foreground">
            {existing?.fuel || existing?.type
              ? `${confirmedHeating ? "Previously confirmed heating" : "Assessor-reported heating"}: ${[existing.fuel, existing.type].filter(Boolean).join(" · ")}. Confirm on site.`
              : "Confirm the current equipment for this household or unit."}{" "}
            Verify heating load and electrical capacity before selecting equipment.
          </p>
          {scenarios.map(({ title, reason }, index) => (
            <article className="space-y-2 rounded-lg border border-border p-3" key={title}>
              {index === 0 && (ducted || hydronic) && (
                <p className="text-xs font-medium text-primary">Suggested first for site review</p>
              )}
              <h4 className="font-semibold">{title}</h4>
              <p className="text-muted-foreground">{reason}</p>
              {canGenerate && !unavailable && (
                <Button
                  size="sm"
                  variant="outline"
                  disabled={!canStart}
                  onClick={() => start(undefined, title)}
                  aria-label={`Estimate ${title.toLowerCase()}`}
                >
                  Estimate option
                </Button>
              )}
            </article>
          ))}
        </section>
      )}
      {unavailable ? (
        <p role="status">
          Estimate storage is not enabled. Apply Supabase migration 0010 to generate and save
          estimates. Property exploration remains available.
        </p>
      ) : (
        <>
          {(options.isError || households.isError) && (
            <p role="alert">
              {options.error?.message ?? households.error?.message}{" "}
              <Button size="sm" variant="outline" onClick={refresh}>
                Retry
              </Button>
            </p>
          )}
          {options.isPending && (
            <p role="status" className="flex items-center gap-2">
              <LoadingSpinner /> Loading estimate settings…
            </p>
          )}
          <div className="my-3 flex flex-wrap gap-2">
            {canGenerate && !linkedInquiry && (
              <Button size="sm" onClick={() => start()} disabled={!canStart}>
                Custom scope
              </Button>
            )}
            <Button size="sm" variant="outline" onClick={refresh} disabled={generate.isPending}>
              Refresh history
            </Button>
          </div>
          {!canGenerate && (
            <p className="mb-3 text-muted-foreground">
              Generating estimates requires Pre-Leads qualification and proposal creation
              permission.
            </p>
          )}
          <div className="space-y-2" aria-label="Estimated households at this property">
            {households.data?.households
              .filter((h) => !linkedInquiry || h.id === householdId)
              .map((h) => (
                <Button
                  key={h.id}
                  variant={householdId === h.id ? "secondary" : "outline"}
                  size="sm"
                  className="h-auto w-full justify-start whitespace-normal text-left"
                  disabled={generate.isPending}
                  onClick={() => {
                    setHouseholdId(h.id);
                    setHistoryPage(1);
                    setOlderId("");
                    setFormOpen(false);
                  }}
                >
                  {h.unit_label} · Latest v{h.latest_version}
                </Button>
              ))}
            {households.isSuccess && !households.data.households.length && (
              <p>No saved estimates for this assessment yet.</p>
            )}
            {!linkedInquiry && (households.data?.total ?? 0) > 20 && (
              <Pager
                page={householdsPage}
                total={households.data!.total}
                onChange={setHouseholdsPage}
              />
            )}
          </div>
          {history.isError && (
            <p role="alert" className="my-3">
              {userErrorMessage(history.error, "We couldn’t load the estimate history. Try again.")}
            </p>
          )}
          {history.isFetching && householdId && (
            <p role="status" className="my-3 flex items-center gap-2">
              <LoadingSpinner /> Loading saved history…
            </p>
          )}
          {!formOpen && latest && (
            <section className="mt-4 space-y-3">
              <h3 className="font-semibold">
                {history.data?.household.unit_label} · Latest estimate v{latest.version}
              </h3>
              <VersionOverview version={latest} company={options.data?.settings?.company} />
              {linkExisting && householdId && (
                <Button size="sm" variant="outline" onClick={() => linkExisting(householdId)}>
                  Link this estimate to the inquiry
                </Button>
              )}
              {canGenerate && (
                <Button
                  size="sm"
                  disabled={history.isFetching || options.isFetching}
                  onClick={() => start(latest.payload.inputs)}
                >
                  Review inputs & recalculate
                </Button>
              )}
              <Label htmlFor="estimate-history" className="block">
                Compare an older version with latest
              </Label>
              <select
                id="estimate-history"
                className={fieldClass}
                value={olderId}
                onChange={(e) => setOlderId(e.target.value)}
              >
                <option value="">Choose an older version</option>
                {history.data?.versions
                  .filter((v) => v.id !== latest.id)
                  .map((v) => (
                    <option key={v.id} value={v.id}>
                      v{v.version} · {formatBusinessTimestamp(v.created_at)}
                    </option>
                  ))}
              </select>
              {history.data && history.data.total > 20 && (
                <Pager page={historyPage} total={history.data.total} onChange={setHistoryPage} />
              )}
              {older && (
                <>
                  <Comparison older={older} latest={latest} />
                  <VersionOverview version={older} company={options.data?.settings?.company} />
                </>
              )}
            </section>
          )}
          {formOpen && (
            <form key={revision} onSubmit={submit} className="mt-4">
              <fieldset disabled={generate.isPending} className="space-y-4">
                <h3 className="font-semibold">
                  {seed ? "Recalculate with current pricing" : "Estimate installation scope"}
                </h3>
                <p>Confirm the scope and installation inputs, then enter annual operating costs.</p>
                <Field label="Household / unit scope">
                  <select
                    aria-label="Household / unit scope"
                    className={fieldClass}
                    value={householdType}
                    disabled={linkedInquiry}
                    required
                    onChange={(e) => {
                      setHouseholdType(e.target.value as typeof householdType);
                      setUnit(e.target.value === "unit" ? householdDefaults.unit : "");
                    }}
                  >
                    <option value="">Confirm household scope</option>
                    {!multi && <option value="single">One household / this assessment</option>}
                    <option value="unit">Individual unit in this property</option>
                  </select>
                </Field>
                {householdType === "unit" && (
                  <Field label="Unit identifier (required for multifamily)">
                    <Input
                      aria-label="Unit identifier"
                      value={unit}
                      readOnly={linkedInquiry}
                      maxLength={80}
                      required
                      onChange={(e) => setUnit(e.target.value)}
                      placeholder="For example: Apt 2 or Unit A"
                    />
                  </Field>
                )}
                <Field label="Solution / work scope">
                  <Input
                    aria-label="Solution / work scope"
                    name="scope"
                    value={scope}
                    onChange={(e) => setScope(e.target.value)}
                    required
                    minLength={3}
                    maxLength={2000}
                    placeholder="Describe the installation being estimated"
                  />
                </Field>
                {reportedHeatingLabel && householdType === "single" && (
                  <p className="rounded-lg bg-muted p-3 text-muted-foreground">
                    <span className="font-medium text-foreground">Assessor-reported heating</span>
                    {" · "}
                    {reportedHeatingLabel}
                  </p>
                )}
                <details
                  open={seed?.existingHeating ? true : undefined}
                  className="space-y-2 rounded-lg border p-3"
                >
                  <summary className="cursor-pointer font-medium">
                    Record confirmed existing heating
                  </summary>
                  <p className="text-xs text-muted-foreground">
                    Use this when the household or site visit confirms the equipment. The original
                    assessor record remains available for comparison.
                  </p>
                  <Field label="Confirmed fuel">
                    <Input
                      aria-label="Confirmed fuel"
                      name="heatingFuel"
                      maxLength={100}
                      defaultValue={seed?.existingHeating?.fuel ?? ""}
                    />
                  </Field>
                  <Field label="Confirmed system type">
                    <Input
                      aria-label="Confirmed system type"
                      name="heatingType"
                      maxLength={100}
                      defaultValue={seed?.existingHeating?.type ?? ""}
                    />
                  </Field>
                  <Field label="Confirmation source">
                    <Input
                      aria-label="Confirmation source"
                      name="heatingSource"
                      maxLength={500}
                      defaultValue={seed?.existingHeating?.source ?? ""}
                      placeholder="For example, site visit on 12 November"
                    />
                  </Field>
                </details>
                <h4 className="font-semibold">Installation pricing</h4>
                <p className="text-muted-foreground">
                  Choose catalog items and review the prefilled quantities and labor hours. Costs
                  use current organization proposal pricing. Your team confirms equipment sizing.
                </p>
                <select
                  aria-label="Catalog item"
                  className={fieldClass}
                  value=""
                  disabled={rows.length >= 50}
                  onChange={(e) => {
                    const value = e.target.value;
                    if (!value) return;
                    const catalog = options.data?.catalog;
                    const equipment = catalog?.equipment.find(
                      (item) => value === `equipment:${item.id}`,
                    );
                    const addon = catalog?.addons.find((item) => value === `addon:${item.id}`);
                    const selected = equipment
                      ? {
                          kind: "equipment" as const,
                          refId: equipment.id,
                          hours: defaultEquipmentLabor(equipment),
                        }
                      : addon && {
                          kind: "addon" as const,
                          refId: addon.id,
                          hours: addon.laborHours,
                        };
                    if (!selected) return;
                    setRows((current) => [
                      ...current,
                      {
                        ...selected,
                        qty: "1",
                        hours: String(selected.hours),
                      },
                    ]);
                  }}
                >
                  <option value="">Select equipment or an add-on</option>
                  <optgroup label="Equipment">
                    {options.data?.catalog?.equipment.map((e) => (
                      <option key={e.id} value={`equipment:${e.id}`}>
                        {e.brand} {e.model}
                      </option>
                    ))}
                  </optgroup>
                  <optgroup label="Add-ons">
                    {options.data?.catalog?.addons.map((a) => (
                      <option key={a.id} value={`addon:${a.id}`}>
                        {a.name}
                      </option>
                    ))}
                  </optgroup>
                </select>
                {!rows.length && (
                  <p className="text-muted-foreground">
                    Select at least one item. It will be added to the estimate automatically.
                  </p>
                )}
                {rows.map((row, index) => {
                  const equipment = options.data?.catalog?.equipment.find(
                    (e) => e.id === row.refId,
                  );
                  const addon = options.data?.catalog?.addons.find((a) => a.id === row.refId);
                  const label =
                    row.kind === "equipment"
                      ? equipment
                        ? `${equipment.brand} ${equipment.model}`
                        : `Removed equipment: ${row.refId}`
                      : (addon?.name ?? `Removed add-on: ${row.refId}`);
                  return (
                    <div key={index} className="space-y-2 rounded-lg border p-2">
                      <p className="break-words font-medium">{label}</p>
                      <div className="grid grid-cols-2 gap-2">
                        <Field label="Quantity">
                          <Input
                            aria-label={`Quantity for item ${index + 1}`}
                            type="number"
                            min="0.01"
                            step="0.01"
                            max={10000}
                            required
                            value={row.qty}
                            onChange={(e) =>
                              setRows((r) =>
                                r.map((i, n) => (n === index ? { ...i, qty: e.target.value } : i)),
                              )
                            }
                          />
                        </Field>
                        <Field label="Labor hours / item">
                          <Input
                            aria-label={`Labor hours for item ${index + 1}`}
                            type="number"
                            min={0}
                            step="0.01"
                            max={1000}
                            required
                            value={row.hours}
                            onChange={(e) =>
                              setRows((r) =>
                                r.map((i, n) =>
                                  n === index ? { ...i, hours: e.target.value } : i,
                                ),
                              )
                            }
                          />
                        </Field>
                      </div>
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        onClick={() => setRows((r) => r.filter((_, n) => n !== index))}
                      >
                        Remove item
                      </Button>
                    </div>
                  );
                })}
                {pricingError && (
                  <p role="status" className="text-destructive">
                    {pricingError}
                  </p>
                )}
                {installedPrice !== undefined && (
                  <div className="rounded-lg bg-muted p-3" aria-live="polite">
                    <p className="text-muted-foreground">
                      Estimated installed cost before incentives
                    </p>
                    <p className="mt-1 text-lg font-semibold">{usd(installedPrice, true)}</p>
                  </div>
                )}
                <h4 className="font-semibold">Annual savings inputs</h4>
                <p className="text-muted-foreground">
                  Use the same annual period and heating/cooling scope for both costs. Income and
                  property value are not used to predict energy use.
                </p>
                <Field label="Current annual operating cost ($)">
                  <Input
                    aria-label="Current annual operating cost"
                    name="current"
                    type="number"
                    min={0}
                    max={100000000}
                    step="0.01"
                    required
                    defaultValue={seed?.currentAnnualCost ?? ""}
                  />
                </Field>
                <Field label="Current cost source / annual period">
                  <Input
                    aria-label="Current cost source"
                    name="currentSource"
                    required
                    minLength={3}
                    maxLength={1000}
                    defaultValue={seed?.currentCostSource ?? ""}
                    placeholder="For example: annual heating bills and period"
                  />
                </Field>
                <Field label="Expected annual operating cost after installation ($)">
                  <Input
                    aria-label="Expected annual operating cost"
                    name="proposed"
                    type="number"
                    min={0}
                    max={100000000}
                    step="0.01"
                    required
                    defaultValue={seed?.proposedAnnualCost ?? ""}
                  />
                </Field>
                <Field label="Expected cost source / assumptions">
                  <Input
                    aria-label="Expected cost source"
                    name="proposedSource"
                    required
                    minLength={3}
                    maxLength={1000}
                    defaultValue={seed?.proposedCostSource ?? ""}
                    placeholder="Explain the source of this projection"
                  />
                </Field>
                <Field label="Incentives included">
                  <select
                    aria-label="Incentives included"
                    className={fieldClass}
                    value={mode}
                    onChange={(e) => setMode(e.target.value as typeof mode)}
                  >
                    <option value="none">No incentives included</option>
                    <option value="verified">Manually verified incentives</option>
                  </select>
                </Field>
                {mode === "verified" && (
                  <>
                    <Field label="Total verified incentives ($)">
                      <Input
                        aria-label="Total verified incentives"
                        name="incentive"
                        type="number"
                        min="0.01"
                        max={100000000}
                        step="0.01"
                        required
                        defaultValue={seed?.incentiveAmount ?? ""}
                      />
                    </Field>
                    <Field label="Verification source, date and applicable program">
                      <Input
                        aria-label="Incentive verification"
                        name="evidence"
                        required
                        minLength={3}
                        maxLength={2000}
                        defaultValue={seed?.incentiveEvidence ?? ""}
                      />
                    </Field>
                  </>
                )}
                <details className="space-y-2 rounded-lg border p-3">
                  <summary className="cursor-pointer font-medium">
                    Income reference (optional)
                  </summary>
                  <p className="text-muted-foreground">
                    Enter the resident count if the household has confirmed it. This field only
                    looks up an unverified reference range and has no effect on pricing or savings.
                  </p>
                  <Field label="People in this household">
                    <Input
                      aria-label="People in this household"
                      type="number"
                      min={1}
                      max={50}
                      value={size}
                      onChange={(e) => setSize(e.target.value)}
                    />
                  </Field>
                  {size && (
                    <p aria-live="polite">
                      {reference.range
                        ? `Unverified income reference: ${usd(reference.range.lower)}–${usd(reference.range.upper)}`
                        : reference.status === "review_required"
                          ? "ZIP and town need review."
                          : reference.status === "unsupported_size"
                            ? "Reference ranges cover household sizes of 1–8 people."
                            : "No reference range is available for this ZIP and town."}
                    </p>
                  )}
                </details>
                {target.isError && (
                  <p role="alert">
                    {userErrorMessage(target.error, "We couldn’t find the household. Try again.")}
                  </p>
                )}
                {target.data?.household && (
                  <p>
                    This household already has v{target.data.household.latest_version}. Saving will
                    append a version.
                  </p>
                )}
                {generate.isError && (
                  <p role="alert">
                    {userErrorMessage(
                      generate.error,
                      "We couldn’t generate the estimate. Try again.",
                    )}
                  </p>
                )}
                <label className="flex items-start gap-2">
                  <input type="checkbox" required className="mt-0.5" />I reviewed this
                  household/unit, work scope, costs, labor and incentive evidence. Values are
                  preliminary and have not been inferred from the PDF.
                </label>
                <div className="flex flex-wrap gap-2">
                  <Button type="submit" size="sm" disabled={!canSubmit}>
                    {generate.isPending ? "Calculating & saving…" : "Generate & save estimate"}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={generate.isPending}
                    onClick={() => setFormOpen(false)}
                  >
                    Cancel
                  </Button>
                </div>
              </fieldset>
            </form>
          )}
        </>
      )}
    </div>
  );
}
function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1">
      <Label className="text-xs">{label}</Label>
      {children}
    </div>
  );
}
function Pager({
  page,
  total,
  onChange,
}: {
  page: number;
  total: number;
  onChange: (n: number) => void;
}) {
  return (
    <div className="flex items-center justify-between gap-1">
      <Button size="sm" variant="ghost" disabled={page <= 1} onClick={() => onChange(page - 1)}>
        Previous
      </Button>
      <span>Page {page}</span>
      <Button
        size="sm"
        variant="ghost"
        disabled={page * 20 >= total}
        onClick={() => onChange(page + 1)}
      >
        Next
      </Button>
    </div>
  );
}
export function VersionOverview({
  version,
  company,
}: {
  version: EstimateVersion;
  company: Settings["company"] | undefined;
}) {
  const { results: r, inputs: i, reference: ref, pricing } = version.payload;
  const [printing, setPrinting] = useState(false);
  const [printError, setPrintError] = useState("");
  const address = version.payload.property.properties.address;
  return (
    <article className="space-y-2 rounded-xl border p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="font-medium">
          Saved v{version.version} · {formatBusinessTimestamp(version.created_at)}
        </p>
        <Button
          size="sm"
          variant="outline"
          disabled={printing}
          onClick={async () => {
            if (
              !window.confirm(
                "Review the saved property and financial figures above. Continue to download this version as a PDF?",
              )
            )
              return;
            setPrinting(true);
            setPrintError("");
            try {
              const { downloadManualEvaluationPdf } = await import("@/lib/evaluation-pdf");
              await downloadManualEvaluationPdf(version, company);
            } catch {
              setPrintError("Could not prepare the PDF. Please try again.");
            } finally {
              setPrinting(false);
            }
          }}
        >
          {printing ? "Preparing PDF…" : "Save as PDF / Print"}
        </Button>
      </div>
      {printError && (
        <p role="alert" className="text-sm text-destructive">
          {printError}
        </p>
      )}
      <p className="flex items-center gap-1.5 text-muted-foreground">
        <ProfileAvatar
          name={version.author}
          path={version.authorAvatarPath}
          className="size-5 text-xs"
        />
        Recorded by {version.author}
      </p>
      <div className="rounded-lg bg-muted p-3">
        <p className="text-xs text-muted-foreground">Estimated heating system</p>
        <p className="mt-1 font-semibold">{i.scope}</p>
      </div>
      <dl className="grid grid-cols-2 gap-2">
        <Metric label="Current annual operating cost" value={usd(i.currentAnnualCost)} />
        <Metric label="Projected annual operating cost" value={usd(i.proposedAnnualCost)} />
        <Metric label="Annual operating savings" value={usd(r.annualSavings)} />
        <Metric label="Estimated installed price" value={usd(r.installedPrice)} />
        <Metric label="Verified incentives" value={usd(r.verifiedIncentives)} />
        <Metric label="Net installation estimate" value={usd(r.netInvestment, true)} />
        <Metric
          label="Simple payback"
          value={
            r.simplePaybackYears === null
              ? "Not available: no positive savings"
              : `${r.simplePaybackYears} years`
          }
        />
        {i.householdSize !== undefined && (
          <Metric
            label="Household size"
            value={`${i.householdSize} ${i.householdSize === 1 ? "person" : "people"}`}
          />
        )}
      </dl>
      {i.householdSize !== undefined && (
        <p>
          Unverified PDF reference:{" "}
          {ref.range
            ? `${usd(ref.range.lower)}–${usd(ref.range.upper)}`
            : ref.status.replaceAll("_", " ")}
          . For reference only.
        </p>
      )}
      <details>
        <summary className="cursor-pointer font-medium">Saved inputs & calculation basis</summary>
        <div className="mt-2 space-y-2 break-words">
          <p>
            Property: {version.payload.property.properties.address} ·{" "}
            {i.householdType === "unit" ? i.unit : "Single household"}
          </p>
          <p>Scope: {i.scope}</p>
          {i.existingHeating && (
            <p>
              Confirmed existing heating: {i.existingHeating.fuel} · {i.existingHeating.type} ·{" "}
              {i.existingHeating.source}
            </p>
          )}
          <p>
            Current annual cost: {usd(i.currentAnnualCost)} · {i.currentCostSource}
          </p>
          <p>
            Projected annual cost: {usd(i.proposedAnnualCost)} · {i.proposedCostSource}
          </p>
          <p>
            Incentives: {i.incentiveMode === "none" ? "Explicitly excluded" : i.incentiveEvidence}
          </p>
          <p>
            Equipment/add-ons: {usd(r.equipment)} · Labor: {usd(r.labor)} ({r.laborHours} hours)
          </p>
          {pricing.items.map((item) => (
            <p key={item.uid}>
              {item.name} × {item.qty} · {item.laborHours} labor hours/item ·{" "}
              {usd(item.fixedPrice ?? retailFromCost(item.unitCost, pricing.marginPct))} retail/item
            </p>
          ))}
          <p>
            Saved margin: {pricing.marginPct}% · Labor rate: {usd(pricing.laborRate)}/hour
          </p>
          <p>Property retrieved: {formatBusinessTimestamp(version.payload.propertyRetrievedAt)}</p>
          <p>
            Method: {version.payload.method} · Income reference: {version.payload.incomeVersion}
          </p>
          <p className="break-all">Pricing fingerprint: {version.payload.pricingVersion}</p>
          <p>
            Annual savings = current cost − projected cost. Simple payback = net investment ÷
            positive annual savings; excludes financing, maintenance, inflation and price changes.
            Incentives are one-time amounts.
          </p>
        </div>
      </details>
    </article>
  );
}
function Metric({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="font-semibold">{value}</dd>
    </div>
  );
}
function Comparison({ older, latest }: { older: EstimateVersion; latest: EstimateVersion }) {
  const fields = [
    ["Installed price", "installedPrice"],
    ["Annual savings", "annualSavings"],
    ["Verified incentives", "verifiedIncentives"],
    ["Net investment", "netInvestment"],
  ] as const;
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left text-xs">
        <caption className="mb-2 text-left font-medium">Version comparison</caption>
        <thead>
          <tr>
            <th>Figure</th>
            <th>v{older.version}</th>
            <th>Latest v{latest.version}</th>
            <th>Change</th>
          </tr>
        </thead>
        <tbody>
          {fields.map(([label, key]) => (
            <tr key={key}>
              <th className="py-1 font-normal">{label}</th>
              <td>{usd(older.payload.results[key])}</td>
              <td>{usd(latest.payload.results[key])}</td>
              <td>{usd(latest.payload.results[key] - older.payload.results[key])}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
