import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  ArrowUpRight,
  BadgeCheck,
  Calendar,
  CalendarClock,
  CalendarDays,
  CalendarPlus,
  CheckCheck,
  CheckCircle2,
  ChevronRight,
  CircleDollarSign,
  Clock,
  Contact,
  Flame,
  Inbox,
  Layers,
  ListChecks,
  Mail,
  Phone,
  Receipt,
  Sparkles,
  Target,
  TrendingUp,
  UserCheck,
  Wrench,
  type LucideIcon,
} from "lucide-react";
import {
  getDashboard,
  type DashboardActionItem,
  type InstallationStageSummary,
} from "@/lib/orgs.functions";
import { countLabel } from "@/lib/count-label";
import { formatActivityTime } from "@/lib/lead-activity";
import { listMyTasks } from "@/lib/tasks.functions";
import { useWorkspace, ListSkeleton, CircularLoader } from "@/components/app/workspace";
import { NewLeadDialog, StatusBadge } from "@/components/app/leads-ui";
import { TaskRow, todayLocal } from "@/components/app/tasks-ui";
import { formatCurrency, formatDate } from "@/lib/active-org";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

const validTabs = ["attention", "today", "upcoming", "workflows", "overview"] as const;
type DashboardTab = (typeof validTabs)[number];

export const Route = createFileRoute("/_authenticated/dashboard")({
  validateSearch: (search: Record<string, unknown>): { tab?: DashboardTab } => {
    const raw = String(search["tab"] || "");
    const tab = validTabs.includes(raw as DashboardTab) ? (raw as DashboardTab) : undefined;
    return tab ? { tab } : {};
  },
  head: () => ({
    meta: [
      { title: "Dashboard — ZeroGrid Operations" },
      {
        name: "description",
        content:
          "ZeroGrid operations hub: overdue workflows, tasks due today, upcoming installation deadlines, and performance.",
      },
      { property: "og:title", content: "Dashboard — ZeroGrid Operations" },
      {
        property: "og:description",
        content:
          "Action-oriented operations hub: pending tasks, overdue workflows, upcoming deadlines.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: DashboardPage,
});

const stageStyle: Record<string, { bar: string; dot: string; stroke: string }> = {
  new: { bar: "bg-stage-new", dot: "bg-stage-new", stroke: "stroke-stage-new" },
  contacted: {
    bar: "bg-stage-contacted",
    dot: "bg-stage-contacted",
    stroke: "stroke-stage-contacted",
  },
  qualified: {
    bar: "bg-stage-qualified",
    dot: "bg-stage-qualified",
    stroke: "stroke-stage-qualified",
  },
  quoted: { bar: "bg-stage-quoted", dot: "bg-stage-quoted", stroke: "stroke-stage-quoted" },
  won: { bar: "bg-stage-won", dot: "bg-stage-won", stroke: "stroke-stage-won" },
  lost: { bar: "bg-stage-lost", dot: "bg-stage-lost", stroke: "stroke-stage-lost" },
};

function DashboardPage() {
  const { activeOrg } = useWorkspace();
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const fetchDashboard = useServerFn(getDashboard);
  const today = todayLocal();

  const activeTab: DashboardTab = search["tab"] || "attention";
  const setActiveTab = (tab: DashboardTab) => {
    navigate({ search: (prev) => ({ ...prev, tab }), replace: true });
  };

  const [attentionFilter, setAttentionFilter] = useState<"all" | "workflow" | "task">("all");

  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ["dashboard", activeOrg.org_id, today],
    queryFn: () => fetchDashboard({ data: { orgId: activeOrg.org_id, today } }),
    staleTime: 60_000,
    placeholderData: (previousData) => previousData,
  });

  const operations = data?.operations;

  // Filtered overdue items for Needs Attention tab
  const filteredOverdue = (operations?.overdueItems ?? []).filter((item) => {
    if (attentionFilter === "all") return true;
    return item.type === attentionFilter;
  });

  return (
    <div className="mx-auto max-w-[1600px] space-y-5 p-4 md:p-8">
      {/* 1. Compact Header */}
      <header className="flex flex-wrap items-center justify-between gap-4 border-b border-border/60 pb-5">
        <div className="min-w-0">
          <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            {activeOrg.name} / Workspace
          </p>
          <h1 className="text-2xl md:text-3xl font-bold tracking-tight text-foreground">
            Operations Dashboard
          </h1>
          <p className="mt-1 text-xs text-muted-foreground">
            Actionable work queue, milestone deadlines, and installation progress.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <span className="flex items-center gap-1.5 rounded-lg border border-border bg-card px-3 py-1.5 text-xs font-medium text-muted-foreground shadow-xs">
            <CalendarDays className="h-3.5 w-3.5 text-primary" />
            {new Date().toLocaleDateString(undefined, {
              weekday: "short",
              month: "short",
              day: "numeric",
              year: "numeric",
            })}
          </span>
          <Button variant="outline" size="sm" asChild>
            <Link to="/tasks">
              <ListChecks className="mr-1.5 h-3.5 w-3.5" />
              Manage Tasks
            </Link>
          </Button>
          <NewLeadDialog orgId={activeOrg.org_id} />
        </div>
      </header>

      {isError ? (
        <div
          role="alert"
          className="flex flex-wrap items-center gap-3 rounded-lg border border-destructive/20 bg-destructive/10 p-4 text-sm text-destructive"
        >
          Could not load the dashboard operations data.
          <Button variant="outline" size="sm" onClick={() => refetch()}>
            Try again
          </Button>
        </div>
      ) : isLoading || !data || !operations ? (
        <div className="rounded-xl border border-border/70 bg-card/50 p-8 shadow-xs">
          <CircularLoader
            size="lg"
            message="Loading operations & actionable work queue..."
          />
        </div>
      ) : (
        <>
          {/* Primary Tab Navigation */}
          <Tabs value={activeTab} onValueChange={(val) => setActiveTab(val as DashboardTab)} className="w-full">
            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <TabsList className="inline-flex h-auto flex-wrap items-center gap-1.5 rounded-xl border border-border/80 bg-muted/60 p-1.5 text-muted-foreground shadow-xs">
                {/* Tab 1: Needs Attention */}
                <TabsTrigger
                  value="attention"
                  className="cursor-pointer gap-2 rounded-lg px-3.5 py-2 text-xs font-semibold transition-all data-[state=active]:bg-background data-[state=active]:text-destructive data-[state=active]:shadow-xs data-[state=active]:ring-1 data-[state=active]:ring-border/80 hover:text-foreground"
                >
                  <AlertTriangle className="h-3.5 w-3.5" />
                  <span>Needs Attention</span>
                  <span
                    className={`inline-grid h-4.5 min-w-4.5 place-items-center rounded-full px-1.5 text-[10px] font-bold ${
                      operations.counts.overdue > 0
                        ? "bg-destructive text-white"
                        : "bg-muted text-muted-foreground"
                    }`}
                  >
                    {operations.counts.overdue}
                  </span>
                </TabsTrigger>

                {/* Tab 2: Due Today */}
                <TabsTrigger
                  value="today"
                  className="cursor-pointer gap-2 rounded-lg px-3.5 py-2 text-xs font-semibold transition-all data-[state=active]:bg-background data-[state=active]:text-foreground data-[state=active]:shadow-xs data-[state=active]:ring-1 data-[state=active]:ring-border/80 hover:text-foreground"
                >
                  <Flame className="h-3.5 w-3.5 text-amber-500" />
                  <span>Due Today</span>
                  <span
                    className={`inline-grid h-4.5 min-w-4.5 place-items-center rounded-full px-1.5 text-[10px] font-bold ${
                      operations.counts.dueToday > 0
                        ? "bg-amber-500 text-amber-950 dark:text-amber-100"
                        : "bg-muted text-muted-foreground"
                    }`}
                  >
                    {operations.counts.dueToday}
                  </span>
                </TabsTrigger>

                {/* Tab 3: Upcoming */}
                <TabsTrigger
                  value="upcoming"
                  className="cursor-pointer gap-2 rounded-lg px-3.5 py-2 text-xs font-semibold transition-all data-[state=active]:bg-background data-[state=active]:text-foreground data-[state=active]:shadow-xs data-[state=active]:ring-1 data-[state=active]:ring-border/80 hover:text-foreground"
                >
                  <CalendarClock className="h-3.5 w-3.5 text-sky-500" />
                  <span>Upcoming</span>
                  <span className="inline-grid h-4.5 min-w-4.5 place-items-center rounded-full bg-muted/80 px-1.5 text-[10px] font-bold text-muted-foreground">
                    {operations.counts.upcoming}
                  </span>
                </TabsTrigger>

                {/* Tab 4: All Workflows */}
                <TabsTrigger
                  value="workflows"
                  className="cursor-pointer gap-2 rounded-lg px-3.5 py-2 text-xs font-semibold transition-all data-[state=active]:bg-background data-[state=active]:text-foreground data-[state=active]:shadow-xs data-[state=active]:ring-1 data-[state=active]:ring-border/80 hover:text-foreground"
                >
                  <Wrench className="h-3.5 w-3.5 text-primary" />
                  <span>All Workflows</span>
                  <span className="inline-grid h-4.5 min-w-4.5 place-items-center rounded-full bg-primary/20 px-1.5 text-[10px] font-bold text-primary">
                    {operations.counts.activeInstallations}
                  </span>
                </TabsTrigger>

                {/* Tab 5: Overview & Analytics */}
                <TabsTrigger
                  value="overview"
                  className="cursor-pointer gap-2 rounded-lg px-3.5 py-2 text-xs font-semibold transition-all data-[state=active]:bg-background data-[state=active]:text-foreground data-[state=active]:shadow-xs data-[state=active]:ring-1 data-[state=active]:ring-border/80 hover:text-foreground"
                >
                  <TrendingUp className="h-3.5 w-3.5 text-muted-foreground" />
                  <span>Overview & Analytics</span>
                </TabsTrigger>
              </TabsList>
            </div>

            {/* TAB 1: NEEDS ATTENTION (DEFAULT) */}
            <TabsContent value="attention" className="mt-4 focus-visible:outline-none">
              <Card className="dashboard-panel overflow-hidden border-border shadow-xs">
                <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3 border-b border-border bg-card/60 px-5 py-3.5">
                  <div className="flex items-center gap-2">
                    <p className="text-sm font-semibold text-foreground">
                      {operations.counts.overdue} {countLabel(operations.counts.overdue, "action")} requiring attention
                    </p>
                    <span className="text-xs text-muted-foreground hidden sm:inline">
                      · Prioritized by deadline urgency
                    </span>
                  </div>

                  {operations.counts.overdue > 0 ? (
                    <div className="flex items-center gap-1 rounded-lg border border-border/80 bg-muted/40 p-0.5 text-xs">
                      <button
                        type="button"
                        onClick={() => setAttentionFilter("all")}
                        className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer ${
                          attentionFilter === "all" ? "bg-background text-foreground shadow-xs font-semibold" : "text-muted-foreground hover:text-foreground"
                        }`}
                      >
                        All ({operations.counts.overdue})
                      </button>
                      <button
                        type="button"
                        onClick={() => setAttentionFilter("workflow")}
                        className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer ${
                          attentionFilter === "workflow" ? "bg-background text-foreground shadow-xs font-semibold" : "text-muted-foreground hover:text-foreground"
                        }`}
                      >
                        Workflows ({operations.overdueItems.filter((i) => i.type === "workflow").length})
                      </button>
                      <button
                        type="button"
                        onClick={() => setAttentionFilter("task")}
                        className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer ${
                          attentionFilter === "task" ? "bg-background text-foreground shadow-xs font-semibold" : "text-muted-foreground hover:text-foreground"
                        }`}
                      >
                        Tasks ({operations.overdueItems.filter((i) => i.type === "task").length})
                      </button>
                    </div>
                  ) : null}
                </CardHeader>

                <CardContent className="p-0">
                  {filteredOverdue.length === 0 ? (
                    <EmptyState
                      icon={Sparkles}
                      title="Zero Overdue Actions"
                      description="All lead installation milestones and scheduled tasks are currently on schedule."
                      accentClass="text-emerald-600 dark:text-emerald-400"
                    />
                  ) : (
                    <ul className="divide-y divide-border">
                      {filteredOverdue.map((item) => (
                        <ActionItemRow key={item.id} item={item} />
                      ))}
                    </ul>
                  )}
                </CardContent>
              </Card>
            </TabsContent>

            {/* TAB 2: DUE TODAY */}
            <TabsContent value="today" className="mt-4 focus-visible:outline-none">
              <Card className="dashboard-panel overflow-hidden border-border shadow-xs">
                <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3 border-b border-border bg-card/60 px-5 py-3.5">
                  <div className="flex items-center gap-2">
                    <p className="text-sm font-semibold text-foreground">
                      {operations.counts.dueToday} {countLabel(operations.counts.dueToday, "action")} scheduled for completion today
                    </p>
                  </div>
                </CardHeader>
                <CardContent className="p-0">
                  {operations.dueTodayItems.length === 0 ? (
                    <EmptyState
                      icon={CheckCircle2}
                      title="Nothing Due Today"
                      description="No tasks or installation milestones scheduled for completion today."
                    />
                  ) : (
                    <ul className="divide-y divide-border">
                      {operations.dueTodayItems.map((item) => (
                        <ActionItemRow key={item.id} item={item} />
                      ))}
                    </ul>
                  )}
                </CardContent>
              </Card>
            </TabsContent>

            {/* TAB 3: UPCOMING */}
            <TabsContent value="upcoming" className="mt-4 focus-visible:outline-none">
              <Card className="dashboard-panel overflow-hidden border-border shadow-xs">
                <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3 border-b border-border bg-card/60 px-5 py-3.5">
                  <div className="flex items-center gap-2">
                    <p className="text-sm font-semibold text-foreground">
                      {operations.counts.upcoming} upcoming {countLabel(operations.counts.upcoming, "deadline")} in the next 7–14 days
                    </p>
                    <span className="text-xs text-muted-foreground hidden sm:inline">
                      · Chronologically ordered
                    </span>
                  </div>
                </CardHeader>
                <CardContent className="p-0">
                  {operations.upcomingItems.length === 0 ? (
                    <EmptyState
                      icon={Calendar}
                      title="No Upcoming Deadlines"
                      description="You are caught up on all near-term milestone dates."
                    />
                  ) : (
                    <ul className="divide-y divide-border">
                      {operations.upcomingItems.map((item) => (
                        <ActionItemRow key={item.id} item={item} />
                      ))}
                    </ul>
                  )}
                </CardContent>
              </Card>
            </TabsContent>

            {/* TAB 4: ALL WORKFLOWS */}
            <TabsContent value="workflows" className="mt-4 space-y-5 focus-visible:outline-none">
              {/* 8-Stage Progression Tracker */}
              <StagePipelineTracker stages={operations.stageDistribution} />

              {/* Active Installation Workflows List */}
              <Card className="dashboard-panel overflow-hidden border-border shadow-xs">
                <CardHeader className="flex flex-row items-center justify-between border-b border-border bg-card/60 p-4">
                  <div>
                    <CardTitle className="text-base font-bold flex items-center gap-2 text-foreground">
                      <Wrench className="h-4 w-4 text-primary" />
                      Active Installation Pipelines ({operations.counts.activeInstallations})
                    </CardTitle>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      All leads currently progressing through heat pump electrification workflows.
                    </p>
                  </div>
                  <Button variant="ghost" size="sm" asChild>
                    <Link to="/leads">
                      View All Leads
                      <ArrowUpRight className="h-4 w-4 ml-1" />
                    </Link>
                  </Button>
                </CardHeader>
                <CardContent className="p-0">
                  {operations.activeInstallations.length === 0 ? (
                    <EmptyState
                      icon={Wrench}
                      title="No Active Installation Workflows"
                      description="Leads appear here once they advance to an installation workflow stage."
                    />
                  ) : (
                    <ul className="divide-y divide-border">
                      {operations.activeInstallations.map((item) => (
                        <ActionItemRow key={item.id} item={item} />
                      ))}
                    </ul>
                  )}
                </CardContent>
              </Card>
            </TabsContent>

            {/* TAB 5: OVERVIEW & ANALYTICS */}
            <TabsContent value="overview" className="mt-4 space-y-6 focus-visible:outline-none">
              {/* Commercial Stat Cards */}
              <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
                <StatCard
                  icon={TrendingUp}
                  label="Pipeline value"
                  value={formatCurrency(data.totals.pipelineValue)}
                  hint={`${data.totals.open} open ${countLabel(data.totals.open, "lead")}`}
                  featured
                />
                <StatCard
                  icon={CircleDollarSign}
                  label="Won value"
                  value={formatCurrency(data.totals.wonValue)}
                  hint={`${data.totals.won} won ${countLabel(data.totals.won, "deal")}`}
                  positive
                />
                <StatCard
                  icon={Contact}
                  label={`Total ${countLabel(data.totals.leads, "lead")}`}
                  value={String(data.totals.leads)}
                  hint={`${data.totals.newLast30} new in the last 30 days`}
                />
                <StatCard
                  icon={Target}
                  label="Win rate"
                  value={`${data.totals.winRate}%`}
                  hint={`${data.totals.won} won · ${data.totals.lost} lost`}
                />
              </div>

              {/* Secondary deal size metrics */}
              <div className="grid grid-cols-2 gap-x-6 gap-y-4 rounded-xl border border-border bg-card px-5 py-3.5 shadow-xs xl:grid-cols-4">
                <SmallStat
                  icon={Inbox}
                  label={`Open ${countLabel(data.totals.open, "lead")}`}
                  value={String(data.totals.open)}
                />
                <SmallStat
                  icon={BadgeCheck}
                  label={`Won ${countLabel(data.totals.won, "deal")}`}
                  value={String(data.totals.won)}
                />
                <SmallStat
                  icon={Receipt}
                  label="Avg deal size"
                  value={formatCurrency(data.totals.avgDealValue)}
                />
                <SmallStat
                  icon={CalendarPlus}
                  label="New last 30 days"
                  value={String(data.totals.newLast30)}
                />
              </div>

              {/* Pipeline Donut and Sources */}
              <div className="grid gap-5 xl:grid-cols-[1.65fr_1fr]">
                {/* Pipeline Overview Chart */}
                <Card className="dashboard-panel min-w-0">
                  <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3 space-y-0 p-5">
                    <div>
                      <CardTitle className="text-base font-semibold">Pipeline distribution</CardTitle>
                      <p className="mt-1 text-xs text-muted-foreground">All leads by current status</p>
                    </div>
                    <Button variant="ghost" size="sm" asChild>
                      <Link to="/leads">
                        View leads
                        <ArrowUpRight className="h-4 w-4 ml-1" />
                      </Link>
                    </Button>
                  </CardHeader>
                  <CardContent className="p-5 pt-0">
                    <div className="flex flex-col items-center gap-6 sm:flex-row">
                      <div className="relative h-40 w-40 shrink-0">
                        <svg
                          viewBox="0 0 160 160"
                          className="h-full w-full -rotate-90"
                          role="img"
                          aria-label={`Pipeline distribution across ${data.totals.leads} ${countLabel(data.totals.leads, "lead")}`}
                        >
                          <circle cx="80" cy="80" r="64" fill="none" strokeWidth="16" className="stroke-muted" />
                          {data.pipeline.map((row, index) => {
                            const total = data.totals.leads;
                            const share = total ? row.count / total : 0;
                            const offset = total
                              ? data.pipeline
                                  .slice(0, index)
                                  .reduce((sum, item) => sum + item.count, 0) / total
                              : 0;
                            return share > 0 ? (
                              <circle
                                key={row.status}
                                cx="80"
                                cy="80"
                                r="64"
                                fill="none"
                                pathLength="100"
                                strokeWidth="16"
                                strokeDasharray={`${Math.max(share * 100 - 0.7, 0)} ${100 - Math.max(share * 100 - 0.7, 0)}`}
                                strokeDashoffset={-offset * 100}
                                className={stageStyle[row.status]?.stroke ?? "stroke-primary"}
                              >
                                <title>
                                  {row.status}: {row.count}
                                </title>
                              </circle>
                            ) : null;
                          })}
                        </svg>
                        <div className="absolute inset-0 flex flex-col items-center justify-center">
                          <span className="text-3xl font-semibold tabular-nums">{data.totals.leads}</span>
                          <span className="mt-0.5 text-xs text-muted-foreground">
                            Total {countLabel(data.totals.leads, "lead")}
                          </span>
                        </div>
                      </div>
                      <div className="w-full min-w-0 flex-1 space-y-2.5">
                        {data.pipeline.map((row) => (
                          <div key={row.status}>
                            <div className="mb-1 flex items-center justify-between gap-3 text-xs">
                              <span className="flex items-center gap-2 capitalize text-muted-foreground">
                                <span className={`h-2 w-2 rounded-full ${stageStyle[row.status]?.dot ?? "bg-primary"}`} />
                                {row.status}
                              </span>
                              <span className="font-medium tabular-nums">
                                {row.count}
                                <span className="ml-2 text-muted-foreground">
                                  {data.totals.leads ? Math.round((row.count / data.totals.leads) * 100) : 0}%
                                </span>
                              </span>
                            </div>
                            <div className="h-1.5 overflow-hidden rounded-full bg-muted">
                              <div
                                className={`h-full rounded-full ${stageStyle[row.status]?.bar ?? "bg-primary"}`}
                                style={{
                                  width: `${data.totals.leads ? (row.count / data.totals.leads) * 100 : 0}%`,
                                }}
                              />
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  </CardContent>
                </Card>

                {/* Leads by source */}
                <Card className="dashboard-panel min-w-0">
                  <CardHeader className="p-5">
                    <CardTitle className="text-base font-semibold">Leads by source</CardTitle>
                    <p className="text-xs text-muted-foreground">Where customer acquisition originates</p>
                  </CardHeader>
                  <CardContent className="max-h-60 space-y-3.5 overflow-y-auto p-5 pt-0">
                    {data.bySource.length === 0 ? (
                      <p className="text-sm text-muted-foreground">No data yet.</p>
                    ) : (
                      data.bySource.map((row, index) => (
                        <div key={row.source}>
                          <div className="mb-1.5 flex items-center justify-between gap-2 text-sm">
                            <span className="break-words capitalize">{row.source.replace(/-/g, " ")}</span>
                            <span className="shrink-0 font-medium tabular-nums">{row.count}</span>
                          </div>
                          <div className="h-1.5 overflow-hidden rounded-full bg-muted">
                            <div
                              className={`h-full rounded-full ${index % 3 === 0 ? "bg-stage-contacted" : index % 3 === 1 ? "bg-stage-quoted" : "bg-stage-won"}`}
                              style={{
                                width: `${data.totals.leads ? (row.count / data.totals.leads) * 100 : 0}%`,
                              }}
                            />
                          </div>
                        </div>
                      ))
                    )}
                  </CardContent>
                </Card>
              </div>

              {/* Opportunities & Activity Section */}
              <div className="grid items-start gap-5 xl:grid-cols-[1.65fr_1fr]">
                <div className="min-w-0 space-y-5">
                  {/* Top open opportunities */}
                  <Card className="dashboard-panel flex h-96 min-w-0 flex-col overflow-hidden">
                    <CardHeader className="flex flex-row items-center justify-between gap-3 space-y-0 p-4">
                      <CardTitle className="text-base font-semibold">Top open opportunities</CardTitle>
                      <Button asChild variant="ghost" size="sm">
                        <Link to="/leads" aria-label="View all leads">
                          View all
                          <ArrowUpRight className="h-4 w-4 ml-1" />
                        </Link>
                      </Button>
                    </CardHeader>
                    <div className="grid grid-cols-[1fr_auto] border-y border-border bg-muted px-4 py-2 text-[11px] font-medium uppercase text-muted-foreground">
                      <span>Lead / Status</span>
                      <span>Est. value</span>
                    </div>
                    <CardContent
                      className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-0"
                      tabIndex={0}
                      role="region"
                      aria-label="Top open opportunities list"
                    >
                      {data.topLeads.length === 0 ? (
                        <p className="p-4 text-sm text-muted-foreground">No open leads yet.</p>
                      ) : (
                        <ul className="divide-y divide-border">
                          {data.topLeads.map((lead, index) => (
                            <li key={lead.id}>
                              <Link
                                to="/leads/$leadId"
                                params={{ leadId: lead.id }}
                                className="flex items-center gap-3 px-4 py-3 text-sm transition-colors hover:bg-muted/60"
                              >
                                <span className="hidden h-7 w-7 shrink-0 place-items-center rounded-full bg-brand-soft text-xs font-semibold text-primary sm:grid">
                                  {lead.name.trim().slice(0, 2).toUpperCase() || index + 1}
                                </span>
                                <div className="min-w-0 flex-1">
                                  <p className="break-words font-medium">{lead.name}</p>
                                  <div className="mt-0.5">
                                    <StatusBadge status={lead.status} />
                                  </div>
                                </div>
                                <span className="shrink-0 font-medium tabular-nums">
                                  {lead.estimated_value ? formatCurrency(Number(lead.estimated_value)) : "—"}
                                </span>
                                <ArrowUpRight className="hidden h-4 w-4 shrink-0 text-muted-foreground sm:block" />
                              </Link>
                            </li>
                          ))}
                        </ul>
                      )}
                    </CardContent>
                  </Card>

                  {/* Value by service */}
                  <Card className="dashboard-panel">
                    <CardHeader className="p-4">
                      <CardTitle className="text-base font-semibold">Value by service</CardTitle>
                      <p className="text-xs text-muted-foreground">All non-lost leads, including won deals</p>
                    </CardHeader>
                    <CardContent className="grid gap-4 p-4 pt-0 sm:grid-cols-3">
                      {data.byService.length === 0 ? (
                        <p className="text-sm text-muted-foreground">No data yet.</p>
                      ) : (
                        data.byService.map((row) => (
                          <div key={row.service_type} className="min-w-0 border-l-2 border-stage-quoted pl-3">
                            <p className="text-xs capitalize text-muted-foreground font-medium">{row.service_type}</p>
                            <p className="mt-1 break-words text-xl font-bold tabular-nums">
                              {formatCurrency(row.value)}
                            </p>
                            <p className="mt-0.5 text-xs text-muted-foreground">
                              {row.count} {countLabel(row.count, "lead")}
                            </p>
                          </div>
                        ))
                      )}
                    </CardContent>
                  </Card>
                </div>

                <div className="min-w-0 space-y-5">
                  {/* Recent Activity */}
                  <Card className="dashboard-panel flex h-96 min-w-0 flex-col overflow-hidden">
                    <CardHeader className="flex flex-row items-center justify-between space-y-0 p-4">
                      <CardTitle className="text-base font-semibold">Recent activity</CardTitle>
                      <span className="h-2 w-2 rounded-full bg-stage-won" />
                    </CardHeader>
                    <CardContent
                      className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-4 pt-0"
                      tabIndex={0}
                      role="region"
                      aria-label="Recent activity list"
                    >
                      {data.recent.length === 0 ? (
                        <p className="text-sm text-muted-foreground">No activity yet.</p>
                      ) : (
                        <ul>
                          {data.recent.map((item) => (
                            <li key={item.id} className="relative flex gap-3 pb-4 last:pb-0">
                              <div className="relative flex shrink-0 flex-col items-center">
                                <span className="z-10 grid h-7 w-7 place-items-center rounded-full border border-border bg-background text-muted-foreground shadow-xs">
                                  {item.event_type.endsWith("_logged") ? (
                                    <Phone className="h-3 w-3" />
                                  ) : (
                                    <CheckCheck className="h-3 w-3" />
                                  )}
                                </span>
                                <span className="absolute bottom-0 top-7 w-px bg-border" />
                              </div>
                              <div className="min-w-0 flex-1 text-sm">
                                {item.lead_id ? (
                                  <Link
                                    to="/leads/$leadId"
                                    params={{ leadId: item.lead_id }}
                                    className="break-words font-medium hover:text-primary transition-colors"
                                  >
                                    {item.leadName}
                                  </Link>
                                ) : (
                                  <span className="break-words font-medium">{item.leadName}</span>
                                )}
                                <p className="mt-0.5 whitespace-pre-wrap break-words text-xs leading-relaxed text-muted-foreground">
                                  {item.description ?? item.event_type}
                                </p>
                                {item.note && !item.description?.endsWith(`: ${item.note}`) ? (
                                  <p className="mt-0.5 whitespace-pre-wrap break-words text-xs text-muted-foreground">
                                    {item.note}
                                  </p>
                                ) : null}
                                <p className="mt-1.5 break-words text-[11px] text-muted-foreground">
                                  by {item.actor} ·{" "}
                                  {["call_logged", "text_logged", "visit_logged"].includes(item.event_type)
                                    ? formatActivityTime(item.occurredAt)
                                    : formatDate(item.created_at)}
                                </p>
                              </div>
                            </li>
                          ))}
                        </ul>
                      )}
                    </CardContent>
                  </Card>

                  {/* My Tasks Card */}
                  <MyTasksCard orgId={activeOrg.org_id} />
                </div>
              </div>
            </TabsContent>
          </Tabs>
        </>
      )}
    </div>
  );
}

/** Action Item Row for Needs Attention, Due Today, Upcoming, and Active lists. */
function ActionItemRow({ item }: { item: DashboardActionItem }) {
  const isOverdue = item.status === "overdue";
  const isDueToday = item.status === "due_today";
  const isCritical = item.severity === "critical";

  const severityBorder = isCritical
    ? "border-l-4 border-l-rose-600 bg-rose-500/[0.03] dark:bg-rose-950/20"
    : isOverdue
    ? "border-l-4 border-l-amber-500 bg-amber-500/[0.03] dark:bg-amber-950/20"
    : isDueToday
    ? "border-l-4 border-l-primary bg-primary/[0.03]"
    : item.severity === "warning"
    ? "border-l-4 border-l-sky-500 bg-sky-500/[0.02]"
    : "border-l-4 border-l-transparent hover:border-l-muted-foreground/30";

  return (
    <li
      className={`group relative flex flex-col gap-3 p-3.5 transition-all hover:bg-muted/50 sm:flex-row sm:items-center sm:justify-between ${severityBorder}`}
    >
      <div className="flex min-w-0 items-start gap-3">
        <span
          className={`mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-lg text-xs font-semibold ${
            isCritical
              ? "bg-rose-500/15 text-rose-700 dark:text-rose-400"
              : isOverdue
              ? "bg-amber-500/15 text-amber-700 dark:text-amber-400"
              : isDueToday
              ? "bg-primary/15 text-primary"
              : "bg-muted text-muted-foreground"
          }`}
        >
          {item.type === "workflow" ? (
            <Wrench className="h-3.5 w-3.5" />
          ) : item.type === "task" ? (
            <ListChecks className="h-3.5 w-3.5" />
          ) : (
            <UserCheck className="h-3.5 w-3.5" />
          )}
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <Link
              to="/leads/$leadId"
              params={{ leadId: item.leadId }}
              className="break-words font-semibold text-foreground hover:text-primary hover:underline transition-colors text-sm"
            >
              {item.leadName}
            </Link>
            <StatusBadge status={item.leadStatus} />
            <Badge
              variant="outline"
              className={`text-[10px] font-semibold uppercase tracking-wider py-0 px-1.5 ${
                item.type === "workflow"
                  ? "border-primary/30 bg-brand-soft text-primary"
                  : item.type === "task"
                  ? "border-indigo-500/30 bg-indigo-500/10 text-indigo-700 dark:text-indigo-400"
                  : "border-slate-500/30 bg-slate-500/10 text-slate-700 dark:text-slate-400"
              }`}
            >
              {item.type === "workflow" ? "Workflow Stage" : item.type === "task" ? "Task" : "Follow-up"}
            </Badge>
          </div>
          <p className="mt-1 flex flex-wrap items-center gap-2 text-xs text-foreground/90 font-medium">
            <span>{item.title}</span>
            {item.daysInStage != null && item.daysInStage > 0 ? (
              <span className="text-[11px] font-normal text-muted-foreground">({item.daysInStage}d in stage)</span>
            ) : null}
          </p>
          <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
            {item.assignedTo ? (
              <span className="flex items-center gap-1 font-medium text-foreground/80">
                <span className="grid h-3.5 w-3.5 place-items-center rounded-full bg-muted text-[9px] font-bold">
                  {item.assignedTo.name.slice(0, 1).toUpperCase()}
                </span>
                {item.assignedTo.name}
              </span>
            ) : (
              <span className="text-muted-foreground/70 italic text-[11px]">Unassigned</span>
            )}
            {item.phone ? (
              <a
                href={`tel:${item.phone}`}
                className="flex items-center gap-1 hover:text-primary transition-colors text-[11px]"
                title={`Call ${item.phone}`}
              >
                <Phone className="h-3 w-3" />
                {item.phone}
              </a>
            ) : null}
            {item.email ? (
              <a
                href={`mailto:${item.email}`}
                className="hidden items-center gap-1 hover:text-primary transition-colors text-[11px] md:flex"
                title={`Email ${item.email}`}
              >
                <Mail className="h-3 w-3" />
                {item.email}
              </a>
            ) : null}
          </div>
        </div>
      </div>

      <div className="flex shrink-0 items-center justify-between gap-3 border-t border-border/40 pt-2 sm:border-t-0 sm:pt-0">
        <div className="flex flex-col sm:items-end">
          <span
            className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold ${
              isCritical
                ? "bg-rose-500/15 text-rose-700 dark:text-rose-400"
                : isOverdue
                ? "bg-amber-500/15 text-amber-700 dark:text-amber-400"
                : isDueToday
                ? "bg-primary/15 text-primary"
                : "bg-sky-500/15 text-sky-700 dark:text-sky-400"
            }`}
          >
            {isCritical || isOverdue ? (
              <AlertTriangle className="h-3 w-3" />
            ) : isDueToday ? (
              <Flame className="h-3 w-3" />
            ) : (
              <Clock className="h-3 w-3" />
            )}
            {item.urgencyLabel}
          </span>
          {item.dueDateFormatted ? (
            <span className="mt-0.5 text-[11px] text-muted-foreground font-medium">
              Due: {item.dueDateFormatted}
            </span>
          ) : null}
        </div>
        <Button variant="ghost" size="sm" asChild className="group-hover:bg-background shadow-xs">
          <Link to="/leads/$leadId" params={{ leadId: item.leadId }} aria-label={`Open lead ${item.leadName}`}>
            <span className="hidden sm:inline font-medium text-xs">Take Action</span>
            <ArrowRight className="h-3.5 w-3.5 sm:ml-1" />
          </Link>
        </Button>
      </div>
    </li>
  );
}

/** Visual Installation Workflow Progression Tracker across the 8 stages. */
function StagePipelineTracker({ stages }: { stages: InstallationStageSummary[] }) {
  const activeStages = stages.filter((s) => s.id !== "not_started");
  const totalInWorkflow = activeStages.reduce((sum, s) => sum + s.count, 0);

  return (
    <Card className="dashboard-panel">
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3 space-y-0 p-4">
        <div>
          <div className="flex items-center gap-2">
            <CardTitle className="text-base font-bold flex items-center gap-2">
              <Layers className="h-4 w-4 text-primary" />
              Installation Workflow Progression
            </CardTitle>
            <Badge variant="outline" className="text-xs font-semibold border-primary/30 bg-brand-soft text-primary">
              {totalInWorkflow} active in workflow
            </Badge>
          </div>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Heat pump milestone progress from initial qualification to final utility sign-off.
          </p>
        </div>
        <Button variant="ghost" size="sm" asChild>
          <Link to="/leads">
            View all leads
            <ArrowUpRight className="h-4 w-4 ml-1" />
          </Link>
        </Button>
      </CardHeader>
      <CardContent className="p-4 pt-0">
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 lg:grid-cols-8">
          {activeStages.map((stage, idx) => {
            const hasLeads = stage.count > 0;
            const isCompleted = stage.id === "completed";
            return (
              <Link
                key={stage.id}
                to="/leads"
                search={{ installationStage: stage.id }}
                className={`relative flex flex-col justify-between rounded-xl border p-3 transition-all hover:shadow-xs ${
                  hasLeads
                    ? isCompleted
                      ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-950 dark:text-emerald-100"
                      : "border-primary/40 bg-brand-soft/80 hover:border-primary shadow-xs"
                    : "border-border/60 bg-muted/20 opacity-70 hover:opacity-100"
                }`}
              >
                <div>
                  <div className="flex items-center justify-between text-[10px] font-semibold text-muted-foreground">
                    <span>Step {idx + 1}</span>
                    {hasLeads ? (
                      <span
                        className={`inline-grid h-4.5 min-w-4.5 place-items-center rounded-full px-1 text-[10px] font-bold ${
                          isCompleted ? "bg-emerald-600 text-white" : "bg-primary text-primary-foreground"
                        }`}
                      >
                        {stage.count}
                      </span>
                    ) : (
                      <span className="text-muted-foreground/60">0</span>
                    )}
                  </div>
                  <p className="mt-1.5 text-xs font-bold leading-tight line-clamp-2">{stage.name}</p>
                </div>
                <div className="mt-2.5 flex items-center justify-between text-[10px] text-muted-foreground font-semibold">
                  <span>{hasLeads ? `${stage.count} ${countLabel(stage.count, "lead")}` : "0 leads"}</span>
                  <ChevronRight className="h-3 w-3 opacity-60" />
                </div>
              </Link>
            );
          })}
        </div>
      </CardContent>
    </Card>
  );
}

function EmptyState({
  icon: Icon,
  title,
  description,
  accentClass = "text-muted-foreground",
}: {
  icon: LucideIcon;
  title: string;
  description: string;
  accentClass?: string;
}) {
  return (
    <div className="flex flex-col items-center justify-center p-12 text-center">
      <span className={`grid h-10 w-10 place-items-center rounded-full bg-muted/60 ${accentClass}`}>
        <Icon className="h-5 w-5" />
      </span>
      <p className="mt-2.5 text-sm font-bold text-foreground">{title}</p>
      <p className="mt-1 max-w-sm text-xs text-muted-foreground">{description}</p>
    </div>
  );
}

function MyTasksCard({ orgId }: { orgId: string }) {
  const fetchTasks = useServerFn(listMyTasks);
  const today = todayLocal();
  const { data } = useQuery({
    queryKey: ["tasks", orgId, "mine", today],
    queryFn: () => fetchTasks({ data: { orgId, scope: "mine", today } }),
  });
  if (!data || data.unavailable) return null;
  const due = [...data.overdue, ...data.today];
  return (
    <Card className="dashboard-panel">
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 space-y-0 p-4">
        <CardTitle className="flex items-center gap-2 text-base font-semibold">
          <ListChecks className="h-4 w-4 text-primary" />
          My assigned tasks
        </CardTitle>
        <Button asChild variant="ghost" size="sm">
          <Link to="/tasks" aria-label="View all tasks">
            <ArrowUpRight className="h-4 w-4" />
          </Link>
        </Button>
      </CardHeader>
      <CardContent className="max-h-60 overflow-y-auto p-4 pt-0">
        {data.overdue.length ? (
          <p className="mb-2.5 text-xs font-semibold text-destructive">
            {data.overdue.length} overdue {countLabel(data.overdue.length, "task")}
          </p>
        ) : null}
        {due.length ? (
          <ul className="divide-y divide-border">
            {due.slice(0, 6).map((task) => (
              <TaskRow key={task.id} task={task} orgId={orgId} overdue={task.due_date < today} />
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted-foreground">Nothing due today.</p>
        )}
      </CardContent>
    </Card>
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
          <p className="text-xs font-bold uppercase tracking-wider text-muted-foreground">{label}</p>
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
        <p className="mt-2.5 break-words text-2xl font-bold tabular-nums text-foreground">{value}</p>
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
        <p className="mt-0.5 break-words text-base font-bold tabular-nums text-foreground">{value}</p>
      </div>
    </div>
  );
}
