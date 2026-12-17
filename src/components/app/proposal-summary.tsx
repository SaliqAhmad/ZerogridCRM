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
      className={`grid grid-cols-2 gap-2 sm:gap-4 ${financial ? "xl:grid-cols-4" : ""}`}
    >
      {cards.map(({ label, value, note, Icon }) => (
        <div key={label} className="min-w-0 rounded-xl border bg-card p-3 sm:p-4 sm:shadow-xs">
          <div className="flex items-center justify-between gap-2 text-muted-foreground">
            <span className="text-xs font-medium sm:uppercase sm:tracking-wider">{label}</span>
            <Icon className="hidden size-4 shrink-0 sm:block" aria-hidden="true" />
          </div>
          <p className="mt-1 break-words text-lg font-semibold tabular-nums sm:mt-2 sm:text-2xl sm:font-bold">
            {value}
          </p>
          <p className="mt-0.5 hidden text-xs text-muted-foreground sm:block">{note}</p>
        </div>
      ))}
    </section>
  );
}
