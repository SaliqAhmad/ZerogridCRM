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
  incomeReference,
  isMultifamily,
  unitKey,
  type EstimateInputs,
  type EstimateVersion,
} from "@/lib/household-estimates";
import type { ParcelFeature } from "@/lib/parcels";
import { usd, retailFromCost } from "@/lib/proposals/pricing";

type Row = { kind: "equipment" | "addon"; refId: string; qty: string; hours: string };
const fieldClass = "h-9 w-full rounded-md border border-input bg-background px-2 text-xs";
export default function HouseholdEstimates({
  orgId,
  parcel,
  canGenerate,
}: {
  orgId: string;
  parcel: ParcelFeature;
  canGenerate: boolean;
}) {
  const client = useQueryClient();
  const optionsFn = useServerFn(getEstimateOptions);
  const listFn = useServerFn(listEvaluatedHouseholds);
  const targetFn = useServerFn(getHouseholdEstimateTarget);
  const historyFn = useServerFn(getEstimateHistory);
  const generateFn = useServerFn(generateHouseholdEstimate);
  const p = parcel.properties;
  const multi = isMultifamily(p);
  const [formOpen, setFormOpen] = useState(false);
  const [householdType, setHouseholdType] = useState<"single" | "unit" | "">(multi ? "unit" : "");
  const [unit, setUnit] = useState("");
  const [size, setSize] = useState("");
  const [mode, setMode] = useState<"" | "none" | "verified">("");
  const [rows, setRows] = useState<Row[]>([]);
  const [addItem, setAddItem] = useState("");
  const [seed, setSeed] = useState<EstimateInputs | null>(null);
  const [revision, setRevision] = useState(0);
  const [householdId, setHouseholdId] = useState<string | null>(null);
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
      toast.success(`Estimate v${result.version} saved`);
    },
    onError: (e) => toast.error(e.message),
  });
  const start = (inputs?: EstimateInputs) => {
    request.current = null;
    setSeed(inputs ?? null);
    setRevision((n) => n + 1);
    setHouseholdType(inputs?.householdType ?? (multi ? "unit" : ""));
    setUnit(inputs?.unit ?? "");
    setSize(inputs ? String(inputs.householdSize) : "");
    setMode(inputs?.incentiveMode ?? "");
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
  const reference = incomeReference(p.zip, p.town, Number(size));
  if (!p.key || p.category !== "residential")
    return (
      <p className="p-4 text-xs text-muted-foreground">
        Select a residential assessment with a complete parcel identifier to create household
        estimates.
      </p>
    );
  const unavailable = options.data?.unavailable || households.data?.unavailable;
  const latest = history.data?.latest;
  const older = history.data?.versions.find((v) => v.id === olderId);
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
      scope: text("scope"),
      items: rows.map((i) => ({
        kind: i.kind,
        refId: i.refId,
        qty: Number(i.qty),
        laborHours: i.hours.trim() ? Number(i.hours) : undefined,
      })),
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
    <div className="min-h-0 flex-1 overflow-y-auto p-3 text-xs">
      <h2 className="text-sm font-semibold">Household estimates</h2>
      <p className="mt-1 break-words text-muted-foreground">
        {p.address} · {p.town}, MA {p.zip}
      </p>
      <p className="my-3 rounded-lg bg-muted p-2">
        Preliminary scenarios only. Property records do not verify occupants, income, equipment
        suitability or future energy costs.
      </p>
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
          {options.isPending && <p role="status">Loading estimate settings…</p>}
          <div className="my-3 flex flex-wrap gap-2">
            {canGenerate && (
              <Button
                size="sm"
                onClick={() => start()}
                disabled={!options.data?.settings || generate.isPending}
              >
                New household estimate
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
          <div className="space-y-2" aria-label="Evaluated households at this property">
            {households.data?.households.map((h) => (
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
            {(households.data?.total ?? 0) > 20 && (
              <Pager
                page={householdsPage}
                total={households.data!.total}
                onChange={setHouseholdsPage}
              />
            )}
          </div>
          {history.isError && (
            <p role="alert" className="my-3">
              {history.error.message}
            </p>
          )}
          {history.isFetching && householdId && (
            <p role="status" className="my-3">
              Loading saved history…
            </p>
          )}
          {!formOpen && latest && (
            <section className="mt-4 space-y-3">
              <h3 className="font-semibold">
                {history.data?.household.unit_label} · Latest estimate v{latest.version}
              </h3>
              <VersionOverview version={latest} />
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
                      v{v.version} · {new Date(v.created_at).toLocaleString()}
                    </option>
                  ))}
              </select>
              {history.data && history.data.total > 20 && (
                <Pager page={historyPage} total={history.data.total} onChange={setHistoryPage} />
              )}
              {older && (
                <>
                  <Comparison older={older} latest={latest} />
                  <VersionOverview version={older} />
                </>
              )}
            </section>
          )}
          {formOpen && (
            <form key={revision} onSubmit={submit} className="mt-4">
              <fieldset disabled={generate.isPending} className="space-y-4">
                <h3 className="font-semibold">
                  {seed ? "Recalculate with current pricing" : "New preliminary estimate"}
                </h3>
                <p>
                  Complete every input. Generation calculates and saves together; previous versions
                  remain unchanged.
                </p>
                <Field label="Household / unit scope">
                  <select
                    aria-label="Household / unit scope"
                    className={fieldClass}
                    value={householdType}
                    required
                    onChange={(e) => {
                      setHouseholdType(e.target.value as typeof householdType);
                      setUnit("");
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
                      maxLength={80}
                      required
                      onChange={(e) => setUnit(e.target.value)}
                      placeholder="For example: Apt 2 or Unit A"
                    />
                  </Field>
                )}
                <Field label="People in this household">
                  <Input
                    aria-label="People in this household"
                    type="number"
                    min={1}
                    max={50}
                    required
                    value={size}
                    onChange={(e) => setSize(e.target.value)}
                  />
                </Field>
                <p className="rounded-lg border p-2">
                  Unverified reference income range:{" "}
                  {reference.range
                    ? `${usd(reference.range.lower)}–${usd(reference.range.upper)}`
                    : reference.status === "review_required"
                      ? "ZIP/town requires review"
                      : reference.status === "unsupported_size"
                        ? "PDF supports 1–8 people only"
                        : "Select household size; reference may be unavailable for this ZIP"}
                  . This is not actual household income or confirmed eligibility.
                </p>
                <Field label="Solution / work scope">
                  <Input
                    aria-label="Solution / work scope"
                    name="scope"
                    defaultValue={seed?.scope ?? ""}
                    required
                    minLength={3}
                    maxLength={2000}
                    placeholder="Describe the installation being evaluated"
                  />
                </Field>
                <p className="text-muted-foreground">
                  Choose catalog items and confirm quantities and labor hours per item. Costs use
                  current organization proposal pricing. No equipment is automatically sized for
                  this property.
                </p>
                <select
                  aria-label="Catalog item"
                  className={fieldClass}
                  value={addItem}
                  onChange={(e) => setAddItem(e.target.value)}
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
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={!addItem || rows.length >= 50}
                  onClick={() => {
                    const split = addItem.indexOf(":");
                    setRows((r) => [
                      ...r,
                      {
                        kind: addItem.slice(0, split) as Row["kind"],
                        refId: addItem.slice(split + 1),
                        qty: "1",
                        hours: "",
                      },
                    ]);
                    setAddItem("");
                  }}
                >
                  Add item
                </Button>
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
                    required
                    value={mode}
                    onChange={(e) => setMode(e.target.value as typeof mode)}
                  >
                    <option value="">Choose explicitly</option>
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
                {target.isError && <p role="alert">{target.error.message}</p>}
                {target.data?.household && (
                  <p>
                    This household already has v{target.data.household.latest_version}. Saving will
                    append a version.
                  </p>
                )}
                {generate.isError && <p role="alert">{generate.error.message}</p>}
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
function VersionOverview({ version }: { version: EstimateVersion }) {
  const { results: r, inputs: i, reference: ref, pricing } = version.payload;
  return (
    <article className="space-y-2 rounded-xl border p-3">
      <p className="font-medium">
        Saved v{version.version} · {new Date(version.created_at).toLocaleString()}
      </p>
      <p className="text-muted-foreground">Recorded by {version.author}</p>
      <dl className="grid grid-cols-2 gap-2">
        <Metric label="Annual operating savings" value={usd(r.annualSavings)} />
        <Metric label="Estimated installed price" value={usd(r.installedPrice)} />
        <Metric label="Verified incentives" value={usd(r.verifiedIncentives)} />
        <Metric label="Net investment" value={usd(r.netInvestment)} />
        <Metric
          label="Simple payback"
          value={
            r.simplePaybackYears === null
              ? "Not available: no positive savings"
              : `${r.simplePaybackYears} years`
          }
        />
        <Metric label="Household size" value={`${i.householdSize} people`} />
      </dl>
      <p>
        Unverified PDF reference:{" "}
        {ref.range
          ? `${usd(ref.range.lower)}–${usd(ref.range.upper)}`
          : ref.status.replaceAll("_", " ")}
        . Not actual income or confirmed eligibility.
      </p>
      <details>
        <summary className="cursor-pointer font-medium">Saved inputs & calculation basis</summary>
        <div className="mt-2 space-y-2 break-words">
          <p>
            Property: {version.payload.property.properties.address} ·{" "}
            {i.householdType === "unit" ? i.unit : "Single household"}
          </p>
          <p>Scope: {i.scope}</p>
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
          <p>
            Property retrieved: {new Date(version.payload.propertyRetrievedAt).toLocaleString()}
          </p>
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
