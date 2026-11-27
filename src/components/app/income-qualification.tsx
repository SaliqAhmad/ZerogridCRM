import { useId, useState } from "react";
import { ContextualHelp } from "@/components/app/contextual-help";
import { CircleHelp, CircleCheck, CircleX, Users, ExternalLink } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  householdIncomeScreening,
  type HouseholdIncomeScreening,
} from "@/lib/household-income-screening";
import { incomeReference } from "@/lib/household-estimates";
import { usd } from "@/lib/proposals/pricing";

export function IncomeQualification({
  zip,
  town,
  screening,
  onSave,
}: {
  zip: string;
  town: string;
  screening?: HouseholdIncomeScreening | undefined;
  onSave?: ((size: number | null) => Promise<void>) | undefined;
}) {
  const id = useId();
  const [size, setSize] = useState(screening?.householdSize?.toString() ?? "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const parsed = size.trim() ? Number(size) : undefined;
  const valid = parsed === undefined || (Number.isInteger(parsed) && parsed >= 1 && parsed <= 50);
  const changed = (parsed ?? null) !== (screening?.householdSize ?? null);
  // Refresh display policy for old saved versions without rewriting their history.
  const result = householdIncomeScreening(zip, town, parsed);
  const covered = result.zipScreening.status === "qualified";
  const unavailable = result.zipScreening.status === "not_qualified";
  const QualificationIcon = CircleHelp;
  const rows = Array.from({ length: 8 }, (_, i) => ({
    size: i + 1,
    ...incomeReference(zip, town, i + 1),
  }));
  return (
    <section
      aria-label="Household income qualification"
      className="overflow-hidden rounded-2xl border bg-card"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b bg-muted/30 px-5 py-4">
        <h3 className="flex items-center gap-2 font-semibold">
          <Users className="size-4" /> Income & ZIP screening
          <ContextualHelp
            label="Income & ZIP screening"
            description="The property location and number of people in the household help find the relevant income range. Use it as a reference before confirming eligibility."
          />
        </h3>
        <span
          className={`inline-flex max-w-full items-start gap-1.5 rounded-xl sm:rounded-full border px-2.5 py-1 text-xs font-medium ${covered ? "border-sky-600/25 bg-sky-500/10 text-sky-900 dark:text-sky-200" : unavailable ? "border-border bg-muted text-muted-foreground" : "border-amber-600/25 bg-amber-500/10 text-amber-900 dark:text-amber-200"}`}
        >
          <QualificationIcon className="mt-0.5 size-3.5 shrink-0" /> {result.zipScreening.label}
        </span>
      </div>
      <div className="space-y-4 p-3 sm:p-5">
        <div className="grid gap-4 sm:grid-cols-[160px_1fr]">
          <label htmlFor={id} className="text-sm font-medium">
            People in household
            <input
              id={id}
              type="number"
              min={1}
              max={50}
              step={1}
              inputMode="numeric"
              placeholder="Not provided"
              value={size}
              onChange={(event) => {
                setSize(event.target.value);
                setError("");
              }}
              className="mt-2 h-10 w-full rounded-lg border bg-background px-3"
              disabled={saving}
            />
            <span className="mt-1 block text-xs font-normal text-muted-foreground">
              Optional · never inferred from property units
            </span>
          </label>
          <div className="rounded-xl bg-muted/40 p-4">
            <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
              {zip || "ZIP unavailable"} · {town || "Town unavailable"}
            </p>
            {result.reference.range ? (
              <>
                <p className="mt-1 text-xl font-semibold tabular-nums">
                  {usd(result.reference.range.lower)}–{usd(result.reference.range.upper)}
                </p>
                <p className="mt-1 text-xs text-muted-foreground">
                  Annual income reference · {parsed} {parsed === 1 ? "person" : "people"} · amounts
                  from supplied PDF
                </p>
              </>
            ) : (
              <p className="mt-2 text-sm text-muted-foreground">{result.reason}</p>
            )}
          </div>
        </div>
        <p className="text-sm text-muted-foreground">
          ZIP screening indicates a reference-list match only; it is not a qualification decision.
          The chart is an annual income reference, not this household’s actual income or verified
          Turnkey eligibility. General Rebates is the default workflow. Program approval requires
          verified income and applicable program rules.
        </p>
        {!valid && (
          <p role="alert" className="text-sm text-destructive">
            Enter a whole number from 1 to 50, or leave blank.
          </p>
        )}
        {changed && onSave && (
          <Button
            size="sm"
            variant="outline"
            disabled={saving || !valid}
            onClick={async () => {
              setSaving(true);
              setError("");
              try {
                await onSave(parsed ?? null);
              } catch {
                setError(
                  "Household size was not confirmed saved. Retry or refresh the estimate history.",
                );
              } finally {
                setSaving(false);
              }
            }}
          >
            {saving ? "Saving…" : "Save household size to history"}
          </Button>
        )}
        {changed && !onSave && (
          <p className="text-xs text-muted-foreground">
            Reference preview only · this does not change the saved estimate.
          </p>
        )}
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
        {covered ? (
          <section
            aria-label="Annual income reference chart"
            className="rounded-lg border p-3 text-sm"
          >
            <h4 className="font-medium">Annual income reference chart</h4>
            <table className="mt-3 w-full text-sm">
              <caption className="mb-2 text-left text-xs text-muted-foreground">
                Annual amounts as listed in the supplied PDF · program year and eligibility cutoff
                not specified
              </caption>
              <thead>
                <tr className="border-b">
                  <th scope="col" className="pb-2 text-left font-medium">
                    People
                  </th>
                  <th scope="col" className="pb-2 text-right font-medium">
                    Annual income reference
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr
                    key={row.size}
                    className={`border-b last:border-0 ${parsed === row.size ? "bg-primary/5 font-semibold" : ""}`}
                  >
                    <td className="py-2">
                      {row.size}
                      {parsed === row.size && (
                        <span className="ml-2 text-xs font-normal">Selected household</span>
                      )}
                    </td>
                    <td className="py-2 text-right tabular-nums">
                      {row.range
                        ? `${usd(row.range.lower)}–${usd(row.range.upper)}`
                        : "Reference unavailable"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        ) : (
          <div className="rounded-lg border bg-muted/30 p-4 text-sm">
            <p className="font-medium">
              {unavailable
                ? "No annual income reference for this ZIP"
                : "Income reference requires review"}
            </p>
            <p className="mt-1 text-muted-foreground">
              {unavailable
                ? "The reference list contains no income amounts for this location. No amounts have been estimated or substituted from another town."
                : result.zipScreening.reason}
            </p>
          </div>
        )}
        <a
          href="https://www.masssave.com/en/residential/rebates-offers-services/income-based-offers/save-with-enhanced-incentives"
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1 text-xs font-medium underline underline-offset-4"
        >
          Verify current Mass Save requirements <ExternalLink className="size-3" />
        </a>
      </div>
    </section>
  );
}
