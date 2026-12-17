import { Link } from "@tanstack/react-router";
import { Printer } from "lucide-react";
import { Button } from "@/components/ui/button";
import { financing, lineRetail, tierTotals, usd } from "@/lib/proposals/pricing";
import type { Quote, Settings } from "@/lib/proposals/types";
import { BrandedDocumentHeader } from "./DocumentHeader";
import { Feedback } from "./Feedback";
import { useBrandedPrint } from "@/hooks/use-branded-print";
import { validateStep } from "@/lib/proposals/quote-validation";
import { useRef, useState } from "react";

const addBusinessDays = (iso: string, n: number) => {
  const d = new Date(iso + "T12:00:00");
  while (n > 0) {
    d.setDate(d.getDate() + 1);
    if (d.getDay() !== 0 && d.getDay() !== 6) n--;
  }
  return d.toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" });
};

export function AgreementDocument({
  quote,
  settings: s,
  embedded = false,
}: {
  quote: Quote;
  settings: Settings;
  embedded?: boolean;
}) {
  const [edits, setEdits] = useState<Partial<Pick<Quote, "scope" | "notes">>>({});
  const q = embedded ? quote : { ...quote, ...edits };
  const agreement = useRef<HTMLElement>(null);
  const { print, printing, printError } = useBrandedPrint();
  const [attempted, setAttempted] = useState(false);
  const errors = attempted ? validateStep(q, s, 3) : {};

  const exportAgreement = () => {
    setAttempted(true);
    if (agreement.current && !Object.keys(validateStep(q, s, 3)).length)
      void print(agreement.current);
  };

  const tier =
    q.tiers.find((t) => t.id === q.selectedTierId) ??
    (q.mode === "single" ? (q.tiers[0] ?? null) : null);

  if (!tier)
    return (
      <div className="mx-auto max-w-xl px-4 py-16 text-center">
        <Feedback title="Your agreement is waiting for a system">
          Select an option in the quote wizard to prepare your ZeroGrid installation agreement.
        </Feedback>
        <Link
          to="/proposals/builder"
          className="mt-6 inline-block rounded-md bg-primary px-4 py-2 font-semibold text-primary-foreground"
        >
          Back to proposal builder
        </Link>
      </div>
    );

  const t = tierTotals(tier, s);
  const f = financing(q, t.subtotal, s);
  const c = s.company;
  const date = new Date(q.date + "T12:00:00").toLocaleDateString("en-US", {
    month: "long",
    day: "numeric",
    year: "numeric",
  });
  const cancelBy = addBusinessDays(q.date, 3);
  const finLabel =
    q.financing === "heat"
      ? `Mass Save HEAT Loan — 0% APR, ${f.months} months`
      : q.financing === "loan"
        ? `Installment loan — ${f.apr}% APR, ${f.months} months`
        : "Cash / check";

  return (
    <div
      className={embedded ? "print:p-0" : "mx-auto max-w-4xl px-4 py-6 print:max-w-none print:p-0"}
    >
      {!embedded && (
        <div className="no-print mb-4 flex flex-wrap items-center gap-3 rounded-xl border bg-card p-3">
          <label className="flex-1 text-sm">
            Scope of work
            <textarea
              rows={2}
              className="field mt-1"
              value={q.scope}
              onChange={(e) => setEdits((current) => ({ ...current, scope: e.target.value }))}
            />
          </label>
          <label className="flex-1 text-sm">
            Notes / exclusions
            <textarea
              rows={2}
              className="field mt-1"
              value={q.notes}
              onChange={(e) => setEdits((current) => ({ ...current, notes: e.target.value }))}
            />
          </label>
          <Button disabled={printing} onClick={exportAgreement} size="lg">
            <Printer className="mr-1.5 h-5 w-5" />
            {printing ? "Preparing document…" : "Save as PDF / Print"}
          </Button>
        </div>
      )}

      {Object.keys(errors).length > 0 && (
        <Feedback kind="error" title="Review your proposal before printing">
          <ul className="list-disc pl-4">
            {Object.entries(errors).map(([key, error]) => (
              <li key={key}>{error}</li>
            ))}
          </ul>
        </Feedback>
      )}
      {printing && (
        <Feedback kind="loading" title="Preparing your agreement">
          Loading ZeroGrid typography and logo.
        </Feedback>
      )}
      {printError && (
        <Feedback
          kind="error"
          title="Document not ready"
          action="Try again"
          onAction={exportAgreement}
        >
          {printError}
        </Feedback>
      )}

      <article
        ref={agreement}
        className="brand-document space-y-6 rounded-lg border bg-card p-8 text-[13px] leading-relaxed text-card-foreground print:rounded-none print:border-0 print:p-0"
      >
        <BrandedDocumentHeader
          title="Home Improvement Contract"
          label="ZeroGrid proposals"
          reference={`No. ${q.number}`}
          date={new Date(`${q.date}T12:00:00`)}
          company={s.company}
        />

        <section className="print-keep grid grid-cols-1 gap-6 sm:grid-cols-2 print:grid-cols-2">
          <div>
            <h3 className="mb-1 text-xs font-bold uppercase text-muted-foreground">
              Customer / Job site
            </h3>
            <p className="font-semibold">{q.customer.name || "—"}</p>
            <p>{q.customer.address}</p>
            <p>{q.customer.city}</p>
            <p>{[q.customer.phone, q.customer.email].filter(Boolean).join(" · ")}</p>
          </div>
          <div>
            <h3 className="mb-1 text-xs font-bold uppercase text-muted-foreground">
              Sales representative
            </h3>
            <p className="font-semibold">{s.rep.name || "—"}</p>
            <p>{[s.rep.phone, s.rep.email].filter(Boolean).join(" · ")}</p>
          </div>
        </section>

        <section
          className={tier.items.length > 12 ? "print-items print-long-table" : "print-items"}
        >
          <h3 className="mb-1 font-display text-base font-extrabold">
            Selected system: {tier.name}
            {tier.tagline && ` — ${tier.tagline}`}
          </h3>
          <table className="w-full border-collapse">
            <thead>
              <tr className="border-b-2 border-foreground text-left text-xs uppercase">
                <th className="py-1">Qty</th>
                <th>Item</th>
                <th className="text-right">Amount</th>
              </tr>
            </thead>
            <tbody>
              {tier.items.map((li) => (
                <tr key={li.uid} className="border-b align-top">
                  <td className="w-12 py-1">{li.qty}</td>
                  <td>
                    <span className="font-semibold">{li.name}</span>
                    {li.kind === "equipment" && (
                      <span className="text-muted-foreground"> — {li.detail}</span>
                    )}
                  </td>
                  <td className="text-right font-mono">{usd(lineRetail(li, s) * li.qty, true)}</td>
                </tr>
              ))}
            </tbody>
            <tbody className="print-totals">
              <tr className="border-b">
                <td />
                <td className="py-1">Installation labor</td>
                <td className="text-right font-mono">{usd(t.labor, true)}</td>
              </tr>
              <tr className="font-bold">
                <td />
                <td className="py-1 text-right">Total contract price</td>
                <td className="text-right font-mono text-base">{usd(t.subtotal, true)}</td>
              </tr>
            </tbody>
          </table>
        </section>

        {(q.startDate || q.completionDate) && (
          <section className="print-keep grid grid-cols-1 gap-6 sm:grid-cols-2 print:grid-cols-2">
            <p>
              <strong>Estimated start:</strong>{" "}
              {q.startDate
                ? new Date(`${q.startDate}T12:00:00`).toLocaleDateString("en-US", {
                    month: "short",
                    day: "numeric",
                    year: "numeric",
                  })
                : "To be agreed"}
            </p>
            <p>
              <strong>Estimated completion:</strong>{" "}
              {q.completionDate
                ? new Date(`${q.completionDate}T12:00:00`).toLocaleDateString("en-US", {
                    month: "short",
                    day: "numeric",
                    year: "numeric",
                  })
                : "To be agreed"}
            </p>
          </section>
        )}

        <section>
          <h3 className="mb-1 font-display text-base font-extrabold">Scope of work</h3>
          <p>{q.scope}</p>
          {q.notes && (
            <p className="mt-2">
              <span className="font-semibold">Notes / exclusions:</span> {q.notes}
            </p>
          )}
        </section>

        <section className="print-disclosures grid grid-cols-1 gap-6 sm:grid-cols-2 print:grid-cols-2">
          <div>
            <h3 className="mb-1 font-display text-base font-extrabold">Estimated incentives</h3>
            <table className="w-full">
              <tbody>
                <tr>
                  <td>
                    Mass Save heat pump rebate ({tier.massSave === "none" ? "n/a" : tier.massSave},{" "}
                    {t.tons} ton)
                  </td>
                  <td className="text-right font-mono">{usd(t.massSave)}</td>
                </tr>
                <tr>
                  <td>Federal 25C tax credit</td>
                  <td className="text-right font-mono">{usd(t.fed)}</td>
                </tr>
                <tr className="border-t font-bold">
                  <td>Est. net cost after incentives</td>
                  <td className="text-right font-mono">{usd(t.net)}</td>
                </tr>
              </tbody>
            </table>
            <p className="mt-1 text-[11px] text-muted-foreground">
              Incentives are estimates, paid to or claimed by the customer, subject to program
              eligibility, and are not deducted from the contract price.
            </p>
          </div>
          <div>
            <h3 className="mb-1 font-display text-base font-extrabold">Payment terms</h3>
            <table className="w-full">
              <tbody>
                <tr>
                  <td>Method</td>
                  <td className="text-right">{finLabel}</td>
                </tr>
                <tr>
                  <td>Deposit due at signing ({q.depositPct}%)</td>
                  <td className="text-right font-mono">{usd(f.deposit, true)}</td>
                </tr>
                {f.financed > 0 && (
                  <tr>
                    <td>Amount financed</td>
                    <td className="text-right font-mono">{usd(f.financed, true)}</td>
                  </tr>
                )}
                {f.monthly > 0 && (
                  <tr>
                    <td>Est. monthly payment</td>
                    <td className="text-right font-mono">{usd(f.monthly, true)}</td>
                  </tr>
                )}
                <tr className="border-t font-bold">
                  <td>Balance due at completion</td>
                  <td className="text-right font-mono">{usd(f.dueAtCompletion, true)}</td>
                </tr>
              </tbody>
            </table>
            <p className="mt-1 text-[11px] text-muted-foreground">
              Financing subject to lender approval; final terms are set by the lender.
            </p>
          </div>
        </section>

        <section className="print-keep rounded-lg border-2 border-foreground p-4">
          <h3 className="font-display text-base font-extrabold uppercase">
            Notice of buyer's right to cancel
          </h3>
          <p>
            You, the buyer, may cancel this transaction at any time prior to midnight of the third
            business day after the date of this transaction (<strong>{cancelBy}</strong>). See the
            attached Notice of Cancellation form for an explanation of this right. (Massachusetts
            General Laws Chapter 93, Section 48; 16 CFR Part 429.)
          </p>
        </section>

        <section className="print-keep">
          <h3 className="mb-1 font-display text-base font-extrabold">Terms</h3>
          <ol className="list-decimal space-y-1 pl-5 text-[12px]">
            <li>
              Work will be performed in a workmanlike manner per manufacturer instructions and
              applicable Massachusetts codes. Permits are included unless noted.
            </li>
            <li>
              Equipment carries the manufacturer's warranty when registered; contractor warrants
              installation labor for one (1) year from completion.
            </li>
            <li>
              Changes to the scope must be agreed in writing by both parties via change order.
            </li>
            <li>
              Concealed conditions (e.g., asbestos, structural, electrical service upgrades) are
              excluded unless listed and may require a change order.
            </li>
            <li>Title to equipment passes to the customer upon payment in full.</li>
          </ol>
        </section>

        <section className="print-keep grid grid-cols-1 gap-10 sm:grid-cols-2 print:grid-cols-2 pt-6">
          {[
            `Customer: ${q.customer.name || "Customer"}`,
            `${c.name} — ${s.rep.name || "Authorized representative"}`,
          ].map((who) => (
            <div key={who}>
              <div className="h-10 border-b border-foreground" />
              <p className="text-xs">{who}</p>
              <div className="mt-6 h-6 border-b border-foreground" />
              <p className="text-xs">Date</p>
            </div>
          ))}
        </section>

        <section className="print-break rounded-lg border-2 border-dashed border-foreground p-5">
          <h3 className="text-center font-display text-lg font-extrabold uppercase">
            Notice of Cancellation
          </h3>
          <p className="text-center">Date of transaction: {date}</p>
          <div className="mt-3 space-y-2 text-[12px]">
            <p>
              You may cancel this transaction, without any penalty or obligation, within three
              business days from the above date.
            </p>
            <p>
              If you cancel, any property traded in, any payments made by you under the contract or
              sale, and any negotiable instrument executed by you will be returned within ten
              business days following receipt by the seller of your cancellation notice, and any
              security interest arising out of the transaction will be cancelled.
            </p>
            <p>
              If you cancel, you must make available to the seller at your residence, in
              substantially as good condition as when received, any goods delivered to you under
              this contract or sale; or you may, if you wish, comply with the instructions of the
              seller regarding the return shipment of the goods at the seller's expense and risk.
            </p>
            <p>
              If you do make the goods available to the seller and the seller does not pick them up
              within twenty days of the date of your notice of cancellation, you may retain or
              dispose of the goods without any further obligation. If you fail to make the goods
              available to the seller, or if you agree to return the goods to the seller and fail to
              do so, then you remain liable for performance of all obligations under the contract.
            </p>
            <p>
              To cancel this transaction, mail or deliver a signed and dated copy of this
              cancellation notice or any other written notice to{" "}
              <strong>
                {c.name}, {c.address}, {c.city}
              </strong>{" "}
              not later than midnight of <strong>{cancelBy}</strong>.
            </p>
            <p className="pt-2 font-semibold">I hereby cancel this transaction.</p>
          </div>
          <div className="print-keep mt-6 grid grid-cols-1 sm:grid-cols-2 print:grid-cols-2 gap-10">
            <div>
              <div className="h-8 border-b border-foreground" />
              <p className="text-xs">Buyer's signature</p>
            </div>
            <div>
              <div className="h-8 border-b border-foreground" />
              <p className="text-xs">Date</p>
            </div>
          </div>
        </section>
      </article>
    </div>
  );
}
