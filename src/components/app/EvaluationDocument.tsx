import type { Ref } from "react";
import { BrandedDocumentHeader } from "@/components/proposals/DocumentHeader";
import type { EstimateVersion } from "@/lib/household-estimates";
import { retailFromCost, usd } from "@/lib/proposals/pricing";
import type { Settings } from "@/lib/proposals/types";

const money = (amount: number) => usd(amount, true);

export function EvaluationDocument({
  version,
  company,
  documentRef,
}: {
  version: EstimateVersion;
  company?: Settings["company"] | undefined;
  documentRef: Ref<HTMLElement>;
}) {
  const { inputs, results, pricing, property, propertyRetrievedAt } = version.payload;
  const parcel = property.properties;
  const versionLabel = `Version ${version.version}`;
  const date = new Date(version.created_at);
  const costRows = [
    ["Equipment and add-ons", money(results.equipment)],
    ["Installation labor", money(results.labor)],
    ["Estimated installed price", money(results.installedPrice)],
    ["Verified incentives", money(results.verifiedIncentives)],
    ["Net installation estimate", money(results.netInvestment)],
  ];
  const savingsRows = [
    ["Current annual operating cost", money(inputs.currentAnnualCost)],
    ["Projected annual operating cost", money(inputs.proposedAnnualCost)],
    ["Estimated annual operating savings", money(results.annualSavings)],
    [
      "Simple payback",
      results.simplePaybackYears === null ? "Unavailable" : `${results.simplePaybackYears} years`,
    ],
  ];
  return (
    <article
      ref={documentRef}
      className="brand-document space-y-6 bg-card p-8 text-[13px] leading-relaxed text-card-foreground"
    >
      <BrandedDocumentHeader
        title="Preliminary Property Estimation"
        label="ZeroGrid estimates"
        reference={versionLabel}
        date={date}
        {...(company ? { company } : {})}
      />
      <section className="grid grid-cols-2 gap-6">
        <div>
          <h3>Property information</h3>
          <p className="font-semibold">{parcel.address || "Address unavailable"}</p>
          <p>{[parcel.town, "MA", parcel.zip].filter(Boolean).join(" ")}</p>
          {inputs.householdType === "unit" && <p>Unit {inputs.unit}</p>}
          <p>{parcel.useDescription || parcel.useCode}</p>
          {parcel.buildingArea != null && (
            <p>Recorded building area · {parcel.buildingArea.toLocaleString("en-US")} sq ft</p>
          )}
          {parcel.yearBuilt != null && <p>Year built · {parcel.yearBuilt}</p>}
        </div>
        <div>
          <h3>Heating scope</h3>
          <p className="whitespace-pre-wrap font-semibold">{inputs.scope}</p>
          {inputs.existingHeating && (
            <p className="mt-2">
              Confirmed existing heat · {inputs.existingHeating.fuel} ·{" "}
              {inputs.existingHeating.type}
            </p>
          )}
        </div>
      </section>
      <EvaluationTable title="Estimated investment" rows={costRows} />
      <EvaluationTable title="Operating cost comparison" rows={savingsRows} />
      <section>
        <h3>Equipment and installation scope</h3>
        <table className="w-full text-left">
          <thead>
            <tr>
              <th scope="col">Item</th>
              <th scope="col" className="text-right">
                Qty
              </th>
              <th scope="col" className="text-right">
                Equipment / add-on total
              </th>
            </tr>
          </thead>
          <tbody>
            {pricing.items.map((item) => (
              <tr key={item.uid}>
                <td>{item.name}</td>
                <td className="text-right font-mono">{item.qty}</td>
                <td className="text-right font-mono">
                  {money(
                    (item.fixedPrice ?? retailFromCost(item.unitCost, pricing.marginPct)) *
                      item.qty,
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
      <section className="space-y-1">
        <h3>Basis of estimate</h3>
        <p>Current cost source · {inputs.currentCostSource}</p>
        <p>Projected cost source · {inputs.proposedCostSource}</p>
        {inputs.existingHeating && <p>Existing heating source · {inputs.existingHeating.source}</p>}
        {inputs.incentiveMode === "verified" && (
          <p>Incentive evidence · {inputs.incentiveEvidence}</p>
        )}
        <p>
          Property record retrieved {new Date(propertyRetrievedAt).toLocaleDateString("en-US")}.
        </p>
        <p className="mt-2 text-muted-foreground">
          Preliminary estimate. Confirm equipment, site conditions, and pricing before issuing a
          proposal. Simple payback excludes financing, maintenance, inflation, and future rate
          changes.
        </p>
      </section>
      <footer className="border-t pt-4 font-mono text-[10px] text-muted-foreground">
        {company?.name || "ZeroGrid LLC"} · Property estimation · {versionLabel}
      </footer>
    </article>
  );
}

function EvaluationTable({ title, rows }: { title: string; rows: string[][] }) {
  return (
    <section className="print-keep">
      <h3>{title}</h3>
      <table className="w-full">
        <tbody>
          {rows.map(([label, value]) => (
            <tr key={label}>
              <td>{label}</td>
              <td className="text-right font-mono">{value}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
