import { FileText, DollarSign, TrendingUp, FileCheck2 } from "lucide-react";
import { formatCurrency } from "@/lib/active-org";
export function ProposalSummary({
  count,
  accepted,
  financial,
  gross,
  net,
}: {
  count: number;
  accepted: number;
  financial: boolean;
  gross: number;
  net: number;
}) {
  const cards = [
    {
      label: "Total proposals",
      value: String(count),
      note: "Active and saved proposals",
      Icon: FileText,
    },
    ...(financial
      ? [
          {
            label: "Gross pipeline",
            value: formatCurrency(gross),
            note: "Total contract price",
            Icon: DollarSign,
          },
          {
            label: "Net after incentives",
            value: formatCurrency(net),
            note: "Estimated customer net cost",
            Icon: TrendingUp,
          },
        ]
      : []),
    {
      label: "Accepted / signed",
      value: String(accepted),
      note: `${count ? Math.round((accepted / count) * 100) : 0}% close rate`,
      Icon: FileCheck2,
    },
  ];
  return (
    <section
      aria-label="Proposal overview"
      className={`grid gap-4 sm:grid-cols-2 ${financial ? "xl:grid-cols-4" : ""}`}
    >
      {cards.map(({ label, value, note, Icon }) => (
        <div key={label} className="rounded-xl border bg-card p-4 shadow-xs">
          <div className="flex items-center justify-between gap-2 text-muted-foreground">
            <span className="text-xs font-medium uppercase tracking-wider">{label}</span>
            <Icon className="size-4" />
          </div>
          <p className="mt-2 text-2xl font-bold tabular-nums">{value}</p>
          <p className="mt-0.5 text-xs text-muted-foreground">{note}</p>
        </div>
      ))}
    </section>
  );
}
