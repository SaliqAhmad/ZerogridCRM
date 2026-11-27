import { Check, Leaf, Landmark, CreditCard } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Field } from "./Fields";
import { Feedback } from "./Feedback";
import { updateTier } from "./EquipmentBuilder";
import { financing, tierTotals, usd } from "@/lib/proposals/pricing";
import { setQuote, useStore } from "@/lib/proposals/store";
import type { Tier, MassSaveTier } from "@/lib/proposals/types";

export function IncentivesStep({
  tier,
  onTier,
}: {
  tier: Tier;
  onTier: (id: string) => void;
}) {
  const { quote, settings } = useStore();
  const tiers = quote.mode === "single" ? quote.tiers.slice(0, 1) : quote.tiers;
  const total = tierTotals(tier, settings);

  return (
    <div className="space-y-7">
      {quote.mode === "gbb" && !tiers.some((t) => t.id === quote.selectedTierId) && (
        <Feedback
          kind="info"
          title="Your options are ready to compare"
        >
          Choose the system to include in your agreement. You can still adjust incentives and
          payment preferences.
        </Feedback>
      )}

      {quote.selectedTierId && (
        <p
          role="status"
          className="flex items-center gap-2 text-sm font-semibold text-success"
        >
          <Check className="size-4" />
          {tiers.find((t) => t.id === quote.selectedTierId)?.name} selected for your agreement
        </p>
      )}

      {quote.mode === "gbb" && (
        <div className="flex gap-2" role="tablist" aria-label="Incentive tiers">
          {tiers.map((t) => (
            <Button
              key={t.id}
              role="tab"
              aria-selected={t.id === tier.id}
              variant={t.id === tier.id ? "default" : "ghost"}
              onClick={() => onTier(t.id)}
            >
              {t.name}
            </Button>
          ))}
        </div>
      )}

      <section className="grid gap-6 border-b pb-6 md:grid-cols-2">
        <div className="space-y-4">
          <h3 className="flex items-center gap-2 font-semibold">
            <Leaf className="size-5 text-success" />
            Mass Save · {tier.name}
          </h3>
          <Field label="Rebate category">
            <select
              className="field"
              value={tier.massSave}
              onChange={(e) =>
                updateTier(tier.id, (t) => ({ ...t, massSave: e.target.value as MassSaveTier }))
              }
            >
              <option value="none">No rebate</option>
              <option value="basic">
                Basic · {usd(settings.rebates.basicPerTon)} / ton
              </option>
              <option value="partial">
                Partial-home · {usd(settings.rebates.partialPerTon)} / ton
              </option>
              <option value="whole">
                Whole-home · {usd(settings.rebates.wholeHome)}
              </option>
            </select>
          </Field>
          <div className="flex items-center justify-between bg-secondary p-4">
            <span className="text-sm">{total.tons} tons · Estimated rebate</span>
            <strong className="font-mono text-xl text-success">{usd(total.massSave)}</strong>
          </div>
          <p className="text-xs text-muted-foreground">
            Utility: {quote.utilityProvider || "Not provided"}. Eligibility, qualifying equipment and
            program approval must be verified.
          </p>
        </div>

        <div className="space-y-4">
          <h3 className="flex items-center gap-2 font-semibold">
            <Landmark className="size-5 text-foreground" />
            Federal 25C tax credit
          </h3>
          <label className="flex items-center gap-3 text-sm">
            <input
              type="checkbox"
              className="size-4 accent-primary"
              checked={tier.fed25c}
              onChange={(e) => updateTier(tier.id, (t) => ({ ...t, fed25c: e.target.checked }))}
            />
            Include estimated tax credit
          </label>
          <div className="flex justify-between bg-secondary p-4">
            <span className="text-sm">Estimated credit</span>
            <strong className="font-mono text-xl text-success">{usd(total.fed)}</strong>
          </div>
          <p className="text-xs text-muted-foreground">
            Estimate using saved program settings. Confirm current tax-year eligibility with a tax
            professional. Incentives do not reduce the contract balance.
          </p>
        </div>
      </section>

      <section className="space-y-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h3 className="text-lg font-bold">
            {quote.mode === "gbb" ? "Compare your options" : "Your investment"}
          </h3>
          <span className="text-xs text-muted-foreground">
            Estimated savings · subject to eligibility
          </span>
        </div>
        <div className="overflow-x-auto">
          <div className={`grid gap-4 ${tiers.length > 1 ? "min-w-[660px] grid-cols-3" : ""}`}>
            {tiers.map((t) => {
              const v = tierTotals(t, settings);
              const heat = financing({ ...quote, financing: "heat" }, v.subtotal, settings);
              const loan = financing({ ...quote, financing: "loan" }, v.subtotal, settings);
              const selected = quote.selectedTierId === t.id;
              return (
                <article
                  key={t.id}
                  className={`overflow-hidden rounded-lg border bg-card ${
                    selected ? "border-primary ring-1 ring-primary" : ""
                  }`}
                >
                  <div className="min-h-32 border-b bg-secondary/50 p-4">
                    <div className="flex justify-between">
                      <h4 className="text-xl font-bold">{t.name}</h4>
                      {selected && <Check className="size-5 text-success" />}
                    </div>
                    <p className="mt-2 min-h-10 text-sm text-muted-foreground">
                      {t.tagline || "Custom system"}
                    </p>
                  </div>
                  <div className="space-y-3 p-4 text-sm">
                    <p className="min-h-16 break-words text-xs text-muted-foreground">
                      {t.items
                        .filter((i) => i.kind === "equipment")
                        .map((i) => `${i.qty} × ${i.name}`)
                        .join(" · ") || "No equipment added"}
                    </p>
                    <Metric label="Contract price" value={usd(v.subtotal)} />
                    <Metric label="Mass Save savings" value={`−${usd(v.massSave)}`} savings />
                    <Metric label="Federal credit" value={`−${usd(v.fed)}`} savings />
                    <div className="border-y py-3">
                      <p className="text-xs text-muted-foreground">Net investment</p>
                      <p className="mt-1 font-display text-2xl font-bold">{usd(v.net)}</p>
                    </div>
                    <Metric label="HEAT Loan · 0%" value={`${usd(heat.monthly, true)}/mo`} />
                    <Metric label={`Standard · ${quote.apr}%`} value={`${usd(loan.monthly, true)}/mo`} />
                    <p className="text-xs text-muted-foreground">
                      Based on {quote.depositPct}% deposit
                    </p>
                    <Button
                      className="w-full"
                      variant={selected ? "secondary" : "default"}
                      disabled={!t.items.some((i) => i.kind === "equipment")}
                      onClick={() => {
                        setQuote((q) => ({ ...q, selectedTierId: t.id }));
                        onTier(t.id);
                      }}
                    >
                      <Check className="mr-1.5 size-4" />
                      {selected ? "Selected tier" : "Select This Tier"}
                    </Button>
                  </div>
                </article>
              );
            })}
          </div>
        </div>
      </section>

      <section className="space-y-4 border-t pt-6">
        <h3 className="flex items-center gap-2 text-lg font-bold">
          <CreditCard className="size-5 text-foreground" />
          Payment preference
        </h3>
        <div className="flex flex-wrap gap-2">
          {(
            [
              ["cash", "Cash / check"],
              ["heat", "Mass Save 0% HEAT Loan"],
              ["loan", "Standard loan"],
            ] as const
          ).map(([id, label]) => (
            <Button
              key={id}
              variant={quote.financing === id ? "default" : "outline"}
              onClick={() => setQuote((q) => ({ ...q, financing: id }))}
            >
              {label}
            </Button>
          ))}
        </div>
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Deposit (%)">
            <input
              className="field"
              min={0}
              max={100}
              type="number"
              value={quote.depositPct}
              onChange={(e) =>
                setQuote((q) => ({
                  ...q,
                  depositPct: Math.min(100, Math.max(0, Number(e.target.value))),
                }))
              }
            />
          </Field>
          <Field label="Standard loan APR (%)">
            <input
              className="field"
              type="number"
              min={0}
              step="0.01"
              value={quote.apr}
              onChange={(e) =>
                setQuote((q) => ({ ...q, apr: Math.max(0, Number(e.target.value)) }))
              }
            />
          </Field>
          <Field label="Standard loan term">
            <select
              className="field"
              value={quote.termMonths}
              onChange={(e) => setQuote((q) => ({ ...q, termMonths: Number(e.target.value) }))}
            >
              {Array.from(new Set([60, 84, 120, quote.termMonths]))
                .sort((a, b) => a - b)
                .map((m) => (
                  <option key={m} value={m}>
                    {m} months
                  </option>
                ))}
            </select>
          </Field>
        </div>
        <p className="text-xs text-muted-foreground">
          HEAT Loan: 0% up to {usd(settings.heatLoanMax)} over {settings.heatLoanMonths / 12} years.
          Loan payments exclude rebates and tax credits; financing requires lender approval.
        </p>
      </section>
    </div>
  );
}

export function Metric({
  label,
  value,
  savings = false,
}: {
  label: string;
  value: string;
  savings?: boolean;
}) {
  return (
    <div className={`flex items-center justify-between gap-3 ${savings ? "text-success" : ""}`}>
      <span>{label}</span>
      <span className="shrink-0 font-mono font-medium">{value}</span>
    </div>
  );
}
