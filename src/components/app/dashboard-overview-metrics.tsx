import { CircleDollarSign, Contact, Target, TrendingUp, type LucideIcon } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { formatCurrency } from "@/lib/active-org";
import { countLabel } from "@/lib/count-label";
import type { DashboardData } from "@/lib/orgs.functions";

export function DashboardOverviewMetrics({ totals }: { totals: DashboardData["totals"] }) {
  return (
    <div
      className={`grid grid-cols-2 gap-2 sm:gap-4 ${totals.pipelineValue !== null && totals.wonValue !== null ? "xl:grid-cols-4" : ""}`}
    >
      {totals.pipelineValue !== null && (
        <StatCard
          icon={TrendingUp}
          label="Pipeline value"
          value={formatCurrency(totals.pipelineValue)}
          featured
        />
      )}
      {totals.wonValue !== null && (
        <StatCard
          icon={CircleDollarSign}
          label="Won value"
          value={formatCurrency(totals.wonValue)}
          hint={
            totals.avgDealValue === null
              ? undefined
              : `Avg deal size ${formatCurrency(totals.avgDealValue)}`
          }
          positive
        />
      )}
      <StatCard
        icon={Contact}
        featured={totals.pipelineValue === null}
        label={`Total ${countLabel(totals.leads, "lead")}`}
        value={String(totals.leads)}
        hint={`${totals.open} open ${countLabel(totals.open, "lead")} · ${totals.newLast30} new in the last 30 days`}
      />
      <StatCard
        icon={Target}
        label="Win rate"
        value={`${totals.winRate}%`}
        hint={`${totals.won} won ${countLabel(totals.won, "deal")} · ${totals.lost} lost ${countLabel(totals.lost, "lead")}`}
      />
    </div>
  );
}

function StatCard({
  icon: Icon,
  label,
  value,
  hint,
  featured = false,
  positive = false,
}: {
  icon: LucideIcon;
  label: string;
  value: string;
  hint?: string | undefined;
  featured?: boolean;
  positive?: boolean;
}) {
  return (
    <Card
      className={`dashboard-panel min-w-0 ${
        featured ? "border-primary/30 bg-brand-soft" : positive ? "border-stage-won/40" : ""
      }`}
    >
      <CardContent className="p-3 sm:p-4">
        <div className="flex items-center justify-between gap-2">
          <p className="text-xs font-semibold text-muted-foreground">
            {label}
          </p>
          <span
            className={`hidden h-8 w-8 shrink-0 sm:grid place-items-center rounded-md ${
              featured
                ? "bg-primary text-primary-foreground"
                : positive
                  ? "bg-positive-soft text-positive"
                  : "bg-muted text-foreground"
            }`}
          >
            <Icon className="h-4 w-4" />
          </span>
        </div>
        <p className="mt-2 break-words text-xl sm:text-2xl font-bold tabular-nums text-foreground">
          {value}
        </p>
        {hint && <p className="mt-1.5 text-xs font-medium text-muted-foreground">{hint}</p>}
      </CardContent>
    </Card>
  );
}
