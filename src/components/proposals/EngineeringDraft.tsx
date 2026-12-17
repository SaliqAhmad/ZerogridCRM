import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { listEngineProposalDrafts, runEngineProposal } from "@/lib/proposal-engine.functions";
import {
  MANUAL_J_MAX_BYTES,
  type EngineDraft,
  type EngineIntake,
  type EngineReport,
} from "@/lib/proposals/engine";
import { userErrorMessage } from "@/lib/user-error";

type Zone = EngineIntake["ducted_zones"][number];
const optionLabels = { full_electric: "Full electric", dual_fuel: "Dual fuel" };
const loadLabel = (value: number | null) =>
  value === null ? "Unavailable" : `${value.toLocaleString()} BTU/h`;
const selectClass = "field mt-1 w-full";

export function EngineeringDraft({
  orgId,
  leadId,
  leadAddress,
}: {
  orgId: string;
  leadId: string;
  leadAddress: string | null | undefined;
}) {
  const run = useServerFn(runEngineProposal);
  const list = useServerFn(listEngineProposalDrafts);
  const client = useQueryClient();
  const queryKey = ["engineering-proposal-drafts", orgId, leadId];
  const saved = useQuery({
    queryKey,
    queryFn: () => list({ data: { orgId, leadId } }),
    retry: false,
  });
  const [file, setFile] = useState<File | null>(null);
  const [report, setReport] = useState<EngineReport | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  const [fileError, setFileError] = useState("");
  const [draft, setDraft] = useState<EngineDraft | null>(null);
  const [savedDraft, setSavedDraft] = useState<boolean | null>(null);
  const [fuel, setFuel] = useState<EngineIntake["existing_fuel"] | "">("");
  const [option, setOption] = useState<EngineIntake["option_type"]>("full_electric");
  const [brand, setBrand] = useState<EngineIntake["preferred_brand"]>(null);
  const [style, setStyle] = useState<EngineIntake["indoor_head_style"]>("wall_mount");
  const [addons, setAddons] = useState<EngineIntake["addons"]>([]);
  const [thermostat, setThermostat] = useState(false);
  const [zones, setZones] = useState<
    Record<string, { name: string; backup: Zone["backup_mode"]; width: string }>
  >({});
  const operation = useMutation({
    mutationFn: (action: "inspect" | "generate") => {
      if (!file) throw new Error("Choose a Manual J PDF.");
      const data = new FormData();
      data.set("orgId", orgId);
      data.set("leadId", leadId);
      data.set("action", action);
      data.set("file", file);
      if (action === "generate") {
        if (!report || !confirmed || !fuel)
          throw new Error("Review the report and complete the job intake.");
        const groups = new Map<string, Zone>();
        for (const story of report.ductedStories) {
          const zone = zones[story]!;
          const name = zone.name.trim();
          if (!name) throw new Error("Enter a zone name for each ducted story.");
          const backup = option === "full_electric" ? "electric_strip" : zone.backup;
          const width = zone.width ? Number(zone.width) : null;
          if (width !== null && (!Number.isFinite(width) || width <= 0 || width > 100))
            throw new Error("Enter a valid furnace cabinet width in inches.");
          const group = groups.get(name);
          if (group && (group.backup_mode !== backup || group.furnace_cabinet_width_in !== width))
            throw new Error("Stories in the same zone must use the same backup and cabinet width.");
          if (group) group.stories.push(story);
          else
            groups.set(name, {
              zone_name: name,
              stories: [story],
              backup_mode: backup,
              furnace_cabinet_width_in: width,
            });
        }
        if (
          option === "dual_fuel" &&
          ![...groups.values()].some((zone) => zone.backup_mode !== "electric_strip")
        )
          throw new Error("This draft supports dual fuel with a ducted combustion backup zone.");
        const intake: EngineIntake = {
          existing_fuel: fuel,
          option_type: option,
          preferred_brand: brand,
          ducted_zones: [...groups.values()],
          indoor_head_style: style,
          want_24v_thermostat: thermostat,
          addons,
        };
        data.set("generation", JSON.stringify({ inspected_sha256: report.reportSha256, intake }));
      }
      return run({ data });
    },
    onSuccess: (result) => {
      if (result.action === "inspect") {
        setReport(result.report);
        if (!result.report.ductedStories.length) setOption("full_electric");
        setZones(
          Object.fromEntries(
            result.report.ductedStories.map((story) => [
              story,
              { name: story, backup: "keep_existing_furnace", width: "" },
            ]),
          ),
        );
        return;
      }
      setDraft(result.draft);
      setSavedDraft(result.saved);
      if (result.saved) void client.invalidateQueries({ queryKey });
    },
  });

  return (
    <section
      className="no-print space-y-5 rounded-xl border bg-card p-4 sm:p-6"
      aria-label="Engineering draft"
    >
      <div>
        <h2 className="text-xl font-semibold">Engineering draft</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Review Manual J loads and equipment options. Customer pricing, rebates, financing, and
          savings are pending.
        </p>
      </div>
      {saved.data?.engineReady === false && (
        <p role="status">The proposal engine has not been configured for this deployment.</p>
      )}
      {saved.data?.storageReady === false && (
        <p role="status">
          Draft storage is unavailable. You can review generated results during this session.
        </p>
      )}
      {saved.isError && (
        <p role="alert" className="text-sm">
          Could not load saved drafts.{" "}
          <button className="underline" type="button" onClick={() => void saved.refetch()}>
            Retry
          </button>
        </p>
      )}
      {!!saved.data?.drafts.length && (
        <div className="flex flex-wrap items-center gap-2" aria-label="Saved engineering drafts">
          {saved.data.drafts.map((item) => (
            <Button
              key={item.option}
              type="button"
              variant="outline"
              size="sm"
              disabled={operation.isPending}
              onClick={() => {
                setDraft(item);
                setSavedDraft(true);
              }}
            >
              Open saved {optionLabels[item.option].toLowerCase()} draft
            </Button>
          ))}
        </div>
      )}
      <fieldset className="space-y-4" disabled={operation.isPending}>
        <div className="flex flex-wrap items-end gap-3">
          <label className="min-w-0 max-w-sm flex-1 text-sm font-medium">
            Conduit Tech Manual J PDF
            <Input
              type="file"
              accept="application/pdf,.pdf"
              className="mt-1"
              onChange={(event) => {
                const selected = event.target.files?.[0] ?? null;
                setFile(selected && selected.size <= MANUAL_J_MAX_BYTES ? selected : null);
                setFileError(
                  selected && selected.size > MANUAL_J_MAX_BYTES ? "Choose a PDF up to 4 MB." : "",
                );
                setReport(null);
                setConfirmed(false);
                operation.reset();
              }}
            />
          </label>
          <Button
            type="button"
            variant="outline"
            disabled={!file || saved.data?.engineReady === false}
            onClick={() => {
              setReport(null);
              setConfirmed(false);
              operation.mutate("inspect");
            }}
          >
            Read load report
          </Button>
        </div>
        {fileError && (
          <p role="alert" className="text-sm text-destructive">
            {fileError}
          </p>
        )}
        {report && (
          <div className="space-y-4 border-t pt-4">
            <div className="space-y-1 text-sm">
              <p>
                <strong>Report address</strong> {report.address ?? "Unavailable"}
              </p>
              {leadAddress && (
                <p>
                  <strong>Lead address</strong> {leadAddress}
                </p>
              )}
              <p>
                <strong>Heating</strong> {loadLabel(report.heatingBtuh)} · <strong>Cooling</strong>{" "}
                {loadLabel(report.coolingBtuh)} · {report.roomCount} rooms
              </p>
              {!!report.warnings.length && (
                <p className="text-muted-foreground">
                  Review flags · {humanWarnings(report.warnings).join(" · ")}
                </p>
              )}
            </div>
            <label className="flex items-start gap-2 text-sm font-medium">
              <input
                type="checkbox"
                className="mt-1"
                checked={confirmed}
                onChange={(event) => setConfirmed(event.target.checked)}
              />
              I verified that this report and its loads belong to this lead.
            </label>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <label className="text-sm font-medium">
                Existing heat
                <select
                  className={selectClass}
                  value={fuel}
                  onChange={(event) => setFuel(event.target.value as typeof fuel)}
                >
                  <option value="">Select fuel</option>
                  <option value="oil">Oil</option>
                  <option value="gas">Natural gas</option>
                  <option value="propane">Propane</option>
                  <option value="electric">Electric</option>
                </select>
              </label>
              <label className="text-sm font-medium">
                System option
                <select
                  className={selectClass}
                  value={option}
                  onChange={(event) => setOption(event.target.value as typeof option)}
                >
                  <option value="full_electric">Full electric</option>
                  {report.ductedStories.length > 0 && <option value="dual_fuel">Dual fuel</option>}
                </select>
              </label>
              <label className="text-sm font-medium">
                Equipment brand
                <select
                  className={selectClass}
                  value={brand ?? ""}
                  onChange={(event) => setBrand((event.target.value || null) as typeof brand)}
                >
                  <option value="">Any supported brand</option>
                  <option>Bosch</option>
                  <option>Fujitsu</option>
                </select>
              </label>
              <label className="text-sm font-medium">
                Ductless indoor unit
                <select
                  className={selectClass}
                  value={style}
                  onChange={(event) => setStyle(event.target.value as typeof style)}
                >
                  <option value="wall_mount">Wall mount</option>
                  <option value="cassette_4w">Four-way cassette</option>
                  <option value="cassette_1w">One-way cassette</option>
                  <option value="ducted_idu">Concealed ducted unit</option>
                </select>
              </label>
            </div>
            {!!report.ductedStories.length && (
              <div className="space-y-3">
                <h3 className="font-medium">Duct zones</h3>
                <p className="text-sm text-muted-foreground">
                  Use the same zone name for stories that share equipment.
                </p>
                {report.ductedStories.map((story) => {
                  const zone = zones[story]!;
                  const change = (patch: Partial<typeof zone>) =>
                    setZones((current) => ({ ...current, [story]: { ...zone, ...patch } }));
                  return (
                    <fieldset
                      key={story}
                      className="grid gap-2 rounded-lg border p-2 sm:grid-cols-3"
                    >
                      <legend className="px-1 text-sm">{story}</legend>
                      <label className="text-sm">
                        Zone name{" "}
                        <Input
                          value={zone.name}
                          maxLength={120}
                          onChange={(event) => change({ name: event.target.value })}
                        />
                      </label>
                      {option === "dual_fuel" && (
                        <>
                          <label className="text-sm">
                            Backup
                            <select
                              value={zone.backup}
                              className={selectClass}
                              onChange={(event) =>
                                change({ backup: event.target.value as Zone["backup_mode"] })
                              }
                            >
                              <option value="keep_existing_furnace">Keep existing furnace</option>
                              <option value="new_gas_furnace">New gas furnace</option>
                              <option value="electric_strip">Electric strip</option>
                            </select>
                          </label>
                          <label className="text-sm">
                            Cabinet width (inches, if known)
                            <Input
                              type="number"
                              min="0.1"
                              max="100"
                              step="any"
                              value={zone.width}
                              onChange={(event) => change({ width: event.target.value })}
                            />
                          </label>
                        </>
                      )}
                    </fieldset>
                  );
                })}
              </div>
            )}
            <details className="rounded-lg border p-3">
              <summary className="cursor-pointer text-sm font-medium">
                Accessories and add-ons
              </summary>
              <div className="mt-3 flex flex-wrap gap-x-5 gap-y-2 text-sm">
                <label className="flex min-h-9 items-center gap-2">
                  <input
                    type="checkbox"
                    checked={thermostat}
                    onChange={(event) => setThermostat(event.target.checked)}
                  />
                  24V thermostat
                </label>
                {(
                  [
                    ["oil_tank_removal", "Oil tank removal"],
                    ["heat_pump_water_heater", "Heat pump water heater"],
                  ] as const
                ).map(([value, label]) => (
                  <label className="flex min-h-9 items-center gap-2" key={value}>
                    <input
                      type="checkbox"
                      checked={addons.includes(value)}
                      onChange={(event) => {
                        const checked = event.target.checked;
                        setAddons((previous) =>
                          checked
                            ? [...previous, value]
                            : previous.filter((item) => item !== value),
                        );
                      }}
                    />
                    {label}
                  </label>
                ))}
              </div>
            </details>
            <Button
              type="button"
              disabled={!confirmed || !fuel}
              onClick={() => operation.mutate("generate")}
            >
              Generate internal draft
            </Button>
          </div>
        )}
      </fieldset>
      {operation.isPending && (
        <p role="status">
          {operation.variables === "inspect"
            ? "Reading the load report…"
            : "Checking equipment compatibility and sizing…"}
        </p>
      )}
      {operation.isError && (
        <p role="alert" className="text-sm text-destructive">
          {userErrorMessage(
            operation.error,
            "Could not complete the draft request. Check the inputs and try again.",
          )}
        </p>
      )}
      {draft && (
        <div className="space-y-3 border-t pt-4" aria-label="Draft result">
          <h3 className="font-semibold">
            {optionLabels[draft.option]} ·{" "}
            {draft.status === "incomplete"
              ? "Equipment review required"
              : "Preliminary equipment selection"}
          </h3>
          <p className="text-sm text-muted-foreground">
            {savedDraft ? "Saved to this lead." : "Available in this session."}{" "}
            {draft.report.address}
          </p>
          {!!draft.equipment.length && (
            <ul className="grid gap-2 sm:grid-cols-2">
              {draft.equipment.map((item) => (
                <li className="rounded-lg border p-2 text-sm" key={`${item.model}:${item.role}`}>
                  <strong>
                    {item.quantity} × {item.model}
                  </strong>{" "}
                  · {item.role.replaceAll("_", " ")}
                </li>
              ))}
            </ul>
          )}
          {!!draft.assemblies.length && (
            <details className="rounded-lg border p-3">
              <summary className="cursor-pointer font-medium">
                Zone sizing and room coverage
              </summary>
              <ul className="mt-2 space-y-2 text-sm">
                {draft.assemblies.map((assembly, index) => (
                  <li key={index}>
                    <strong>
                      {assembly.outdoorModel} · {assembly.distribution}
                    </strong>
                    <ul className="pl-3">
                      {assembly.zones.map((zone, zoneIndex) => (
                        <li key={zoneIndex}>
                          {zone.name} · Heat {loadLabel(zone.heatingBtuh)} · Cool{" "}
                          {loadLabel(zone.coolingBtuh)}
                          <p className="text-muted-foreground">
                            {zone.rooms.map(({ name, story }) => `${name} (${story})`).join(", ")}
                          </p>
                        </li>
                      ))}
                    </ul>
                  </li>
                ))}
              </ul>
            </details>
          )}
          {!!draft.review.length && (
            <details open={draft.status === "incomplete"} className="rounded-lg border p-3">
              <summary className="cursor-pointer font-medium">Engineering review checklist</summary>
              <ul className="mt-2 list-disc space-y-1 pl-5 text-sm">
                {humanWarnings(draft.review).map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            </details>
          )}
        </div>
      )}
    </section>
  );
}

function humanWarnings(warnings: string[]) {
  return [...new Set(warnings.map((warning) => warning.replaceAll("_", " ")))];
}
