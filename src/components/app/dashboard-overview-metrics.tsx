import {
  BadgeCheck,
  CalendarPlus,
  CircleDollarSign,
  CircleX,
  Contact,
  Inbox,
  Receipt,
  Target,
  TrendingUp,
  type LucideIcon,
} from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { formatCurrency } from "@/lib/active-org";
import { countLabel } from "@/lib/count-label";
import type { DashboardData } from "@/lib/orgs.functions";

export function DashboardOverviewMetrics({ totals }: { totals: DashboardData["totals"] }) {
  return (
    <>
      {/* Commercial Stat Cards */}
      <div
        className={`grid gap-4 sm:grid-cols-2 ${totals.pipelineValue !== null && totals.wonValue !== null ? "xl:grid-cols-4" : ""}`}
      >
        {totals.pipelineValue !== null && (
          <StatCard
            icon={TrendingUp}
            label="Pipeline value"
            value={formatCurrency(totals.pipelineValue)}
            hint={`${totals.open} open ${countLabel(totals.open, "lead")}`}
            featured
          />
        )}
        {totals.wonValue !== null && (
          <StatCard
            icon={CircleDollarSign}
            label="Won value"
            value={formatCurrency(totals.wonValue)}
            hint={`${totals.won} won ${countLabel(totals.won, "deal")}`}
            positive
          />
        )}
        <StatCard
          icon={Contact}
          featured={totals.pipelineValue === null}
          label={`Total ${countLabel(totals.leads, "lead")}`}
          value={String(totals.leads)}
          hint={`${totals.newLast30} new in the last 30 days`}
        />
        <StatCard
          icon={Target}
          label="Win rate"
          value={`${totals.winRate}%`}
          hint={`${totals.won} won · ${totals.lost} lost`}
        />
      </div>

      {/* Secondary deal size metrics */}
      <div className="grid grid-cols-2 gap-x-6 gap-y-4 rounded-xl border border-border bg-card px-5 py-3.5 shadow-xs xl:grid-cols-4">
        <SmallStat
          icon={Inbox}
          label={`Open ${countLabel(totals.open, "lead")}`}
          value={String(totals.open)}
        />
        <SmallStat
          icon={BadgeCheck}
          label={`Won ${countLabel(totals.won, "deal")}`}
          value={String(totals.won)}
        />
        {totals.avgDealValue !== null ? (
          <SmallStat
            icon={Receipt}
            label="Avg deal size"
            value={formatCurrency(totals.avgDealValue)}
          />
        ) : (
          <SmallStat
            icon={CircleX}
            label={`Lost ${countLabel(totals.lost, "lead")}`}
            value={String(totals.lost)}
          />
        )}
        <SmallStat icon={CalendarPlus} label="New last 30 days" value={String(totals.newLast30)} />
      </div>
    </>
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
  hint: string;
  featured?: boolean;
  positive?: boolean;
}) {
  return (
    <Card
      className={`dashboard-panel min-w-0 ${
        featured ? "border-primary/30 bg-brand-soft" : positive ? "border-stage-won/40" : ""
      }`}
    >
      <CardContent className="p-4">
        <div className="flex items-center justify-between gap-2">
          <p className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
            {label}
          </p>
          <span
            className={`grid h-8 w-8 shrink-0 place-items-center rounded-md ${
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
        <p className="mt-2.5 break-words text-2xl font-bold tabular-nums text-foreground">
          {value}
        </p>
        <p className="mt-1.5 text-xs font-medium text-muted-foreground">{hint}</p>
      </CardContent>
    </Card>
  );
}

function SmallStat({
  icon: Icon,
  label,
  value,
}: {
  icon: LucideIcon;
  label: string;
  value: string;
}) {
  return (
    <div className="flex min-w-0 items-center gap-3">
      <Icon className="h-4 w-4 shrink-0 text-muted-foreground" />
      <div className="min-w-0">
        <p className="text-xs font-medium text-muted-foreground">{label}</p>
        <p className="mt-0.5 break-words text-base font-bold tabular-nums text-foreground">
          {value}
        </p>
      </div>
    </div>
  );
}
