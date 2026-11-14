import { DocumentHeader } from "./DocumentHeader";
import { tierTotals, usd } from "@/lib/proposals/pricing";
import { useStore } from "@/lib/proposals/store";

export function QuoteDocument() {
  const { quote: q, settings } = useStore();
  const tiers = q.mode === "single" ? q.tiers.slice(0, 1) : q.tiers;

  return (
    <article className="brand-document quote-document space-y-6 bg-card p-8 text-[13px] leading-relaxed text-card-foreground">
      <DocumentHeader title="Heat Pump & HVAC Proposal" />
      <section className="grid grid-cols-1 gap-6 sm:grid-cols-2 print:grid-cols-2">
        <div>
          <h3 className="text-xs font-bold uppercase text-muted-foreground">Prepared for</h3>
          <p className="font-semibold">{q.customer.name}</p>
          <p>{q.customer.address}</p>
          <p>{q.customer.city}</p>
          <p>{q.customer.email}</p>
        </div>
        <div>
          <h3 className="text-xs font-bold uppercase text-muted-foreground">
            Sales representative
          </h3>
          <p className="font-semibold">{settings.rep.name || "ZeroGrid LLC"}</p>
          <p>{settings.rep.phone}</p>
          <p>{settings.rep.email}</p>
        </div>
      </section>
      <section className="print-keep">
        <h3 className="text-sm font-bold">System options</h3>
        <table className="w-full table-fixed">
          <thead>
            <tr>
              <th className="w-1/4 text-left">Investment</th>
              {tiers.map((t) => (
                <th key={t.id} className="text-right">
                  {t.name}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {[
              [
                "Contract price",
                (t: (typeof tiers)[number]) => usd(tierTotals(t, settings).subtotal),
              ],
              [
                "Mass Save estimate",
                (t: (typeof tiers)[number]) => usd(tierTotals(t, settings).massSave),
              ],
              [
                "Federal 25C estimate",
                (t: (typeof tiers)[number]) => usd(tierTotals(t, settings).fed),
              ],
              ["Net investment", (t: (typeof tiers)[number]) => usd(tierTotals(t, settings).net)],
            ].map(([label, value]) => (
              <tr key={String(label)}>
                <td>{String(label)}</td>
                {tiers.map((t) => (
                  <td key={t.id} className="text-right font-mono">
                    {typeof value === "function" ? value(t) : ""}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </section>
      {tiers.map((t) => (
        <section className="print-items" key={t.id}>
          <h3 className="font-semibold">
            {t.name}
            {q.selectedTierId === t.id ? " · Selected option" : ""}
          </h3>
          <p className="mb-3 text-muted-foreground">{t.tagline}</p>
          <ul className="space-y-1">
            {t.items.map((i) => (
              <li key={i.uid}>
                {i.qty} × {i.name}
                {i.detail ? ` — ${i.detail}` : ""}
              </li>
            ))}
          </ul>
        </section>
      ))}
      <section>
        <h3 className="font-semibold">Scope of work</h3>
        <p>{q.scope}</p>
        {q.notes && <p className="mt-3">Notes / exclusions: {q.notes}</p>}
      </section>
      <p className="print-keep text-[11px] text-muted-foreground">
        Incentives are estimates, subject to eligibility and approval, and do not reduce the
        contract balance. This proposal is not a signed installation agreement.
      </p>
      <footer className="border-t pt-4 font-mono text-[10px] text-muted-foreground">
        ZeroGrid LLC · {q.number} · HVAC proposal
      </footer>
    </article>
  );
}
