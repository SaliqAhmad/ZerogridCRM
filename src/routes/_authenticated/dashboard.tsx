import { ContextualHelp } from "@/components/app/contextual-help";
import { DashboardCalendar, type DashboardScheduleSearch } from "@/components/app/dashboard-calendar";
import { SalesPerformance } from "@/components/app/household-sales";
import { DashboardOverviewMetrics } from "@/components/app/dashboard-overview-metrics";
import { ProfileAvatar } from "@/components/app/profile-avatar";
import { AssigneeAvatars } from "@/components/app/assignee-avatars";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useState, type ReactNode } from "react";
import { z } from "zod";
import {
  getDeadlineBadgeClasses,
  getDeadlineRowClasses,
  WORKFLOW_LABELS,
  type WorkflowType,
} from "@/lib/workflow";
import { cn } from "@/lib/utils";
import {
  ArrowRight,
  ArrowUpRight,
  Calendar,
  CheckCheck,
  CheckCircle2,
  ChevronRight,
  Layers,
  ListChecks,
  Phone,
  Sparkles,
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
import { dashboardDay } from "@/lib/dashboard-date";
import { crmUuid } from "@/lib/validation";
import { formatActivityTime } from "@/lib/lead-activity";
import { listMyTasks } from "@/lib/tasks.functions";
import { useWorkspace, ListSkeleton, CircularLoader } from "@/components/app/workspace";
import { NewLeadDialog, StatusBadge } from "@/components/app/leads-ui";
import { TaskRows } from "@/components/app/tasks-ui";
import { formatCurrency, formatDate } from "@/lib/active-org";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { SectionSelect } from "@/components/ui/section-select";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";

const validTabs = ["attention", "today", "upcoming", "workflows", "overview"] as const;
type DashboardTab = (typeof validTabs)[number];

const dashboardTabs = [
  { value: "attention", label: "Schedule", icon: Calendar },
  { value: "today", label: "Due today", icon: CheckCircle2 },
  { value: "upcoming", label: "Upcoming", icon: ArrowUpRight },
  { value: "workflows", label: "Workflows", icon: Wrench },
  { value: "overview", label: "Overview", icon: Layers },
] as const;

const dashboardDate = new Intl.DateTimeFormat("en-US", {
  timeZone: "UTC",
  weekday: "long",
  month: "long",
  day: "numeric",
});

export const Route = createFileRoute("/_authenticated/dashboard")({
  validateSearch: (
    search: Record<string, unknown>,
  ): DashboardScheduleSearch & { tab?: DashboardTab } => {
    const { tab: rawTab, calendarDay, calendarMember, calendarView, calendarWork } = search;
    const tab = z.enum(validTabs).safeParse(rawTab);
    const day = z.iso.date().safeParse(calendarDay);
    const member = crmUuid().safeParse(calendarMember);
    return {
      ...(tab.success && { tab: tab.data }),
      ...(day.success && /^[1-9]/.test(day.data) && { calendarDay: day.data }),
      ...(member.success && { calendarMember: member.data }),
      ...(calendarView === "month" && { calendarView }),
      ...((calendarWork === "task" || calendarWork === "workflow") && { calendarWork }),
    };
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
  const { activeOrg, session } = useWorkspace();
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const fetchDashboard = useServerFn(getDashboard);
  const [today, setToday] = useState(dashboardDay);
  useEffect(() => {
    const refreshDay = () => setToday(dashboardDay());
    const timer = window.setInterval(refreshDay, 30_000);
    window.addEventListener("focus", refreshDay);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", refreshDay);
    };
  }, []);

  const activeTab: DashboardTab = search["tab"] || "attention";
  const setActiveTab = (tab: DashboardTab) => {
    navigate({ search: (prev) => ({ ...prev, tab }), replace: true });
  };

  const { data, isLoading, isError, isFetching, refetch } = useQuery({
    queryKey: ["dashboard", activeOrg.org_id, today, session.userId, activeOrg.custom_role],
    queryFn: () => fetchDashboard({ data: { orgId: activeOrg.org_id, today } }),
    staleTime: 60_000,
  });

  const operations = data?.operations;
  const tasksIncomplete = operations?.tasksIncomplete === true;
  const taskCoverageNotice = tasksIncomplete ? (
    <div className="flex flex-wrap items-center gap-2 border-b px-4 py-2">
      <p role="alert" className="text-sm text-destructive">
        Some tasks could not be loaded. Counts and lists may be incomplete.
      </p>
      <Button variant="outline" size="sm" disabled={isFetching} onClick={() => void refetch()}>
        {isFetching ? "Retrying…" : "Retry tasks"}
      </Button>
    </div>
  ) : null;

  const dashboardStatus = isError ? (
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
      <CircularLoader size="lg" message="Loading dashboard…" />
    </div>
  ) : null;

  return (
    <div className="mx-auto max-w-[1600px] px-3 pt-3 pb-20 sm:px-6 sm:pt-5 lg:px-8">
      <Tabs
        value={activeTab}
        onValueChange={(val) => setActiveTab(val as DashboardTab)}
        className="min-w-0"
      >
        <header className="mb-4 flex flex-wrap items-center justify-between gap-x-5 gap-y-2">
          <div className="space-y-0.5">
            <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">Dashboard</h1>
            <p className="text-sm text-muted-foreground">
              <time dateTime={today}>{dashboardDate.format(new Date(today))}</time>
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="outline" size="sm" className="min-h-11 bg-card sm:min-h-9" asChild>
              <Link to="/tasks">
                <ListChecks className="size-4" aria-hidden="true" />
                My tasks
              </Link>
            </Button>
            <NewLeadDialog orgId={activeOrg.org_id} />
          </div>
        </header>
        <SectionSelect
          label="Dashboard sections"
          value={activeTab}
          onChange={(value) => setActiveTab(value as DashboardTab)}
          className="mb-4 min-[400px]:hidden"
        >
          {dashboardTabs.map(({ value, label }) => (
            <option key={value} value={value}>{label}</option>
          ))}
        </SectionSelect>
        <div className="mb-4 hidden rounded-xl border bg-card p-1 min-[400px]:block">
          <TabsList
            mobileRail
            aria-label="Dashboard sections"
            className="flex h-auto w-full gap-0.5 border-0 bg-transparent p-0 md:grid md:grid-cols-5 md:gap-1"
          >
            {dashboardTabs.map(({ value, label, icon: Icon }) => (
              <TabsTrigger
                key={value}
                value={value}
                className="min-h-11 min-w-0 flex-1 gap-2 px-2.5 text-xs hover:bg-muted/60 active:bg-muted sm:px-3 sm:text-sm data-[state=active]:bg-brand-soft data-[state=active]:font-semibold data-[state=active]:shadow-none"
              >
                <Icon className="hidden size-4 shrink-0 lg:block" aria-hidden="true" />
                {label}
              </TabsTrigger>
            ))}
          </TabsList>
        </div>
        <TabsContent value="attention" className="mt-0">
          <DashboardCalendar
            key={`${activeOrg.org_id}:${session.userId}:${activeOrg.custom_role}`}
            today={today}
            selection={search}
            onSelectionChange={(change) =>
              void navigate({
                search: (prev) => ({ ...prev, ...change }),
                replace: true,
                resetScroll: false,
              })
            }
            attention={
              <DashboardAttention
                items={operations?.overdueItems ?? []}
                status={dashboardStatus}
                taskCoverageNotice={taskCoverageNotice}
              />
            }
          />
        </TabsContent>

        {activeTab !== "attention" &&
          (dashboardStatus ??
            (data && operations && (
              <>
                {/* TAB 2: DUE TODAY */}
                <TabsContent value="today" className="mt-4 space-y-4 focus-visible:outline-none">
                  <MyTasksCard orgId={activeOrg.org_id} today={today} />
                  <Card className="dashboard-panel overflow-hidden border-border shadow-xs">
                    <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3 border-b border-border bg-card/60 px-5 py-3.5">
                      <div className="flex items-center gap-2">
                        <p className="text-sm font-semibold text-foreground">
                          {tasksIncomplete
                            ? "Available work due today"
                            : `${operations.counts.dueToday} ${countLabel(operations.counts.dueToday, "action")} scheduled for completion today`}
                        </p>
                      </div>
                    </CardHeader>
                    {taskCoverageNotice}
                    <CardContent className="p-0">
                      {operations.dueTodayItems.length === 0 ? (
                        !tasksIncomplete && (
                          <EmptyState
                            icon={CheckCircle2}
                            title="Nothing Due Today"
                            description="No tasks or installation milestones scheduled for completion today."
                          />
                        )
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
                          {tasksIncomplete
                            ? "Available deadlines in the next 7 days"
                            : `${operations.counts.upcoming} upcoming ${countLabel(operations.counts.upcoming, "deadline")} in the next 7 days`}
                        </p>
                        <span className="text-xs text-muted-foreground hidden sm:inline">
                          · Chronologically ordered
                        </span>
                      </div>
                    </CardHeader>
                    {taskCoverageNotice}
                    <CardContent className="p-0">
                      {operations.upcomingItems.length === 0 ? (
                        !tasksIncomplete && (
                          <EmptyState
                            icon={Calendar}
                            title="No Upcoming Deadlines"
                            description="No tasks or installation milestones are due in the next 7 days."
                          />
                        )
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
                <TabsContent
                  value="workflows"
                  className="mt-4 space-y-5 focus-visible:outline-none"
                >
                  {/* 8-Stage Progression Tracker */}
                  <StagePipelineTracker stages={operations.stageDistribution} />

                  {/* Active Installation Workflows List */}
                  <Card className="dashboard-panel overflow-hidden border-border shadow-xs">
                    <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 border-b border-border bg-card/60 p-4">
                      <div className="min-w-0">
                        <h2 className="flex items-center gap-2 text-base leading-none font-bold tracking-tight text-foreground">
                          <Wrench className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
                          Active Installation Pipelines ({operations.counts.activeInstallations})
                        </h2>
                        <p className="mt-0.5 text-xs text-muted-foreground">
                          All leads currently progressing through heat pump electrification
                          workflows.
                        </p>
                      </div>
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
                  <DashboardOverviewMetrics totals={data.totals} />
                  <SalesPerformance />

                  {/* Pipeline Donut and Sources */}
                  <div className="grid gap-5 xl:grid-cols-[1.65fr_1fr]">
                    {/* Pipeline Overview Chart */}
                    <Card className="dashboard-panel min-w-0">
                      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3 space-y-0 p-5">
                        <div>
                          <h2 className="text-base leading-none font-semibold tracking-tight">
                            Pipeline distribution
                          </h2>
                          <p className="mt-1 text-xs text-muted-foreground">
                            All leads by current status
                          </p>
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
                              <circle
                                cx="80"
                                cy="80"
                                r="64"
                                fill="none"
                                strokeWidth="16"
                                className="stroke-muted"
                              />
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
                              <span className="text-3xl font-semibold tabular-nums">
                                {data.totals.leads}
                              </span>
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
                                    <span
                                      className={`h-2 w-2 rounded-full ${stageStyle[row.status]?.dot ?? "bg-primary"}`}
                                    />
                                    {row.status}
                                  </span>
                                  <span className="font-medium tabular-nums">
                                    {row.count}
                                    <span className="ml-2 text-muted-foreground">
                                      {data.totals.leads
                                        ? Math.round((row.count / data.totals.leads) * 100)
                                        : 0}
                                      %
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
                        <h2 className="text-base leading-none font-semibold tracking-tight">
                          Leads by source
                        </h2>
                        <p className="text-xs text-muted-foreground">
                          Where customer acquisition originates
                        </p>
                      </CardHeader>
                      <CardContent className="max-h-60 space-y-3.5 overflow-y-auto p-5 pt-0">
                        {data.bySource.length === 0 ? (
                          <p className="text-sm text-muted-foreground">No data yet.</p>
                        ) : (
                          data.bySource.map((row, index) => (
                            <div key={row.source}>
                              <div className="mb-1.5 flex items-center justify-between gap-2 text-sm">
                                <span className="break-words capitalize">
                                  {row.source.replace(/-/g, " ")}
                                </span>
                                <span className="shrink-0 font-medium tabular-nums">
                                  {row.count}
                                </span>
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
                          <h2 className="text-base leading-none font-semibold tracking-tight">
                            Top open opportunities
                          </h2>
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
                                      {lead.estimated_value
                                        ? formatCurrency(Number(lead.estimated_value))
                                        : "—"}
                                    </span>
                                    <ArrowUpRight className="hidden h-4 w-4 shrink-0 text-muted-foreground sm:block" />
                                  </Link>
                                </li>
                              ))}
                            </ul>
                          )}
                        </CardContent>
                      </Card>
                    </div>

                    <div className="min-w-0 space-y-5">
                      {/* Recent Activity */}
                      <Card className="dashboard-panel flex h-96 min-w-0 flex-col overflow-hidden">
                        <CardHeader className="flex flex-row items-center justify-between space-y-0 p-4">
                          <h2 className="text-base leading-none font-semibold tracking-tight">
                            Recent activity
                          </h2>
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
                                      <span className="break-words font-medium">
                                        {item.leadName}
                                      </span>
                                    )}
                                    <p className="mt-0.5 whitespace-pre-wrap break-words text-xs leading-relaxed text-muted-foreground">
                                      {item.description ?? item.event_type}
                                    </p>
                                    {item.note && !item.description?.endsWith(`: ${item.note}`) ? (
                                      <p className="mt-0.5 whitespace-pre-wrap break-words text-xs text-muted-foreground">
                                        {item.note}
                                      </p>
                                    ) : null}
                                    <p className="mt-1.5 flex flex-wrap items-center gap-x-1 break-words text-[11px] text-muted-foreground">
                                      <ProfileAvatar
                                        name={item.actor}
                                        path={item.avatarPath}
                                        className="size-4 text-xs"
                                      />
                                      <span>by {item.actor} ·</span>
                                      {["call_logged", "text_logged", "visit_logged"].includes(
                                        item.event_type,
                                      )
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

                    </div>
                  </div>
                </TabsContent>
              </>
            )))}
      </Tabs>
    </div>
  );
}

function DashboardAttention({
  items,
  status,
  taskCoverageNotice,
}: {
  items: DashboardActionItem[];
  status: ReactNode;
  taskCoverageNotice: ReactNode;
}) {
  const [filter, setFilter] = useState<"all" | "task" | "workflow">("all");
  const filtered = filter === "all" ? items : items.filter((item) => item.type === filter);
  const overdueCount = `${items.length} ${taskCoverageNotice ? "known " : ""}overdue ${countLabel(items.length, "item")}`;
  const filters = [
    { value: "all", label: "All", count: items.length },
    { value: "task", label: "Tasks", count: items.filter((item) => item.type === "task").length },
    {
      value: "workflow",
      label: "Workflows",
      count: items.filter((item) => item.type === "workflow").length,
    },
  ] as const;

  return (
    <section
      className="flex min-h-0 flex-col overflow-hidden"
      aria-labelledby="dashboard-attention-title"
    >
      <div className="flex min-h-16 shrink-0 flex-wrap items-center justify-between gap-x-2 border-b bg-muted/25 px-4 py-2">
        <div>
          <h2 id="dashboard-attention-title" className="text-sm font-semibold">
            Needs attention
          </h2>
          {!status && items.length > 0 && (
            <p className="text-xs font-medium text-destructive">{overdueCount}</p>
          )}
        </div>
        {!status && items.length > 0 && (
          <Dialog
            onOpenChange={(open) => {
              if (open) setFilter("all");
            }}
          >
            <DialogTrigger asChild>
              <Button
                variant="ghost"
                size="sm"
                className="min-h-11 gap-1 px-2"
                aria-label="View all overdue"
              >
                View all
                <ArrowUpRight className="size-3.5" aria-hidden="true" />
              </Button>
            </DialogTrigger>
            <DialogContent className="flex h-dvh max-h-dvh w-full max-w-none flex-col gap-0 overflow-hidden rounded-none p-0 sm:h-auto sm:max-h-[85dvh] sm:w-[calc(100%-2rem)] sm:max-w-3xl sm:rounded-xl sm:p-0">
              <DialogHeader className="shrink-0 px-4 pt-5 pr-14 pb-3 sm:px-5 sm:pr-14">
                <DialogTitle>Overdue work</DialogTitle>
                <DialogDescription>{overdueCount}. Most overdue first.</DialogDescription>
              </DialogHeader>
              <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b px-4 pb-3 sm:px-5">
                <div
                  role="group"
                  aria-label="Filter overdue work"
                  className="flex flex-wrap gap-1 rounded-lg bg-muted p-1"
                >
                  {filters.map(({ value, label, count }) => (
                    <Button
                      key={value}
                      type="button"
                      size="sm"
                      variant={filter === value ? "outline" : "ghost"}
                      className="min-h-11 gap-1.5 px-2.5"
                      aria-pressed={filter === value}
                      onClick={() => setFilter(value)}
                    >
                      {label}
                      <span className="rounded-full bg-muted px-1.5 text-[11px] tabular-nums">
                        {count}
                      </span>
                    </Button>
                  ))}
                </div>
                <p role="status" className="sr-only">
                  {filtered.length} {countLabel(filtered.length, "item")}
                </p>
              </div>
              <div
                key={filter}
                role="region"
                aria-label="Overdue results"
                tabIndex={0}
                className="min-h-0 overflow-y-auto overscroll-contain bg-muted/25 px-3 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring sm:px-5"
              >
                {filtered.length ? (
                  <ul className="divide-y divide-border overflow-hidden rounded-lg border bg-card">
                    {filtered.map((item) => (
                      <ActionItemRow key={item.id} item={item} />
                    ))}
                  </ul>
                ) : (
                  <p className="px-4 py-5 text-sm text-muted-foreground">
                    No overdue items match this filter.
                  </p>
                )}
              </div>
            </DialogContent>
          </Dialog>
        )}
      </div>
      {!status && taskCoverageNotice}
      {status ??
        (items.length ? (
          <ul
            tabIndex={0}
            aria-label="Overdue items"
            className="min-h-0 divide-y divide-border focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring max-md:[&>li:nth-child(n+3)]:hidden md:max-h-[clamp(12rem,36dvh,23rem)] md:overflow-y-auto md:overscroll-contain @min-[54rem]:max-h-none"
          >
            {items.map((item) => (
              <ActionItemRow key={item.id} item={item} compact />
            ))}
          </ul>
        ) : !taskCoverageNotice ? (
          <p className="flex items-center gap-2 px-4 py-4 text-sm text-muted-foreground">
            <CheckCircle2 className="size-4 shrink-0 text-positive" aria-hidden="true" />
            Nothing overdue.
          </p>
        ) : null)}
    </section>
  );
}

/** Action Item Row for Needs Attention, Due Today, Upcoming, and Active lists. */
function ActionItemRow({
  item,
  compact = false,
}: {
  item: DashboardActionItem;
  compact?: boolean;
}) {
  const lateDays = item.daysRemaining == null ? null : Math.abs(item.daysRemaining);
  const isOverdue = item.status === "overdue";
  const deadlineLabel = isOverdue
    ? lateDays
      ? `${lateDays} ${countLabel(lateDays, "day")} overdue`
      : "Overdue"
    : item.status === "due_today"
      ? "Due today"
      : (item.dueDateFormatted ?? "No deadline");
  const deadlineDetails = [
    `${item.urgencyLabel}.`,
    item.dueDateFormatted ? "Deadline: " + item.dueDateFormatted + "." : null,
    item.daysInStage
      ? item.daysInStage + " " + countLabel(item.daysInStage, "day") + " in this stage."
      : null,
  ]
    .filter(Boolean)
    .join(" ");
  const assignees = item.assignees ?? (item.assignedTo ? [item.assignedTo] : []);
  const kind =
    item.type === "task" ? "Task" : item.type === "workflow" ? "Workflow stage" : "Follow-up";
  const WorkIcon =
    item.type === "task" ? ListChecks : item.type === "workflow" ? Wrench : UserCheck;
  const severity = item.severity === "today" ? "normal" : item.severity;
  const rowTone =
    severity === "normal"
      ? item.severity === "today"
        ? "border-l-4 border-l-primary bg-brand-soft/40"
        : "border-l-4 border-l-transparent"
      : getDeadlineRowClasses(severity);
  const deadlineTone =
    severity === "normal" ? "border-border bg-card" : getDeadlineBadgeClasses(severity);
  const actionLabel = item.type === "task" ? "Open task" : "Open lead";
  const deadline = compact ? (
    <ContextualHelp
      label={item.title + " deadline"}
      description={deadlineDetails}
      triggerText={deadlineLabel}
      triggerClassName={
        severity === "critical"
          ? "text-rose-700 dark:text-rose-300"
          : "text-amber-800 dark:text-amber-300"
      }
    />
  ) : (
    <div className="flex min-w-0 items-center gap-0.5">
      <span className={cn("rounded-full border px-2 py-0.5 text-xs font-semibold", deadlineTone)}>
        {deadlineLabel}
      </span>
      <ContextualHelp label={item.title + " deadline"} description={deadlineDetails} />
    </div>
  );

  return (
    <li
      className={cn(
        "grid min-w-0 gap-1 px-3",
        compact ? "grid-cols-[minmax(0,1fr)_auto] items-center py-1.5" : "py-2.5",
        !compact && "sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center sm:gap-3 sm:px-4",
        compact ? "hover:bg-muted/30" : rowTone,
      )}
    >
      <div className={cn("flex min-w-0 items-start", compact ? "gap-2" : "gap-2.5")}>
        <span
          title={compact ? kind : undefined}
          className={cn(
            "mt-0.5 grid shrink-0 place-items-center",
            !compact && "size-8 rounded-md border border-border bg-card text-muted-foreground",
            compact &&
              (item.type === "task"
                ? "size-6 text-sky-800 dark:text-sky-200"
                : "size-6 text-violet-800 dark:text-violet-200"),
          )}
        >
          <WorkIcon className="size-4" aria-hidden="true" />
        </span>
        <div className="min-w-0 break-words">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
            <p className="text-sm font-semibold">{item.title}</p>
            <span className={compact ? "sr-only" : "text-xs text-muted-foreground"}>{kind}</span>
          </div>
          <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
            <span className={compact ? undefined : "font-medium text-foreground"}>
              {item.leadName}
            </span>
            {assignees.length ? <AssigneeAvatars people={assignees} /> : <span>Unassigned</span>}
          </div>
          {compact && deadline}
        </div>
      </div>
      <div
        className={cn(
          compact ? "contents" : "flex flex-wrap items-center justify-between gap-1 sm:justify-end",
        )}
      >
        {!compact && deadline}
        <Button
          variant="ghost"
          size={compact ? "icon" : "sm"}
          className={cn("min-h-11", compact && "min-w-11")}
          asChild
        >
          {!item.leadId || (item.type === "task" && item.canOpenLead === false) ? (
            <Link
              to="/tasks"
              hash={item.id}
              aria-label={`Open task ${item.title}`}
              title={actionLabel}
            >
              {compact ? <ArrowRight aria-hidden="true" /> : actionLabel}
            </Link>
          ) : (
            <Link
              to="/leads/$leadId"
              params={{ leadId: item.leadId }}
              {...(item.type === "task" && { hash: item.id })}
              aria-label={
                item.type === "task" ? "Open task " + item.title : "Open lead " + item.leadName
              }
              title={actionLabel}
            >
              {!compact && actionLabel}
              <ArrowRight aria-hidden="true" />
            </Link>
          )}
        </Button>
      </div>
    </li>
  );
}

function StagePipelineTracker({ stages }: { stages: InstallationStageSummary[] }) {
  const [selected, setSelected] = useState<WorkflowType>("general_rebates");
  const types = [...new Set(stages.flatMap((stage) => stage.workflowType ?? []))];
  const current = types.includes(selected) ? selected : types[0];
  const activeStages = stages.filter(
    (s) => s.id !== "not_started" && current && s.workflowType === current,
  );
  const totalInWorkflow = activeStages.reduce((sum, s) => sum + s.count, 0);

  return (
    <Card className="dashboard-panel">
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3 space-y-0 p-4">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="flex items-center gap-2 text-base leading-none font-bold tracking-tight">
              <Layers className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
              Installation Workflow Progression
            </h2>
            <Badge
              variant="outline"
              className="text-xs font-semibold border-primary/30 bg-brand-soft text-primary"
            >
              {totalInWorkflow} in workflow
            </Badge>
          </div>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {current
              ? (activeStages[0]?.workflowLabel ?? WORKFLOW_LABELS[current] ?? "Workflow")
              : "No workflow activity yet"}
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
        {current && types.length > 1 && (
          <Tabs
            value={current}
            onValueChange={(value) => setSelected(value as typeof selected)}
            className="mb-3"
          >
            <TabsList mobileRail aria-label="Installation workflow" className="h-auto flex-wrap">
              {types.map((type) => (
                <TabsTrigger key={type} value={type}>
                  {stages.find((s) => s.workflowType === type)?.workflowLabel ??
                    WORKFLOW_LABELS[type] ??
                    "Workflow"}
                </TabsTrigger>
              ))}
            </TabsList>
          </Tabs>
        )}
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 lg:grid-cols-8">
          {activeStages.map((stage, idx) => {
            const hasLeads = stage.count > 0;
            const isCompleted = stage.isTerminal;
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
                          isCompleted
                            ? "bg-emerald-600 text-white"
                            : "bg-primary text-primary-foreground"
                        }`}
                      >
                        {stage.count}
                      </span>
                    ) : (
                      <span className="text-muted-foreground/60">0</span>
                    )}
                  </div>
                  <p className="mt-1.5 break-words text-xs font-bold leading-tight sm:line-clamp-2">
                    {stage.name}
                  </p>
                </div>
                <div className="mt-2.5 flex items-center justify-between text-[10px] text-muted-foreground font-semibold">
                  <span>
                    {hasLeads ? `${stage.count} ${countLabel(stage.count, "lead")}` : "0 leads"}
                  </span>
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

function MyTasksCard({ orgId, today }: { orgId: string; today: string }) {
  const fetchTasks = useServerFn(listMyTasks);
  const { data, isPending, isError, isFetching, refetch } = useQuery({
    queryKey: ["tasks", orgId, "mine", today],
    queryFn: () => fetchTasks({ data: { orgId, scope: "mine", today } }),
  });
  const overdue = data?.overdue ?? [];
  const due = [...overdue, ...(data?.today ?? [])];
  return (
    <Card className="dashboard-panel">
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 space-y-0 p-4">
        <h2 className="flex items-center gap-2 text-base leading-none font-semibold tracking-tight">
          <ListChecks className="h-4 w-4 text-primary" />
          My assigned tasks
        </h2>
        <Button asChild variant="ghost" size="sm">
          <Link to="/tasks" aria-label="View all tasks">
            <ArrowUpRight className="h-4 w-4" />
          </Link>
        </Button>
      </CardHeader>
      <CardContent className="max-h-60 overflow-y-auto p-4 pt-0">
        {isError ? (
          <div className="space-y-2">
            <p role="alert" className="text-sm text-destructive">
              Could not load your assigned tasks.
            </p>
            <Button
              variant="outline"
              size="sm"
              disabled={isFetching}
              onClick={() => void refetch()}
            >
              {isFetching ? "Retrying…" : "Try again"}
            </Button>
          </div>
        ) : isPending ? (
          <p role="status" className="text-sm text-muted-foreground">
            Loading assigned tasks…
          </p>
        ) : data?.unavailable ? (
          <p className="text-sm text-muted-foreground">
            Assigned tasks are unavailable in this workspace.
          </p>
        ) : due.length ? (
          <>
            {overdue.length > 0 && (
              <p className="mb-2.5 text-xs font-semibold text-destructive">
                {overdue.length} overdue {countLabel(overdue.length, "task")}
              </p>
            )}
            <ul className="divide-y divide-border">
              <TaskRows
                tasks={due.slice(0, 6)}
                orgId={orgId}
                isOverdue={(task) => task.due_date < today}
              />
            </ul>
          </>
        ) : (
          <p className="text-sm text-muted-foreground">Nothing due today.</p>
        )}
      </CardContent>
    </Card>
  );
}
