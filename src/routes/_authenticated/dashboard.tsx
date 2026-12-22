import { ContextualHelp } from "@/components/app/contextual-help";
import {
  DashboardCalendar,
  type DashboardScheduleSearch,
} from "@/components/app/dashboard-calendar";
import { readWithDeadline } from "@/lib/read-deadline";
import { DashboardOverviewMetrics } from "@/components/app/dashboard-overview-metrics";
import { ProfileAvatar } from "@/components/app/profile-avatar";
import { AssigneeAvatars } from "@/components/app/assignee-avatars";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  Fragment,
  lazy,
  Suspense,
  useEffect,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { z } from "zod";
import {
  getDeadlineBadgeClasses,
  getDeadlineRowClasses,
  getDeadlineTextClasses,
  WORKFLOW_LABELS,
  type DeadlineRulesConfig,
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
  Search,
  SlidersHorizontal,
  Sparkles,
  UserCheck,
  Wrench,
  X,
  type LucideIcon,
} from "lucide-react";
import {
  getDashboard,
  type DashboardActionItem,
  type DashboardData,
  type InstallationStageSummary,
} from "@/lib/orgs.functions";
import { countLabel } from "@/lib/count-label";
import { dashboardDay } from "@/lib/dashboard-date";
import { crmUuid } from "@/lib/validation";
import { formatActivityTime } from "@/lib/lead-activity";
import { listMyTasks } from "@/lib/tasks.functions";
import { useWorkspace, ListSkeleton } from "@/components/app/workspace";

import { Skeleton, SkeletonRegion } from "@/components/ui/skeleton";
import { NewLeadDialog, StatusBadge } from "@/components/app/leads-ui";
import { TaskRows } from "@/components/app/tasks-ui";
import { formatCurrency, formatDate } from "@/lib/active-org";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { SectionSelect } from "@/components/ui/section-select";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";

const SalesPerformance = lazy(() =>
  import("@/components/app/household-sales").then((module) => ({
    default: module.SalesPerformance,
  })),
);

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

  const isMobile = useSyncExternalStore(
    subscribeToDashboardMobile,
    isDashboardMobileViewport,
    serverDashboardMobileViewport,
  );
  const activeTab: DashboardTab = search["tab"] || "attention";
  const setActiveTab = (tab: DashboardTab) => {
    navigate({ search: (prev) => ({ ...prev, tab }), replace: true });
  };
  const { data, isLoading, isError, isFetching, refetch } = useQuery({
    queryKey: ["dashboard", activeOrg.org_id, today, session.userId, activeOrg.custom_role],
    queryFn: ({ signal }) =>
      readWithDeadline(async (requestSignal) => {
        const dashboard = await fetchDashboard({
          data: { orgId: activeOrg.org_id, today },
          signal: requestSignal,
        });
        if (!dashboard?.operations || !dashboard.totals)
          throw new Error("The server returned an invalid dashboard response.");
        return dashboard;
      }, signal),
    staleTime: 60_000,
    retry: false,
    networkMode: "always",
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
    <DashboardSkeleton tab={activeTab} />
  ) : null;

  return (
    <div className="mx-auto max-w-[1800px] px-3 pt-2 pb-24 sm:px-6 sm:pt-5 sm:pb-8 lg:px-8">
      <Tabs
        value={activeTab}
        onValueChange={(val) => setActiveTab(val as DashboardTab)}
        className="min-w-0"
      >
        <header className="mb-3 flex items-center justify-between gap-3 sm:mb-4 sm:flex-wrap sm:gap-x-5 sm:gap-y-2">
          <div className="min-w-0 space-y-0.5">
            <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">Dashboard</h1>
            <p className="text-sm text-muted-foreground">
              <time dateTime={today}>{dashboardDate.format(new Date(today))}</time>
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              className="hidden min-h-9 bg-card sm:inline-flex"
              asChild
            >
              <Link to="/tasks">
                <ListChecks className="size-4" aria-hidden="true" />
                My tasks
              </Link>
            </Button>
            <NewLeadDialog orgId={activeOrg.org_id} dashboardMobile />
          </div>
        </header>
        <div className="mb-4 hidden rounded-xl border bg-card p-1 sm:block">
          <TabsList
            mobileRail
            aria-label="Dashboard sections"
            className="flex h-auto w-full gap-0.5 border-0 md:h-auto bg-transparent p-0 md:grid md:grid-cols-5 md:gap-1"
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
                deadlineRules={operations?.deadlineRules}
              />
            }
          />
        </TabsContent>

        {activeTab !== "attention" &&
          (dashboardStatus ??
            (data && operations && (
              <>
                {/* TAB 2: DUE TODAY */}
                <TabsContent
                  value="today"
                  className="mt-0 space-y-4 focus-visible:outline-none sm:mt-4"
                >
                  <MyTasksCard
                    orgId={activeOrg.org_id}
                    today={today}
                    scheduledItems={operations.dueTodayItems}
                    taskCoverageNotice={taskCoverageNotice}
                    deadlineRules={operations.deadlineRules}
                  />
                </TabsContent>

                {/* TAB 3: UPCOMING */}
                <TabsContent value="upcoming" className="mt-0 focus-visible:outline-none sm:mt-4">
                  <Card className="dashboard-panel overflow-hidden border-border shadow-xs">
                    <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3 border-b border-border bg-card/60 px-5 py-3.5 max-sm:px-4">
                      <div className="flex items-center gap-2 max-sm:w-full">
                        <div className="hidden w-full items-start justify-between gap-3 max-sm:flex">
                          <div>
                            <h2 className="text-base font-semibold tracking-tight">Next 7 days</h2>
                            <p className="mt-0.5 text-xs text-muted-foreground">
                              {tasksIncomplete ? "Available deadlines" : "Tasks and milestones"}
                            </p>
                          </div>
                          {!tasksIncomplete && (
                            <span className="shrink-0 rounded-full bg-brand-soft px-2.5 py-1 text-xs font-semibold">
                              {operations.counts.upcoming}{" "}
                              {countLabel(operations.counts.upcoming, "deadline")}
                            </span>
                          )}
                        </div>
                        <p className="text-sm font-semibold text-foreground max-sm:hidden">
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
                            mobileSchedule
                            description="No tasks or installation milestones are due in the next 7 days."
                          />
                        )
                      ) : (
                        <UpcomingScheduleList
                          items={operations.upcomingItems}
                          deadlineRules={operations.deadlineRules}
                        />
                      )}
                    </CardContent>
                  </Card>
                </TabsContent>

                {/* TAB 4: ALL WORKFLOWS */}
                <TabsContent value="workflows" className="mt-0 focus-visible:outline-none sm:mt-4">
                  <DashboardWorkflows
                    stages={operations.stageDistribution}
                    items={operations.activeInstallations}
                    totalCount={operations.counts.activeInstallations}
                    deadlineRules={operations.deadlineRules}
                  />
                </TabsContent>

                {/* TAB 5: OVERVIEW & ANALYTICS */}
                <TabsContent
                  value="overview"
                  className="mt-0 space-y-4 focus-visible:outline-none sm:mt-4 sm:space-y-6"
                >
                  {isMobile ? (
                    <MobileDashboardOverview data={data} />
                  ) : (
                    <div className="hidden space-y-6 sm:block">
                      <DashboardOverviewMetrics totals={data.totals} />
                      <Suspense
                        fallback={
                          <ListSkeleton
                            rows={4}
                            layout="people"
                            message="Loading sales performance…"
                          />
                        }
                      >
                        <SalesPerformance />
                      </Suspense>

                      {/* Pipeline Donut and Sources */}
                      <div className="grid gap-5 xl:grid-cols-[1.65fr_1fr]">
                        {/* Pipeline Overview Chart */}
                        <PipelineDistributionCard
                          pipeline={data.pipeline}
                          totalLeads={data.totals.leads}
                        />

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
                          {/* Top Leads */}
                          <Card className="dashboard-panel flex h-96 min-w-0 flex-col overflow-hidden">
                            <CardHeader className="flex flex-row items-center justify-between gap-3 space-y-0 p-4">
                              <h2 className="text-base leading-none font-semibold tracking-tight">
                                Top Leads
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
                              aria-label="Top Leads list"
                            >
                              {data.topLeads.length === 0 ? (
                                <p className="p-4 text-sm text-muted-foreground">
                                  No open leads yet.
                                </p>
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
                                    <li
                                      key={item.id}
                                      className="relative flex gap-3 pb-4 last:pb-0"
                                    >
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
                                        {item.note &&
                                        !item.description?.endsWith(`: ${item.note}`) ? (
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
                    </div>
                  )}
                </TabsContent>
              </>
            )))}
      </Tabs>
      <nav
        aria-label="Dashboard sections"
        className="fixed inset-x-3 bottom-[max(0.75rem,env(safe-area-inset-bottom))] z-40 mx-auto max-w-[440px] rounded-[20px] border border-primary-foreground/10 bg-primary/95 p-1.5 shadow-[0_12px_32px_rgba(12,36,23,0.24)] backdrop-blur-md sm:hidden"
      >
        <div className="relative grid grid-cols-5 items-center">
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0 left-0 w-1/5 p-0.5 transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none"
            style={{
              transform: `translateX(${
                Math.max(
                  0,
                  dashboardTabs.findIndex((t) => t.value === activeTab),
                ) * 100
              }%)`,
            }}
          >
            <span className="block h-full w-full rounded-[14px] bg-brand-soft shadow-xs" />
          </span>
          {dashboardTabs.map(({ value, label, icon: Icon }) => {
            const active = activeTab === value;
            return (
              <button
                key={value}
                type="button"
                aria-label={label}
                aria-current={active ? "page" : undefined}
                onClick={() => setActiveTab(value)}
                className={cn(
                  "relative z-10 flex min-h-[50px] min-w-0 flex-col items-center justify-center gap-1 rounded-[14px] px-1 py-1.5 text-[10px] leading-tight select-none transition-colors duration-200 active:scale-95 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring motion-reduce:transition-none",
                  active
                    ? "font-semibold text-foreground"
                    : "font-medium text-primary-foreground/75 hover:text-primary-foreground",
                )}
              >
                <Icon
                  className={cn(
                    "size-[18px] transition-transform duration-200 motion-reduce:transition-none",
                    active && "-translate-y-px text-foreground",
                  )}
                  strokeWidth={active ? 2.1 : 1.75}
                  aria-hidden="true"
                />
                <span className="whitespace-nowrap">{value === "today" ? "Today" : label}</span>
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
}

function MobileDashboardOverview({ data }: { data: DashboardData }) {
  const triggerClass =
    "min-h-11 min-w-0 rounded-lg px-1.5 text-center text-xs leading-tight data-[state=active]:bg-brand-soft data-[state=active]:font-semibold data-[state=active]:text-foreground data-[state=active]:shadow-none";
  const panelClass = "mt-0 min-w-0 space-y-3 data-[state=inactive]:hidden";
  const { totals } = data;
  const metrics: { label: string; value: string; note?: string | undefined }[] = [
    {
      label: "Total leads",
      value: String(totals.leads),
      note: `${totals.open} open · ${totals.newLast30} new in 30 days`,
    },
    {
      label: "Win rate",
      value: `${totals.winRate}%`,
      note: `${totals.won} won · ${totals.lost} lost`,
    },
    ...(totals.pipelineValue === null
      ? []
      : [{ label: "Pipeline value", value: formatCurrency(totals.pipelineValue) }]),
    ...(totals.wonValue === null
      ? []
      : [
          {
            label: "Won value",
            value: formatCurrency(totals.wonValue),
            note:
              totals.avgDealValue === null
                ? undefined
                : `Avg. deal ${formatCurrency(totals.avgDealValue)}`,
          },
        ]),
  ];

  return (
    <Tabs defaultValue="snapshot" className="grid min-w-0 gap-3 sm:hidden">
      <TabsList
        aria-label="Overview views"
        className="grid w-full grid-cols-3 gap-1 rounded-xl border bg-card p-1"
      >
        <TabsTrigger value="snapshot" className={triggerClass}>
          Snapshot
        </TabsTrigger>
        <TabsTrigger value="outreach" className={triggerClass}>
          Outreach
        </TabsTrigger>
        <TabsTrigger value="leads" className={triggerClass}>
          Leads &amp; activity
        </TabsTrigger>
      </TabsList>
      <TabsContent value="snapshot" className={panelClass}>
        <Card className="min-w-0 gap-0 overflow-hidden py-0 shadow-none">
          <h2 className="px-3 pt-3 pb-2 text-sm font-semibold">At a glance</h2>
          <dl className="grid grid-cols-2 gap-px border-t bg-border">
            {metrics.map(({ label, value, note }) => (
              <div key={label} className="min-w-0 bg-card px-3 py-2.5">
                <dt className="text-xs font-medium text-muted-foreground">{label}</dt>
                <dd className="mt-0.5 text-xl leading-tight font-semibold tabular-nums [overflow-wrap:anywhere]">
                  {value}
                </dd>
                {note && (
                  <dd className="mt-1 text-xs leading-snug text-muted-foreground">{note}</dd>
                )}
              </div>
            ))}
          </dl>
        </Card>
        <MobileOverviewBreakdown
          title="Pipeline distribution"
          subtitle="Leads by current status"
          linkToLeads
          total={totals.leads}
          rows={data.pipeline.map(({ status, count }) => ({
            label: status,
            count,
            bar: stageStyle[status]?.bar ?? "bg-primary",
          }))}
          empty="No leads to show yet."
        />
        <MobileOverviewBreakdown
          title="Leads by source"
          subtitle="Where leads came from"
          total={totals.leads}
          rows={data.bySource.map(({ source, count }) => ({
            label: source,
            count,
            bar: "bg-muted-foreground",
          }))}
          empty="No lead sources recorded yet."
        />
      </TabsContent>
      <TabsContent value="outreach" forceMount className={panelClass}>
        <Suspense
          fallback={<ListSkeleton rows={3} layout="people" message="Loading sales performance." />}
        >
          <SalesPerformance dashboardMobile />
        </Suspense>
      </TabsContent>
      <TabsContent value="leads" className={panelClass}>
        <Card className="min-w-0 gap-0 overflow-hidden py-0 shadow-none">
          <div className="flex items-center justify-between gap-2 border-b px-3">
            <h2 className="py-3 text-sm font-semibold">Top leads</h2>
            <Button
              asChild
              variant="ghost"
              size="sm"
              className="-mr-1 min-h-11 shrink-0 px-2 text-xs"
            >
              <Link to="/leads">
                All leads <ArrowUpRight aria-hidden="true" />
              </Link>
            </Button>
          </div>
          {data.topLeads.length === 0 ? (
            <p className="p-3 text-sm text-muted-foreground">No open leads yet.</p>
          ) : (
            <ul className="divide-y">
              {data.topLeads.map((lead) => (
                <li key={lead.id}>
                  <Link
                    to="/leads/$leadId"
                    params={{ leadId: lead.id }}
                    className="grid min-h-12 grid-cols-[minmax(0,1fr)_fit-content(36%)_0.875rem] items-center gap-2 px-3 py-2.5 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring active:bg-muted"
                  >
                    <div className="min-w-0">
                      <p className="mb-1 text-sm leading-snug font-medium [overflow-wrap:anywhere]">
                        {lead.name}
                      </p>
                      <StatusBadge status={lead.status} />
                    </div>
                    <span className="text-right text-xs font-semibold tabular-nums [overflow-wrap:anywhere]">
                      <span className="sr-only">Estimated value: </span>
                      {lead.estimated_value === null
                        ? "—"
                        : formatCurrency(Number(lead.estimated_value))}
                    </span>
                    <ChevronRight className="size-3.5 text-muted-foreground" aria-hidden="true" />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card className="min-w-0 gap-0 overflow-hidden py-0 shadow-none">
          <h2 className="border-b px-3 py-3 text-sm font-semibold">Recent activity</h2>
          {data.recent.length === 0 ? (
            <p className="p-3 text-sm text-muted-foreground">No activity yet.</p>
          ) : (
            <ul className="divide-y">
              {data.recent.map((item) => (
                <li
                  key={item.id}
                  className="grid grid-cols-[1.5rem_minmax(0,1fr)] items-start gap-2 px-3 py-2.5"
                >
                  <span
                    className="mt-1.5 grid size-6 place-items-center rounded-full bg-muted text-muted-foreground"
                    aria-hidden="true"
                  >
                    {item.event_type.endsWith("_logged") ? (
                      <Phone className="size-3" />
                    ) : (
                      <CheckCheck className="size-3" />
                    )}
                  </span>
                  <div className="min-w-0 [overflow-wrap:anywhere]">
                    {item.lead_id ? (
                      <Link
                        to="/leads/$leadId"
                        params={{ leadId: item.lead_id }}
                        className="-mt-2 mb-[-0.5rem] inline-flex min-h-11 items-center text-sm font-semibold underline decoration-border underline-offset-2"
                      >
                        {item.leadName}
                      </Link>
                    ) : (
                      <p className="text-sm font-semibold">{item.leadName}</p>
                    )}
                    <p className="mt-0.5 text-sm leading-snug whitespace-pre-wrap">
                      {item.description ?? item.event_type}
                    </p>
                    {item.note && !item.description?.endsWith(`: ${item.note}`) && (
                      <p className="mt-1 text-xs whitespace-pre-wrap text-muted-foreground">
                        {item.note}
                      </p>
                    )}
                    <p className="mt-1 text-xs text-muted-foreground">
                      {item.actor} ·{" "}
                      {["call_logged", "text_logged", "visit_logged"].includes(item.event_type)
                        ? formatActivityTime(item.occurredAt)
                        : formatDate(item.created_at)}
                    </p>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </TabsContent>
    </Tabs>
  );
}

function MobileOverviewBreakdown({
  title,
  subtitle,
  total,
  rows,
  empty,
  linkToLeads = false,
}: {
  title: string;
  subtitle: string;
  total: number;
  rows: { label: string; count: number; bar: string }[];
  empty: string;
  linkToLeads?: boolean;
}) {
  return (
    <Card className="min-w-0 gap-0 overflow-hidden py-0 shadow-none">
      <div className="flex items-center justify-between gap-2 border-b px-3">
        <div className="py-2.5">
          <h2 className="text-sm font-semibold">{title}</h2>
          <p className="mt-0.5 text-xs text-muted-foreground">{subtitle}</p>
        </div>
        {linkToLeads && (
          <Button
            asChild
            variant="ghost"
            size="sm"
            className="-mr-1 min-h-11 shrink-0 px-2 text-xs"
          >
            <Link to="/leads">
              View leads <ArrowUpRight aria-hidden="true" />
            </Link>
          </Button>
        )}
      </div>
      {rows.length === 0 ? (
        <p className="p-3 text-sm text-muted-foreground">{empty}</p>
      ) : (
        <ul className="divide-y">
          {rows.map(({ label, count, bar }) => {
            const share = total > 0 ? (count / total) * 100 : 0;
            return (
              <li
                key={label}
                className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1.5 px-3 py-2"
              >
                <span className="text-sm leading-snug capitalize [overflow-wrap:anywhere]">
                  {label.replace(/[-_]/g, " ")}
                </span>
                <span className="text-right text-xs tabular-nums">
                  <span className="font-semibold">{count}</span>{" "}
                  <span className="ml-1 inline-block min-w-[2.25rem] text-muted-foreground">
                    {Math.round(share)}%
                  </span>
                </span>
                <span
                  aria-hidden="true"
                  className="col-span-2 h-1 overflow-hidden rounded-full bg-muted"
                >
                  <span
                    className={cn("block h-full rounded-full", bar)}
                    style={{ width: `${Math.min(share, 100)}%` }}
                  />
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}

function DashboardSkeleton({ tab }: { tab: DashboardTab }) {
  if (tab !== "overview" && tab !== "workflows") {
    return <ListSkeleton rows={tab === "attention" ? 3 : 4} message="Loading dashboard…" />;
  }
  return (
    <SkeletonRegion message="Loading dashboard…">
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {Array.from({ length: 4 }, (_, index) => (
            <div key={index} className="space-y-3 rounded-xl border bg-card p-4">
              <Skeleton className="h-3 w-20 max-w-full" />
              <Skeleton className="h-7 w-12 max-w-full" />
            </div>
          ))}
        </div>
        <Skeleton className="h-48 w-full rounded-xl" />
      </div>
    </SkeletonRegion>
  );
}

function DashboardAttention({
  items,
  status,
  taskCoverageNotice,
  deadlineRules,
}: {
  items: DashboardActionItem[];
  status: ReactNode;
  taskCoverageNotice: ReactNode;
  deadlineRules?: DeadlineRulesConfig | undefined;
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
      <div className="flex min-h-12 shrink-0 flex-wrap items-center justify-between gap-x-2 border-b bg-muted/25 px-3 py-2 sm:px-4">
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
                className="min-h-9 gap-1 px-2"
                aria-label="View all overdue"
              >
                View all
                <ArrowUpRight className="size-3.5" aria-hidden="true" />
              </Button>
            </DialogTrigger>
            <DialogContent className="flex h-dvh max-h-dvh w-full max-w-none flex-col gap-0 overflow-hidden rounded-none p-0 sm:h-auto sm:max-h-[85dvh] sm:w-[calc(100%-2rem)] sm:max-w-3xl sm:rounded-xl sm:p-0">
              <DialogHeader className="shrink-0 px-3 pt-3.5 pr-12 pb-2 sm:px-5 sm:pt-5 sm:pr-14 sm:pb-3">
                <DialogTitle className="text-base sm:text-lg">Overdue work</DialogTitle>
                <DialogDescription className="text-xs sm:text-sm">
                  {overdueCount}. Most overdue first.
                </DialogDescription>
              </DialogHeader>
              <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b px-3 pb-2 sm:px-5 sm:pb-3">
                <div
                  role="group"
                  aria-label="Filter overdue work"
                  className="flex flex-wrap gap-1 rounded-[14px] border border-border bg-card p-1 sm:rounded-lg sm:border-0 sm:bg-muted sm:p-1"
                >
                  {filters.map(({ value, label, count }) => {
                    const active = filter === value;
                    return (
                      <Button
                        key={value}
                        type="button"
                        size="sm"
                        variant="ghost"
                        className={cn(
                          "min-h-8 gap-1.5 rounded-[10px] px-2.5 text-xs sm:min-h-11 sm:rounded-md sm:text-sm",
                          active
                            ? "bg-brand-soft font-semibold text-foreground shadow-xs hover:bg-brand-soft sm:border sm:border-border sm:bg-background sm:hover:bg-background"
                            : "text-muted-foreground hover:bg-muted/60 hover:text-foreground sm:text-foreground sm:hover:bg-accent",
                        )}
                        aria-pressed={active}
                        onClick={() => setFilter(value)}
                      >
                        {label}
                        <span
                          className={cn(
                            "rounded-full px-1.5 text-[10px] tabular-nums sm:text-[11px]",
                            active
                              ? "bg-primary/15 text-foreground sm:bg-muted"
                              : "bg-muted text-foreground",
                          )}
                        >
                          {count}
                        </span>
                      </Button>
                    );
                  })}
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
                className="min-h-0 overflow-y-auto overscroll-contain bg-muted/25 px-2.5 pt-2 pb-[max(0.75rem,env(safe-area-inset-bottom))] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring sm:px-5 sm:pt-3"
              >
                {filtered.length ? (
                  <ul className="divide-y divide-border overflow-hidden rounded-lg border bg-card">
                    {filtered.map((item) => (
                      <ActionItemRow key={item.id} item={item} deadlineRules={deadlineRules} />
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
            className="min-h-0 divide-y divide-border focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring max-md:[&>li:nth-child(n+6)]:hidden md:max-h-[clamp(12rem,36dvh,23rem)] md:overflow-y-auto md:overscroll-contain @min-[54rem]:max-h-none"
          >
            {items.map((item) => (
              <ActionItemRow key={item.id} item={item} compact deadlineRules={deadlineRules} />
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

const mobileScheduleDate = new Intl.DateTimeFormat("en-US", {
  timeZone: "UTC",
  weekday: "short",
  month: "short",
  day: "numeric",
});

function MobileScheduleSection({
  children,
  overdue = false,
}: {
  children: ReactNode;
  overdue?: boolean;
}) {
  return (
    <li role="presentation" className="hidden bg-muted/30 px-3 py-2 max-sm:block">
      <h3 className={cn("text-xs font-semibold", overdue && "text-destructive")}>{children}</h3>
    </li>
  );
}

function UpcomingScheduleList({
  items,
  deadlineRules,
}: {
  items: DashboardActionItem[];
  deadlineRules?: DeadlineRulesConfig | undefined;
}) {
  return (
    <ul className="divide-y divide-border">
      {items.map((item, index) => {
        const startsDay = index === 0 || items[index - 1]?.dueDate !== item.dueDate;
        const date = item.dueDate ? new Date(item.dueDate) : null;
        return (
          <Fragment key={item.id}>
            {startsDay && (
              <MobileScheduleSection>
                {date && Number.isFinite(date.valueOf()) ? (
                  <time dateTime={item.dueDate ?? undefined}>
                    {mobileScheduleDate.format(date)}
                  </time>
                ) : (
                  "No date set"
                )}
              </MobileScheduleSection>
            )}
            <ActionItemRow item={item} mobileSchedule deadlineRules={deadlineRules} />
          </Fragment>
        );
      })}
    </ul>
  );
}

/** Action Item Row for Needs Attention, Due Today, Upcoming, and Active lists. */
function ActionItemRow({
  item,
  compact = false,
  uniform = false,
  mobileSchedule = false,
  mobileWorkflow = false,
  deadlineRules,
}: {
  item: DashboardActionItem;
  compact?: boolean;
  uniform?: boolean;
  mobileSchedule?: boolean;
  mobileWorkflow?: boolean;
  deadlineRules?: DeadlineRulesConfig | undefined;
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
  const severity = item.severity === "today" ? "warning" : item.severity;
  const rowTone =
    severity === "normal"
      ? ""
      : getDeadlineRowClasses(severity, deadlineRules)
          .replace(/\bborder-l-(?:4|\S+)/g, "")
          .trim();
  const deadlineTone =
    severity === "normal"
      ? "border-border bg-card"
      : getDeadlineBadgeClasses(severity, deadlineRules);
  const actionLabel = item.type === "task" ? "Open task" : "Open lead";
  const mobileDeadlineLabel =
    item.status === "upcoming" && item.daysRemaining != null && item.daysRemaining > 0
      ? item.daysRemaining === 1
        ? "Tomorrow"
        : "In " + item.daysRemaining + " days"
      : mobileWorkflow && isOverdue
        ? lateDays
          ? lateDays + "d overdue"
          : "Overdue"
        : deadlineLabel;
  const deadline = uniform ? (
    <span
      title={deadlineDetails}
      className={cn(
        "inline-flex items-center rounded-full border px-2 py-0.5 text-xs font-semibold",
        getDeadlineBadgeClasses(severity, deadlineRules),
      )}
    >
      {deadlineLabel}
    </span>
  ) : compact ? (
    <ContextualHelp
      label={item.title + " deadline"}
      description={deadlineDetails}
      triggerText={deadlineLabel}
      triggerClassName={cn(
        "text-[11px] font-medium",
        getDeadlineTextClasses(severity, deadlineRules),
      )}
    />
  ) : (
    <div className="flex min-w-0 items-center gap-0.5">
      <span
        className={cn(
          "rounded-full border px-1.5 py-px text-[10px] font-semibold sm:px-2 sm:py-0.5 sm:text-xs",
          deadlineTone,
        )}
      >
        {deadlineLabel}
      </span>
      <ContextualHelp label={item.title + " deadline"} description={deadlineDetails} />
    </div>
  );

  return (
    <li
      className={cn(
        "grid min-w-0 grid-cols-[auto_minmax(0,1fr)_auto] items-start gap-x-2 px-3 py-3 sm:items-center sm:gap-x-3 sm:px-4 sm:py-2.5",
        compact ? "hover:bg-muted/30" : rowTone,
        mobileWorkflow && "max-sm:border-l-2 max-sm:bg-card max-sm:py-2",
        mobileWorkflow && isOverdue
          ? "max-sm:border-l-destructive/65"
          : mobileWorkflow && "max-sm:border-l-transparent",
        mobileSchedule &&
          "max-sm:relative max-sm:grid-cols-[auto_minmax(0,1fr)_auto] max-sm:items-start max-sm:gap-x-2 max-sm:px-3 max-sm:py-1.5 max-sm:has-[a:focus-visible]:ring-2 max-sm:has-[a:focus-visible]:ring-inset max-sm:has-[a:focus-visible]:ring-ring",
      )}
    >
      <span
        title={kind}
        className={cn(
          "mt-0.5 grid size-7 shrink-0 place-items-center rounded-md border border-border/80 bg-card sm:mt-0 sm:size-8",
          item.type === "task"
            ? "text-sky-700 dark:text-sky-300"
            : item.type === "workflow"
              ? "text-violet-700 dark:text-violet-300"
              : "text-muted-foreground",
        )}
      >
        <WorkIcon className="size-3.5 sm:size-4" aria-hidden="true" />
      </span>
      <div
        className={cn("min-w-0 break-words", mobileSchedule && "max-sm:[overflow-wrap:anywhere]")}
      >
        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
          <p
            className={cn(
              "text-[13px] font-semibold leading-tight sm:text-sm",
              mobileSchedule && "max-sm:text-sm max-sm:leading-5",
            )}
          >
            <span className={mobileWorkflow ? "max-sm:hidden" : undefined}>{item.title}</span>
            {mobileWorkflow && (
              <span className="hidden sm:hidden max-sm:inline">{item.leadName || item.title}</span>
            )}
          </p>
          <span className={compact ? "sr-only" : "hidden text-xs text-muted-foreground sm:inline"}>
            {kind}
          </span>
        </div>
        <div
          className={cn(
            "mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] text-muted-foreground sm:gap-x-2 sm:text-xs",
            mobileSchedule && "max-sm:hidden",
          )}
        >
          <span className={compact || uniform ? undefined : "font-medium text-foreground/85"}>
            {item.leadName}
          </span>
          {assignees.length ? <AssigneeAvatars people={assignees} /> : <span>Unassigned</span>}
          {compact ? (
            <>
              <span aria-hidden="true">&middot;</span>
              {deadline}
            </>
          ) : (
            <div className="flex basis-full items-center sm:hidden">{deadline}</div>
          )}
        </div>
        {mobileWorkflow && (
          <p className="hidden text-xs leading-snug text-muted-foreground [overflow-wrap:anywhere] max-sm:block">
            {item.stageName || item.title}
          </p>
        )}
        {mobileSchedule && (
          <div className="-mr-6 hidden min-w-0 items-center gap-1.5 text-xs text-muted-foreground max-sm:flex">
            <span className="sr-only">{kind}</span>
            {!mobileWorkflow && (
              <span className="min-w-0 flex-1 truncate" title={item.leadName}>
                {item.leadName || kind}
              </span>
            )}
            {assignees.length ? (
              <span className="relative z-20 shrink-0 [&_button]:min-h-[44px] [&_button]:min-w-8 [&_button]:justify-center">
                <AssigneeAvatars people={assignees} maxVisible={1} compactMobileName />
              </span>
            ) : (
              <span className="shrink-0 text-[10px]">Unassigned</span>
            )}
            <ContextualHelp
              label={item.title + " deadline"}
              description={deadlineDetails}
              triggerText={mobileDeadlineLabel}
              triggerClassName={cn(
                "relative z-20 min-h-[44px] shrink-0 px-1 text-[11px]",
                getDeadlineTextClasses(severity, deadlineRules),
              )}
            />
          </div>
        )}
      </div>
      <div className="flex shrink-0 items-center gap-1.5">
        {!compact && <div className="hidden sm:flex sm:items-center">{deadline}</div>}
        <Button
          variant="ghost"
          size={compact || uniform ? "icon" : "sm"}
          className={cn(
            "size-7 shrink-0 p-0 sm:size-9",
            !compact && !uniform && "sm:w-auto sm:px-2.5",
            mobileSchedule &&
              "max-sm:-mr-1 max-sm:min-h-[44px] max-sm:min-w-[44px] max-sm:items-start max-sm:rounded-xl max-sm:pt-1.5 max-sm:after:absolute max-sm:after:inset-0 max-sm:after:z-10 max-sm:after:content-['']",
          )}
          asChild
        >
          {!item.leadId || (item.type === "task" && item.canOpenLead === false) ? (
            <Link
              to="/tasks"
              hash={item.id}
              aria-label={`Open task ${item.title}`}
              title={actionLabel}
            >
              {!compact && !uniform && <span className="hidden sm:inline">{actionLabel}</span>}
              <ArrowRight className="size-4" aria-hidden="true" />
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
              {!compact && !uniform && <span className="hidden sm:inline">{actionLabel}</span>}
              <ArrowRight className="size-4" aria-hidden="true" />
            </Link>
          )}
        </Button>
      </div>
    </li>
  );
}

function PipelineDistributionCard({
  pipeline,
  totalLeads,
}: {
  pipeline: Array<{ status: string; count: number }>;
  totalLeads: number;
}) {
  const [hoveredStatus, setHoveredStatus] = useState<string | null>(null);
  const activeRow = hoveredStatus ? pipeline.find((row) => row.status === hoveredStatus) : null;
  const activePercent =
    activeRow && totalLeads ? Math.round((activeRow.count / totalLeads) * 100) : 0;

  return (
    <Card className="dashboard-panel min-w-0">
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3 space-y-0 p-5">
        <div>
          <h2 className="text-base leading-none font-semibold tracking-tight">
            Pipeline distribution
          </h2>
          <p className="mt-1 text-xs text-muted-foreground">
            {activeRow
              ? `Showing ${activeRow.status} (${activeRow.count} of ${totalLeads} ${countLabel(totalLeads, "lead")})`
              : "All leads by current status"}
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
              aria-label={`Pipeline distribution across ${totalLeads} ${countLabel(totalLeads, "lead")}`}
            >
              <circle
                cx="80"
                cy="80"
                r="64"
                fill="none"
                strokeWidth="16"
                className="stroke-muted"
              />
              {pipeline.map((row, index) => {
                const share = totalLeads ? row.count / totalLeads : 0;
                const offset = totalLeads
                  ? pipeline.slice(0, index).reduce((sum, item) => sum + item.count, 0) / totalLeads
                  : 0;
                if (share <= 0) return null;
                const isActive = hoveredStatus === row.status;
                const isDimmed = hoveredStatus !== null && !isActive;
                return (
                  <circle
                    key={row.status}
                    cx="80"
                    cy="80"
                    r="64"
                    fill="none"
                    pathLength="100"
                    strokeWidth={isActive ? "20" : "16"}
                    strokeDasharray={`${Math.max(share * 100 - 0.7, 0)} ${100 - Math.max(share * 100 - 0.7, 0)}`}
                    strokeDashoffset={-offset * 100}
                    onMouseEnter={() => setHoveredStatus(row.status)}
                    onMouseLeave={() => setHoveredStatus(null)}
                    className={cn(
                      "transition-all duration-200",
                      stageStyle[row.status]?.stroke ?? "stroke-primary",
                      isDimmed && "opacity-35",
                    )}
                  >
                    <title>
                      {row.status}: {row.count} ({Math.round(share * 100)}%)
                    </title>
                  </circle>
                );
              })}
            </svg>
            <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
              <span className="text-3xl font-semibold tabular-nums">
                {activeRow ? activeRow.count : totalLeads}
              </span>
              <span className="mt-0.5 text-xs capitalize text-muted-foreground">
                {activeRow
                  ? `${activeRow.status} · ${activePercent}%`
                  : `Total ${countLabel(totalLeads, "lead")}`}
              </span>
            </div>
          </div>
          <div className="w-full min-w-0 flex-1 space-y-1">
            {pipeline.map((row) => {
              const isActive = hoveredStatus === row.status;
              const isDimmed = hoveredStatus !== null && !isActive;
              const pct = totalLeads ? Math.round((row.count / totalLeads) * 100) : 0;
              return (
                <div
                  key={row.status}
                  onMouseEnter={() => setHoveredStatus(row.status)}
                  onMouseLeave={() => setHoveredStatus(null)}
                  className={cn(
                    "w-full rounded-lg px-2 py-1.5 transition-all",
                    isActive && "bg-muted/60",
                    isDimmed && "opacity-55",
                  )}
                >
                  <div className="mb-1 flex items-center justify-between gap-3 text-xs">
                    <span className="flex items-center gap-2 capitalize text-muted-foreground">
                      <span
                        className={`h-2 w-2 rounded-full ${stageStyle[row.status]?.dot ?? "bg-primary"}`}
                      />
                      <span className={cn(isActive && "font-semibold text-foreground")}>
                        {row.status}
                      </span>
                    </span>
                    <span className="font-medium tabular-nums">
                      {row.count}
                      <span className="ml-2 text-muted-foreground">{pct}%</span>
                    </span>
                  </div>
                  <div className="h-1.5 overflow-hidden rounded-full bg-muted">
                    <div
                      className={`h-full rounded-full transition-all duration-200 ${stageStyle[row.status]?.bar ?? "bg-primary"}`}
                      style={{
                        width: `${totalLeads ? (row.count / totalLeads) * 100 : 0}%`,
                      }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </CardContent>
    </Card>
  );
}

const dashboardMobileMedia = "(max-width: 639px)";

function subscribeToDashboardMobile(notify: () => void) {
  const media = window.matchMedia(dashboardMobileMedia);
  media.addEventListener("change", notify);
  return () => media.removeEventListener("change", notify);
}

function isDashboardMobileViewport() {
  return window.matchMedia(dashboardMobileMedia).matches;
}

const serverDashboardMobileViewport = () => false;

function DashboardWorkflows({
  stages,
  items,
  totalCount,
  deadlineRules,
}: {
  stages: InstallationStageSummary[];
  items: DashboardActionItem[];
  totalCount: number;
  deadlineRules?: DeadlineRulesConfig | undefined;
}) {
  const isMobile = useSyncExternalStore(
    subscribeToDashboardMobile,
    isDashboardMobileViewport,
    serverDashboardMobileViewport,
  );
  const desktopPanelProps = isMobile
    ? {}
    : { role: undefined, tabIndex: undefined, "aria-labelledby": undefined };
  const triggerClass =
    "min-h-[44px] min-w-0 rounded-lg px-2 text-center text-xs leading-tight data-[state=active]:bg-brand-soft data-[state=active]:font-semibold data-[state=active]:text-foreground data-[state=active]:shadow-none";

  return (
    <Tabs defaultValue="progress" className="grid min-w-0 gap-3 sm:gap-5">
      <TabsList
        aria-label="Workflows views"
        className="grid w-full grid-cols-2 gap-1 rounded-xl border bg-card p-1 sm:hidden"
      >
        <TabsTrigger value="progress" className={triggerClass}>
          Workflow Progress
        </TabsTrigger>
        <TabsTrigger value="installations" className={triggerClass}>
          Active Installations
        </TabsTrigger>
      </TabsList>
      <TabsContent
        value="progress"
        forceMount
        className="mt-0 min-w-0 max-sm:data-[state=inactive]:hidden"
        {...desktopPanelProps}
      >
        <StagePipelineTracker stages={stages} />
      </TabsContent>
      <TabsContent
        value="installations"
        forceMount
        className="mt-0 min-w-0 max-sm:data-[state=inactive]:hidden"
        {...desktopPanelProps}
      >
        <ActiveInstallationsCard
          items={items}
          totalCount={totalCount}
          deadlineRules={deadlineRules}
        />
      </TabsContent>
    </Tabs>
  );
}

function ActiveInstallationsCard({
  items,
  totalCount,
  deadlineRules,
}: {
  items: DashboardActionItem[];
  totalCount: number;
  deadlineRules?: DeadlineRulesConfig | undefined;
}) {
  const pageSize = 10;
  const [page, setPage] = useState(1);
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | DashboardActionItem["status"]>("all");
  const [stageFilter, setStageFilter] = useState<string>("all");

  const stageNames = Array.from(
    new Set(items.map((item) => item.stageName || item.title).filter(Boolean)),
  );
  const searchTerm = query.trim().toLowerCase();
  const filteredItems = items.filter((item) => {
    if (statusFilter !== "all" && item.status !== statusFilter) return false;
    if (stageFilter !== "all" && (item.stageName || item.title) !== stageFilter) return false;
    if (!searchTerm) return true;
    const ownerNames = [
      item.assignedTo?.name,
      ...(item.assignees ?? []).map((person) => person.name),
    ]
      .filter(Boolean)
      .join(" ");
    return `${item.leadName} ${item.stageName || item.title} ${ownerNames}`
      .toLowerCase()
      .includes(searchTerm);
  });

  const activeFilterCount = (statusFilter !== "all" ? 1 : 0) + (stageFilter !== "all" ? 1 : 0);
  const hasActiveControls = Boolean(searchTerm) || activeFilterCount > 0;
  const totalPages = Math.max(1, Math.ceil(filteredItems.length / pageSize));
  const currentPage = Math.min(page, totalPages);
  const start = (currentPage - 1) * pageSize;
  const visibleItems = filteredItems.slice(start, start + pageSize);

  const clearFilters = () => {
    setQuery("");
    setStatusFilter("all");
    setStageFilter("all");
    setPage(1);
  };

  return (
    <Card className="dashboard-panel overflow-hidden border-border shadow-xs">
      <CardHeader className="flex flex-col gap-3 border-b border-border bg-card/60 p-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <h2 className="flex items-center max-sm:hidden gap-2 text-base leading-none font-bold tracking-tight text-foreground">
            <Wrench className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
            Active Installation Pipelines (
            {hasActiveControls ? `${filteredItems.length} of ${totalCount}` : totalCount})
          </h2>
          <p className="mt-0.5 text-xs text-muted-foreground max-sm:hidden">
            All leads currently progressing through heat pump electrification workflows.
          </p>
          <div className="hidden items-center justify-between gap-2 max-sm:flex">
            <h2 className="flex min-w-0 items-center gap-2 text-base font-semibold tracking-tight">
              <Wrench className="size-4 shrink-0 text-primary" aria-hidden="true" />
              Active installations
            </h2>
            <span className="shrink-0 rounded-full bg-brand-soft px-2.5 py-1 text-xs font-semibold">
              {hasActiveControls ? filteredItems.length + " of " + totalCount : totalCount}
            </span>
          </div>
        </div>
        {items.length > 0 && (
          <div className="flex w-full items-center gap-2 sm:w-auto">
            <div className="relative min-w-0 flex-1 sm:w-48 md:w-56">
              <Search
                className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground"
                aria-hidden="true"
              />
              <Input
                value={query}
                onChange={(event) => {
                  setQuery(event.target.value);
                  setPage(1);
                }}
                placeholder="Search lead or stage…"
                aria-label="Search active installation pipelines"
                className={cn(
                  "h-8 pl-8 pr-7 text-xs max-sm:h-11 max-sm:text-base max-sm:placeholder:text-xs",
                  query ? "max-sm:pr-11" : "max-sm:pr-2",
                )}
              />
              {query && (
                <button
                  type="button"
                  onClick={() => {
                    setQuery("");
                    setPage(1);
                  }}
                  aria-label="Clear search"
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground max-sm:right-0 max-sm:grid max-sm:size-11 max-sm:place-items-center"
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              )}
            </div>
            <Popover>
              <PopoverTrigger asChild>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  aria-label="Filter active installation pipelines"
                  className="h-8 shrink-0 gap-1.5 px-2.5 text-xs max-sm:h-11 max-sm:px-3"
                >
                  <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Filter</span>
                  {activeFilterCount > 0 && (
                    <Badge
                      variant="secondary"
                      className="h-4 min-w-4 rounded-full px-1 text-[10px] leading-none"
                    >
                      {activeFilterCount}
                    </Badge>
                  )}
                </Button>
              </PopoverTrigger>
              <PopoverContent align="end" className="w-64 space-y-3 p-3">
                <div className="space-y-1.5">
                  <p className="text-xs font-semibold text-foreground">Schedule status</p>
                  <div className="flex flex-wrap gap-1.5">
                    {(
                      [
                        ["all", "All"],
                        ["overdue", "Overdue"],
                        ["due_today", "Due today"],
                        ["upcoming", "Upcoming"],
                        ["pending", "On track"],
                      ] as const
                    ).map(([value, label]) => (
                      <Button
                        key={value}
                        type="button"
                        size="sm"
                        variant={statusFilter === value ? "default" : "outline"}
                        className="h-7 px-2 text-xs max-sm:min-h-11"
                        onClick={() => {
                          setStatusFilter(value);
                          setPage(1);
                        }}
                      >
                        {label}
                      </Button>
                    ))}
                  </div>
                </div>
                {stageNames.length > 1 && (
                  <div className="space-y-1.5">
                    <p className="text-xs font-semibold text-foreground">Stage</p>
                    <SectionSelect
                      label="Stage"
                      value={stageFilter}
                      onChange={(value) => {
                        setStageFilter(value);
                        setPage(1);
                      }}
                    >
                      <option value="all">All stages</option>
                      {stageNames.map((name) => (
                        <option key={name} value={name}>
                          {name}
                        </option>
                      ))}
                    </SectionSelect>
                  </div>
                )}
                {activeFilterCount > 0 && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="h-7 w-full text-xs"
                    onClick={clearFilters}
                  >
                    Clear filters
                  </Button>
                )}
              </PopoverContent>
            </Popover>
          </div>
        )}
      </CardHeader>
      <CardContent className="p-0">
        {items.length === 0 ? (
          <EmptyState
            icon={Wrench}
            title="No Active Installation Workflows"
            mobileSchedule
            description="Leads appear here once they advance to an installation workflow stage."
          />
        ) : filteredItems.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-2 px-4 py-10 text-center">
            <p className="text-sm font-medium text-foreground">
              No matching installation pipelines
            </p>
            <p className="text-xs text-muted-foreground">
              Try a different search term or clear your active filters.
            </p>
            <Button type="button" variant="outline" size="sm" onClick={clearFilters}>
              Clear filters
            </Button>
          </div>
        ) : (
          <>
            <ul className="divide-y divide-border">
              {visibleItems.map((item) => (
                <ActionItemRow
                  key={item.id}
                  item={item}
                  mobileSchedule
                  mobileWorkflow
                  deadlineRules={deadlineRules}
                />
              ))}
            </ul>
            {totalPages > 1 && (
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border px-4 py-3 text-xs text-muted-foreground">
                <span>
                  Showing {start + 1}–{Math.min(start + pageSize, filteredItems.length)} of{" "}
                  {filteredItems.length}
                </span>
                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="max-sm:min-h-11"
                    disabled={currentPage <= 1}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                  >
                    Previous
                  </Button>
                  <span className="tabular-nums">
                    Page {currentPage} of {totalPages}
                  </span>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="max-sm:min-h-11"
                    disabled={currentPage >= totalPages}
                    onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  >
                    Next
                  </Button>
                </div>
              </div>
            )}
          </>
        )}
      </CardContent>
    </Card>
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
  const indexedStages = activeStages.map((stage, index) => ({ stage, step: index + 1 }));

  const mobileStageColumns =
    "grid grid-cols-[1.5rem_minmax(0,1fr)_auto_0.875rem] items-center gap-3";

  const trackTabItems =
    current && types.length > 1
      ? types.map((type) => ({
          type,
          label:
            stages.find((s) => s.workflowType === type)?.workflowLabel ??
            WORKFLOW_LABELS[type] ??
            "Workflow",
        }))
      : [];

  return (
    <Card className="dashboard-panel">
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2.5 space-y-0 p-3 sm:gap-3 sm:p-4 max-sm:hidden">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="flex items-center gap-2 text-base leading-none font-bold tracking-tight">
              <Layers className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
              <span className="max-sm:hidden">Installation Workflow Progression</span>
            </h2>
            <Badge
              variant="outline"
              className="text-xs font-semibold border-primary/30 bg-brand-soft text-primary"
            >
              {totalInWorkflow} in workflow
            </Badge>
          </div>
          <p className="mt-0.5 hidden text-xs text-muted-foreground sm:block">
            {current
              ? (activeStages[0]?.workflowLabel ?? WORKFLOW_LABELS[current] ?? "Workflow")
              : "No workflow activity yet"}
          </p>
        </div>
        <div className="flex w-full items-center justify-between gap-2 sm:w-auto sm:justify-end">
          <Button
            variant="ghost"
            size="sm"
            className="hidden h-8 px-2 text-xs sm:inline-flex sm:h-9 sm:px-3 sm:text-sm"
            asChild
          >
            <Link to="/leads">
              View all leads
              <ArrowUpRight className="ml-1 h-3.5 w-3.5 sm:h-4 sm:w-4" />
            </Link>
          </Button>
        </div>
      </CardHeader>
      <CardContent className="p-3 pt-0 sm:p-4 sm:pt-0">
        {current && trackTabItems.length > 0 && (
          <Tabs
            value={current}
            onValueChange={(value) => setSelected(value as typeof selected)}
            className="mb-3 hidden sm:block"
          >
            <TabsList mobileRail aria-label="Installation workflow" className="h-auto flex-wrap">
              {trackTabItems.map(({ type, label }) => (
                <TabsTrigger key={type} value={type}>
                  {label}
                </TabsTrigger>
              ))}
            </TabsList>
          </Tabs>
        )}
        <div className="space-y-2 pt-3 sm:hidden">
          <h2 className="sr-only">Workflow progress</h2>
          {current && trackTabItems.length > 0 && (
            <div className="w-full min-w-0">
              <Select
                value={current}
                onValueChange={(value) => {
                  setSelected(value as WorkflowType);
                }}
              >
                <SelectTrigger
                  aria-label="Installation workflow"
                  className="min-h-[44px] gap-2 rounded-lg bg-card text-sm font-medium [&>svg]:shrink-0"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent className="sm:hidden">
                  {trackTabItems.map(({ type, label }) => (
                    <SelectItem
                      key={type}
                      value={type}
                      className="min-h-[44px] text-sm font-medium"
                    >
                      {label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}
          {indexedStages.length > 0 ? (
            <div className="rounded-xl border border-border/60">
              <div
                aria-hidden="true"
                className={cn(
                  mobileStageColumns,
                  "border-b border-border/60 px-3 py-2 text-xs font-medium text-muted-foreground",
                )}
              >
                <span className="col-span-2">Stage</span>
                <span className="justify-self-end">Leads</span>
              </div>
              <ol role="list" aria-label="Workflow stages" className="py-1">
                {indexedStages.map(({ stage, step }) => {
                  const hasLeads = stage.count > 0;
                  const content = (
                    <>
                      <span className="relative grid size-6 place-content-center rounded-full bg-muted text-[11px] font-medium text-muted-foreground tabular-nums">
                        <span className="sr-only">Step </span>
                        {step}
                      </span>
                      <span className="min-w-0 text-sm font-medium leading-snug [overflow-wrap:anywhere]">
                        {stage.name}
                      </span>
                      <span
                        className={cn(
                          "justify-self-end text-xs tabular-nums",
                          hasLeads ? "font-semibold text-primary" : "text-muted-foreground",
                        )}
                      >
                        {stage.count}
                        <span className="sr-only"> {countLabel(stage.count, "lead")}</span>
                      </span>
                      {hasLeads && (
                        <ChevronRight
                          className="size-3.5 text-muted-foreground"
                          aria-hidden="true"
                        />
                      )}
                    </>
                  );
                  const rowClass = cn(mobileStageColumns, "min-h-[46px] px-3 py-2");
                  return (
                    <li
                      key={stage.id}
                      className="relative before:pointer-events-none before:absolute before:inset-y-0 before:left-6 before:w-px before:bg-border/70 first:before:top-1/2 last:before:bottom-1/2"
                    >
                      {hasLeads ? (
                        <Link
                          to="/leads"
                          search={{ installationStage: stage.id }}
                          className={cn(
                            rowClass,
                            "rounded-md hover:bg-muted/40 active:bg-muted focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring",
                          )}
                        >
                          {content}
                        </Link>
                      ) : (
                        <div className={rowClass}>{content}</div>
                      )}
                    </li>
                  );
                })}
              </ol>
            </div>
          ) : (
            <p className="rounded-lg border bg-muted/20 px-3 py-3 text-sm text-muted-foreground">
              No workflow stages are configured yet.
            </p>
          )}
          <div className="flex items-center justify-between gap-2 px-1">
            <p className="text-xs text-muted-foreground" aria-live="polite">
              {totalInWorkflow} {countLabel(totalInWorkflow, "lead")} in workflow
            </p>
            <Button asChild variant="ghost" size="sm" className="min-h-11 shrink-0 px-2 text-xs">
              <Link to="/leads">
                All leads
                <ArrowUpRight className="size-3.5" aria-hidden="true" />
              </Link>
            </Button>
          </div>
        </div>
        <div className="hidden grid-cols-2 gap-2.5 sm:grid sm:grid-cols-4 lg:grid-cols-8">
          {activeStages.map((stage, idx) => {
            const hasLeads = stage.count > 0;
            const isCompleted = stage.isTerminal;
            const cardBody = (
              <>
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
                  {hasLeads && <ChevronRight className="h-3 w-3 opacity-60" />}
                </div>
              </>
            );
            if (!hasLeads) {
              return (
                <div
                  key={stage.id}
                  className="relative flex flex-col justify-between rounded-xl border border-border/60 bg-muted/20 p-3 opacity-70"
                >
                  {cardBody}
                </div>
              );
            }
            return (
              <Link
                key={stage.id}
                to="/leads"
                search={{ installationStage: stage.id }}
                className={`relative flex flex-col justify-between rounded-xl border p-3 transition-all hover:shadow-xs ${
                  isCompleted
                    ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-950 dark:text-emerald-100"
                    : "border-primary/40 bg-brand-soft/80 hover:border-primary shadow-xs"
                }`}
              >
                {cardBody}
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
  mobileSchedule = false,
}: {
  icon: LucideIcon;
  title: string;
  description: string;
  accentClass?: string;
  mobileSchedule?: boolean;
}) {
  return (
    <div
      className={cn(
        "flex flex-col items-center justify-center p-12 text-center",
        mobileSchedule && "max-sm:px-5 max-sm:py-8",
      )}
    >
      <span className={`grid h-10 w-10 place-items-center rounded-full bg-muted/60 ${accentClass}`}>
        <Icon className="h-5 w-5" />
      </span>
      <p className="mt-2.5 text-sm font-bold text-foreground">{title}</p>
      <p className="mt-1 max-w-sm text-xs text-muted-foreground">{description}</p>
    </div>
  );
}

function MyTasksCard({
  orgId,
  today,
  scheduledItems,
  taskCoverageNotice,
  deadlineRules,
}: {
  orgId: string;
  today: string;
  scheduledItems: DashboardActionItem[];
  taskCoverageNotice: ReactNode;
  deadlineRules?: DeadlineRulesConfig | undefined;
}) {
  const { session } = useWorkspace();
  const fetchTasks = useServerFn(listMyTasks);
  const { data, isPending, isError, isFetching, refetch } = useQuery({
    queryKey: ["tasks", orgId, "mine", today, session.userId],
    queryFn: ({ signal }) =>
      readWithDeadline(
        (requestSignal) =>
          fetchTasks({ data: { orgId, scope: "mine", today }, signal: requestSignal }),
        signal,
      ),
    retry: false,
    networkMode: "always",
  });
  const overdue = data?.overdue ?? [];
  const todayTasks = data?.today ?? [];
  const assignedIds = new Set([...overdue, ...todayTasks].map((task) => `task-${task.id}`));
  const additional = scheduledItems.filter(
    (item) => item.type !== "task" || !assignedIds.has(item.id),
  );
  const todayCount = todayTasks.length + additional.length;
  const hasWork = overdue.length > 0 || todayCount > 0;
  return (
    <Card className="dashboard-panel overflow-hidden">
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 space-y-0 border-b p-3 sm:p-4 max-sm:grid max-sm:grid-cols-[minmax(0,1fr)_auto] max-sm:gap-y-2 max-sm:px-4 max-sm:py-3.5">
        <div>
          <h2 className="flex items-center gap-2 text-base leading-none font-semibold tracking-tight">
            <ListChecks className="h-4 w-4 text-primary" aria-hidden="true" />
            <span className="hidden max-sm:inline">Today’s work</span>
            <span className="max-sm:hidden">My assigned tasks</span>
          </h2>
          <p className="mt-1.5 hidden text-xs text-muted-foreground sm:block">
            Your tasks and today’s scheduled work, in one place.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 max-sm:contents">
          <div className="contents max-sm:col-span-2 max-sm:row-start-2 max-sm:flex max-sm:flex-wrap max-sm:gap-1.5 max-sm:empty:hidden">
            {overdue.length > 0 && (
              <span className="rounded-full bg-destructive/10 px-2.5 py-1 text-xs font-semibold text-destructive">
                {overdue.length} overdue
              </span>
            )}
            {todayCount > 0 && (
              <span className="rounded-full bg-brand-soft px-2.5 py-1 text-xs font-semibold">
                {todayCount} due today
              </span>
            )}
          </div>
          <Button
            asChild
            variant="ghost"
            size="sm"
            className="max-sm:col-start-2 max-sm:row-start-1 max-sm:-mr-2 max-sm:whitespace-nowrap"
          >
            <Link to="/tasks" aria-label="View all tasks">
              All tasks <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
            </Link>
          </Button>
        </div>
      </CardHeader>
      {taskCoverageNotice}
      <CardContent className="max-h-[36rem] overflow-y-auto p-0 max-sm:max-h-none max-sm:overflow-visible">
        {isError ? (
          <div className="flex flex-wrap items-center justify-between gap-2 p-4">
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
          <ListSkeleton rows={3} layout="tasks" message="Loading assigned tasks…" className="p-3" />
        ) : data?.unavailable ? (
          <p className="p-4 text-sm text-muted-foreground">
            Assigned tasks are unavailable in this workspace.
          </p>
        ) : null}
        {hasWork && (
          <ul
            className="divide-y divide-border max-sm:[&_.task-row]:gap-x-2 max-sm:[&_.task-row]:px-3 max-sm:[&_.task-row]:py-1.5 max-sm:[&_.task-row]:items-start max-sm:[&_.task-row]:bg-card max-sm:[&_.task-row]:[overflow-wrap:anywhere] max-sm:[&_.task-row>div.contents>span]:col-end-4"
            aria-label="Assigned tasks and scheduled work"
          >
            {overdue.length > 0 && (
              <>
                <MobileScheduleSection overdue>Overdue tasks</MobileScheduleSection>
                <TaskRows
                  tasks={overdue}
                  orgId={orgId}
                  isOverdue={(task) => Boolean(task.due_date && task.due_date < today)}
                  showDueStatus
                  dashboardSchedule
                  deadlineRules={deadlineRules}
                />
              </>
            )}
            {todayTasks.length > 0 && (
              <>
                <MobileScheduleSection>Due today</MobileScheduleSection>
                <TaskRows
                  tasks={todayTasks}
                  orgId={orgId}
                  isOverdue={(task) => Boolean(task.due_date && task.due_date < today)}
                  showDueStatus
                  dashboardSchedule
                  deadlineRules={deadlineRules}
                />
              </>
            )}
            {additional.length > 0 && <MobileScheduleSection>Scheduled work</MobileScheduleSection>}
            {additional.map((item) => (
              <ActionItemRow
                key={item.id}
                item={item}
                uniform
                mobileSchedule
                deadlineRules={deadlineRules}
              />
            ))}
          </ul>
        )}
        {!hasWork && !isPending && !isError && !data?.unavailable && !taskCoverageNotice && (
          <>
            <p className="hidden p-4 text-sm text-muted-foreground sm:block">
              No overdue tasks or work due today.
            </p>
            <div className="flex items-start gap-3 px-4 py-5 sm:hidden">
              <span className="grid size-9 shrink-0 place-items-center rounded-full bg-brand-soft">
                <CheckCircle2 className="size-4 text-primary" aria-hidden="true" />
              </span>
              <div className="min-w-0">
                <p className="text-sm font-semibold">You’re all caught up</p>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  No overdue tasks or work due today.
                </p>
              </div>
            </div>
          </>
        )}
      </CardContent>
    </Card>
  );
}
