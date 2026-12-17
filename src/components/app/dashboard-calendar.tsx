import { readWithDeadline } from "@/lib/read-deadline";
import { InlineLoading } from "@/components/ui/loading-spinner";
import {
  createContext,
  useContext,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ComponentProps,
  type ReactNode,
} from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { format } from "date-fns";
import {
  ArrowRight,
  CalendarDays,
  Check,
  LayoutGrid,
  ListChecks,
  Users,
  Wrench,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { Calendar, CalendarDayButton } from "@/components/ui/calendar";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Popover, PopoverAnchor, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { countLabel } from "@/lib/count-label";
import { AssigneeAvatars } from "@/components/app/assignee-avatars";
import { getDashboardCalendar, type CalendarWorkItem } from "@/lib/dashboard-calendar.functions";
import { cn } from "@/lib/utils";
import { useIsMobile } from "@/hooks/use-mobile";
import { pickerDay } from "@/lib/crm-time";
import { useWorkspace } from "./workspace";

const CalendarDaysContext = createContext<{
  items: ReadonlyMap<string, CalendarWorkItem[]>;
  openDate: string | null;
  agendaId: string;
}>({ items: new Map(), openDate: null, agendaId: "" });
const workTone = {
  task: "bg-sky-500/10 text-sky-800 dark:text-sky-200",
  workflow: "bg-violet-500/10 text-violet-800 dark:text-violet-200",
};

function WorkDayButton(props: ComponentProps<typeof CalendarDayButton>) {
  const { items: byDate, openDate, agendaId } = useContext(CalendarDaysContext);
  const date = pickerDay(props.day.date);
  const items = byDate.get(date) ?? [];
  const count = items.length;
  const isOutside = Boolean(props.modifiers["outside"]);
  const isToday = Boolean(props.modifiers["today"]);
  const isSelected = Boolean(props.modifiers["selected"]);
  const hasTask = items.some((item) => item.kind === "task");
  const hasWorkflow = items.some((item) => item.kind === "workflow");

  const dayTone = isOutside
    ? "bg-transparent text-muted-foreground/40 hover:bg-muted/30 hover:text-muted-foreground/70"
    : hasTask && hasWorkflow
      ? "bg-gradient-to-br from-sky-500/20 to-violet-500/20 text-foreground font-semibold hover:from-sky-500/30 hover:to-violet-500/30 dark:from-sky-400/25 dark:to-violet-400/25"
      : hasWorkflow
        ? "bg-violet-500/15 text-violet-900 font-semibold hover:bg-violet-500/25 dark:bg-violet-400/20 dark:text-violet-100 dark:hover:bg-violet-400/30"
        : hasTask
          ? "bg-sky-500/15 text-sky-900 font-semibold hover:bg-sky-500/25 dark:bg-sky-400/20 dark:text-sky-100 dark:hover:bg-sky-400/30"
          : isToday
            ? "bg-card text-foreground/90 hover:bg-muted/40"
            : "bg-muted/55 text-foreground/85 hover:bg-muted";

  return (
    <CalendarDayButton
      {...props}
      id={`${agendaId}-month-${date}`}
      aria-haspopup="dialog"
      aria-expanded={openDate === date}
      aria-controls={openDate === date ? agendaId : undefined}
      aria-label={count ? `${props["aria-label"]}, ${count} due` : props["aria-label"]}
      className={cn(
        "relative mx-auto flex size-9 items-center justify-center rounded-xl p-0 text-sm font-medium transition-colors duration-150 sm:size-11 md:mx-0 md:aspect-auto md:h-[clamp(5.5rem,12dvh,7.5rem)] md:w-full md:flex-col md:items-start md:justify-start md:gap-0.5 md:rounded-md md:border md:bg-card md:bg-none md:p-1.5 motion-reduce:transition-none",
        dayTone,
        count
          ? "md:border-sky-500/65 md:bg-card md:bg-none md:text-foreground dark:md:border-sky-400/65"
          : "md:border-border md:bg-card md:text-foreground",
        !count && "md:data-[selected-single=true]:border-primary/55",
        isToday &&
          !isSelected &&
          "ring-1.5 ring-inset ring-primary/70 font-semibold md:ring-1 md:ring-primary/50",
        "data-[selected-single=true]:bg-brand-soft data-[selected-single=true]:bg-none data-[selected-single=true]:text-foreground data-[selected-single=true]:ring-1 data-[selected-single=true]:ring-inset data-[selected-single=true]:ring-primary/35 data-[selected-single=true]:font-semibold data-[selected-single=true]:shadow-xs data-[selected-single=true]:hover:bg-brand-soft md:data-[selected-single=true]:ring-0",
      )}
    >
      <span className="leading-none [&]:text-sm [&]:opacity-100">{props.children}</span>
      <span
        aria-hidden="true"
        className="hidden w-full min-w-0 space-y-0.5 text-left md:block [&]:opacity-100"
      >
        {items.slice(0, 2).map((item) => (
          <span
            key={item.id}
            className={cn(
              "block truncate rounded px-1 py-0.5 text-[10px] leading-tight",
              workTone[item.kind],
            )}
          >
            {item.title}
          </span>
        ))}
        {count > 2 && (
          <span className="block px-1 text-[10px] leading-tight">+{count - 2} more</span>
        )}
      </span>
    </CalendarDayButton>
  );
}

export type DashboardScheduleSearch = {
  calendarDay?: string | undefined;
  calendarView?: "month" | undefined;
  calendarMember?: string | undefined;
  calendarWork?: CalendarWorkItem["kind"] | undefined;
};

export function DashboardCalendar({
  attention,
  today,
  selection,
  onSelectionChange,
  onSettled,
}: {
  attention: ReactNode;
  today: string;
  selection: DashboardScheduleSearch;
  onSelectionChange: (change: DashboardScheduleSearch) => void;
  onSettled?: () => void;
}) {
  const { activeOrg, session } = useWorkspace();
  const isMobile = useIsMobile();
  const filterId = useId();
  const [memberFilterOpen, setMemberFilterOpen] = useState(false);
  const [memberSearch, setMemberSearch] = useState("");
  const selected = selection.calendarDay ?? today;
  const setSelected = (day: string | undefined) =>
    onSelectionChange({ calendarDay: day === today ? undefined : day });
  const [agendaOpen, setAgendaOpen] = useState(false);
  const [agendaDay, setAgendaDay] = useState<string | null>(null);
  const dateTriggerId = useRef("");
  const restoreFocus = useRef(true);
  const agendaId = `${filterId}-agenda`;
  // DayPicker can replace a date button when the selection changes.
  const dateAnchor = useMemo(
    () => ({
      get current() {
        return document.getElementById(dateTriggerId.current);
      },
    }),
    [],
  );
  const kind = selection.calendarWork ?? "all";
  const fetchCalendar = useServerFn(getDashboardCalendar);
  const month = selected.slice(0, 7);
  const selectedDate = new Date(`${selected}T00:00:00`);
  const calendar = useQuery({
    queryKey: [
      "dashboard",
      activeOrg.org_id,
      "calendar",
      session.userId,
      activeOrg.custom_role,
      activeOrg.role,
      [...(activeOrg.permissions ?? [])].sort().join(","),
      month,
    ],
    queryFn: ({ signal }) =>
      readWithDeadline(
        (requestSignal) =>
          fetchCalendar({ data: { orgId: activeOrg.org_id, month }, signal: requestSignal }),
        signal,
      ),
    staleTime: 30_000,
    retry: false,
    networkMode: "always",
  });
  const data = calendar.data;
  const calendarLoading = calendar.isPending;
  useEffect(() => {
    if (!calendarLoading) {
      onSettled?.();
    }
  }, [calendarLoading, onSettled]);
  const calendarFailed = calendar.isError;
  const calendarRetrying = calendar.isFetching;
  const calendarTasksUnavailable = data?.tasksUnavailable;
  const canViewTeam = data?.canViewTeam ?? false;
  const selectedMember = canViewTeam ? (selection.calendarMember ?? "all") : "all";
  const byDate = new Map<string, CalendarWorkItem[]>();
  const identities = new Map((data?.people ?? []).map((person) => [person.id, person]));
  const people = [...identities.values()].sort((a, b) => a.name.localeCompare(b.name));
  for (const item of data?.items ?? []) {
    if (kind !== "all" && item.kind !== kind) continue;
    if (selectedMember !== "all" && !item.assigneeIds.includes(selectedMember)) continue;
    const day = byDate.get(item.date) ?? [];
    day.push(item);
    byDate.set(item.date, day);
  }
  const openItems = [...(byDate.get(agendaDay ?? selected) ?? [])].sort(
    (a, b) => a.kind.localeCompare(b.kind) || a.title.localeCompare(b.title),
  );
  const label = new Date(`${agendaDay ?? selected}T00:00:00`).toLocaleDateString(undefined, {
    weekday: "long",
    month: "short",
    day: "numeric",
  });
  const memberLabel = identities.get(selectedMember)?.name ?? "Selected team member";

  function openAgenda(triggerId: string) {
    dateTriggerId.current = triggerId;
    setAgendaDay(triggerId.slice(-10));
    restoreFocus.current = true;
    setAgendaOpen(true);
  }

  function focusDate(event: Event) {
    event.preventDefault();
    const trigger = dateAnchor.current;
    if (restoreFocus.current && trigger?.getClientRects().length) {
      trigger.focus({ preventScroll: true });
    }
  }

  function retryCalendar() {
    if (calendar.isError) void calendar.refetch();
  }

  const agendaSummary = data
    ? `${openItems.length} ${data.tasksUnavailable ? "known " : ""}${countLabel(openItems.length, "item")} due`
    : "Tasks and workflow deadlines";
  const agendaBody = (
    <div
      key={agendaDay ?? selected}
      role="region"
      aria-label="Day schedule"
      tabIndex={openItems.length ? 0 : undefined}
      className="min-h-0 overflow-y-auto overscroll-contain border-t focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
    >
      {calendar.isPending ? (
        <InlineLoading message="Loading schedule…" className="p-3" />
      ) : calendar.isError ? (
        <div className="p-3 text-sm" role="alert">
          <p>Could not load the schedule.</p>
          <Button variant="outline" size="sm" onClick={() => void calendar.refetch()}>
            Try again
          </Button>
        </div>
      ) : (
        <>
          {data?.tasksUnavailable && (
            <p className="px-3 pt-3 text-xs text-muted-foreground">Task data is unavailable.</p>
          )}
          {openItems.length ? (
            <ul aria-label="Scheduled items" className="divide-y">
              {openItems.map((item) => {
                const rowContent = (
                  <>
                    <div className="flex min-w-0 items-start gap-2">
                      <span
                        className={cn(
                          "mt-0.5 grid size-6 shrink-0 place-items-center",
                          item.kind === "task"
                            ? "text-sky-800 dark:text-sky-200"
                            : "text-violet-800 dark:text-violet-200",
                        )}
                      >
                        {item.kind === "task" ? (
                          <ListChecks className="size-4" aria-hidden="true" />
                        ) : (
                          <Wrench className="size-4" aria-hidden="true" />
                        )}
                      </span>
                      <div className="min-w-0 break-words">
                        <p className="text-sm font-semibold">{item.title}</p>
                        <div className="flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
                          <span className={item.leadName || canViewTeam ? "sr-only" : undefined}>
                            {item.kind === "task" ? "Task" : "Workflow deadline"}
                            {(item.leadName || canViewTeam) && ". "}
                          </span>
                          {item.leadName && <span>{item.leadName}</span>}
                          {canViewTeam &&
                            (item.assigneeIds.length ? (
                              <AssigneeAvatars
                                people={item.assigneeIds.map(
                                  (id) => identities.get(id) ?? { id, name: "Team member" },
                                )}
                              />
                            ) : (
                              <span>Unassigned</span>
                            ))}
                        </div>
                      </div>
                    </div>
                    <span
                      className="grid size-8 shrink-0 place-items-center text-muted-foreground transition-colors group-hover:text-foreground"
                      aria-hidden="true"
                    >
                      <ArrowRight className="size-4" />
                    </span>
                  </>
                );
                const rowClassName =
                  "group grid min-h-12 grid-cols-[minmax(0,1fr)_auto] items-center gap-2 px-3 py-2 transition-colors hover:bg-muted/40 active:bg-muted/60 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring";

                return (
                  <li key={item.id}>
                    {item.leadId ? (
                      <Link
                        to="/leads/$leadId"
                        params={{ leadId: item.leadId }}
                        {...(item.kind === "task" && { hash: item.id })}
                        aria-label={`Open ${item.kind === "task" ? "task" : "lead"} for ${item.title}`}
                        title={item.kind === "task" ? "Open task" : "Open lead"}
                        className={rowClassName}
                      >
                        {rowContent}
                      </Link>
                    ) : (
                      <Link
                        to="/tasks"
                        hash={item.id}
                        aria-label={`Open task ${item.title}`}
                        title="Open task"
                        className={rowClassName}
                      >
                        {rowContent}
                      </Link>
                    )}
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="px-3 py-3 text-sm text-muted-foreground">
              {data?.tasksUnavailable
                ? "No available items for this date."
                : "Nothing due on this date."}
            </p>
          )}
        </>
      )}
    </div>
  );
  const filters = (
    <TooltipProvider delayDuration={150}>
      <div
        className="flex shrink-0 items-center gap-1.5"
        role="group"
        aria-label="Calendar filters"
      >
        <div
          className="flex items-center rounded-[12px] border border-border bg-card p-0.5 sm:rounded-lg sm:bg-muted/40"
          role="group"
          aria-label="Work type"
        >
          {(
            [
              { value: "all", label: "All work", Icon: LayoutGrid },
              { value: "task", label: "Tasks", Icon: ListChecks },
              { value: "workflow", label: "Workflow deadlines", Icon: Wrench },
            ] as const
          ).map(({ value, label, Icon }) => (
            <Tooltip key={value}>
              <TooltipTrigger asChild>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className={cn(
                    "size-9 rounded-[9px] sm:size-10 sm:rounded-md",
                    kind === value
                      ? "bg-brand-soft text-foreground shadow-xs hover:bg-brand-soft sm:bg-card sm:ring-1 sm:ring-border sm:hover:bg-card"
                      : "text-muted-foreground hover:bg-muted/60 hover:text-foreground sm:hover:bg-accent",
                  )}
                  aria-label={label}
                  aria-pressed={kind === value}
                  onClick={() =>
                    onSelectionChange({ calendarWork: value === "all" ? undefined : value })
                  }
                >
                  <Icon aria-hidden="true" />
                </Button>
              </TooltipTrigger>
              <TooltipContent>{label}</TooltipContent>
            </Tooltip>
          ))}
        </div>
        {canViewTeam && (
          <Popover
            open={memberFilterOpen}
            onOpenChange={(open) => {
              setMemberFilterOpen(open);
              if (!open) setMemberSearch("");
            }}
          >
            <Tooltip>
              <TooltipTrigger asChild>
                <PopoverTrigger asChild>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className={cn(
                      "relative rounded-lg border size-11 md:size-10",
                      selectedMember !== "all" && "border-primary/40 bg-brand-soft text-primary",
                    )}
                    aria-label={`Filter by team member: ${selectedMember === "all" ? "All team members" : memberLabel}`}
                  >
                    <Users aria-hidden="true" />
                    {selectedMember !== "all" && (
                      <span className="absolute right-1 top-1 size-1.5 rounded-full bg-primary" />
                    )}
                  </Button>
                </PopoverTrigger>
              </TooltipTrigger>
              <TooltipContent>
                {selectedMember === "all" ? "Filter by team member" : memberLabel}
              </TooltipContent>
            </Tooltip>
            <PopoverContent
              align="end"
              className="w-64 max-w-[calc(100vw-1.5rem)] p-2"
              aria-label="Filter by team member"
            >
              <p className="px-2 py-1.5 text-xs font-semibold text-muted-foreground">Team member</p>
              <Input
                type="search"
                aria-label="Find a team member"
                placeholder="Find a team member…"
                className="mb-1.5 h-9"
                value={memberSearch}
                onChange={(event) => setMemberSearch(event.target.value)}
              />
              <div className="max-h-56 overflow-y-auto" role="group" aria-label="Team members">
                {[
                  { id: "all", name: "All team members" },
                  ...(selectedMember !== "all" && !identities.has(selectedMember)
                    ? [{ id: selectedMember, name: "Selected team member" }]
                    : []),
                  ...people,
                ]
                  .filter(
                    ({ id, name }) =>
                      id === "all" ||
                      name.toLowerCase().includes(memberSearch.trim().toLowerCase()),
                  )
                  .map(({ id, name }) => (
                    <Button
                      key={id}
                      type="button"
                      variant="ghost"
                      className={cn(
                        "min-h-10 h-auto w-full justify-between gap-2 px-2 py-2 text-left text-xs",
                        selectedMember === id && "bg-muted/60 font-medium",
                      )}
                      aria-pressed={selectedMember === id}
                      onClick={() => {
                        onSelectionChange({
                          calendarMember: id === "all" || id === selectedMember ? undefined : id,
                        });
                        setMemberFilterOpen(false);
                        setMemberSearch("");
                      }}
                    >
                      <span className="min-w-0 break-words">{name}</span>
                      {selectedMember === id && (
                        <Check className="size-3.5 shrink-0" aria-hidden="true" />
                      )}
                    </Button>
                  ))}
                {memberSearch.trim() &&
                  !people.some(({ name }) =>
                    name.toLowerCase().includes(memberSearch.trim().toLowerCase()),
                  ) && (
                    <p className="px-2 py-2 text-xs text-muted-foreground">
                      No team members match.
                    </p>
                  )}
              </div>
            </PopoverContent>
          </Popover>
        )}
      </div>
    </TooltipProvider>
  );

  return (
    <div className="@container">
      <div className="grid items-start gap-3 sm:gap-4 @min-[54rem]:grid-cols-[minmax(0,1fr)_minmax(19rem,25rem)]">
        <Card
          className="dashboard-panel @container min-w-0 overflow-hidden @min-[54rem]:col-start-1 @min-[54rem]:row-start-1"
          aria-labelledby="dashboard-calendar-title"
        >
          <CardHeader className="flex-row items-center justify-between gap-2 space-y-0 border-b px-3 py-2 sm:px-4">
            <div className="flex min-w-0 items-center gap-2">
              <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-brand-soft text-primary">
                <CalendarDays className="size-4" aria-hidden="true" />
              </span>
              <div className="min-w-0">
                <h2
                  id="dashboard-calendar-title"
                  tabIndex={-1}
                  className="scroll-mt-4 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring"
                >
                  Calendar
                </h2>
                <p className="truncate text-[11px] text-muted-foreground">
                  {canViewTeam ? "Team schedule" : "My schedule"}
                </p>
              </div>
            </div>
            {filters}
          </CardHeader>
          {calendarFailed ? (
            <div className="flex flex-wrap items-center justify-between gap-2 border-b bg-destructive/10 px-3 py-2 sm:px-4">
              <p role="alert" className="text-sm text-destructive">
                Could not load the calendar.
                {data && " Showing available dates."}
              </p>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="min-h-11"
                disabled={calendarRetrying}
                onClick={retryCalendar}
              >
                {calendarRetrying ? "Retrying…" : "Try again"}
              </Button>
            </div>
          ) : calendarLoading ? (
            <InlineLoading message="Loading calendar…" className="border-b px-3 py-2 sm:px-4" />
          ) : null}
          {calendarTasksUnavailable && (
            <p role="status" className="border-b px-3 py-2 text-sm text-destructive sm:px-4">
              Some calendar tasks are unavailable. Counts may be incomplete.
            </p>
          )}
          <CardContent className="p-2 sm:p-4">
            <div className="min-w-0 rounded-lg border bg-card p-1.5 md:p-2">
              <CalendarDaysContext.Provider
                value={{ items: byDate, openDate: agendaOpen ? agendaDay : null, agendaId }}
              >
                <Calendar
                  aria-label="Work calendar"
                  mode="single"
                  required
                  month={new Date(`${month}-01T00:00:00`)}
                  today={new Date(`${today}T00:00:00`)}
                  selected={selectedDate}
                  onSelect={(date) => setSelected(pickerDay(date))}
                  onDayClick={(_date, _modifiers, event) => openAgenda(event.currentTarget.id)}
                  onMonthChange={(date) => {
                    const next = pickerDay(date).slice(0, 7);
                    setSelected(next === today.slice(0, 7) ? undefined : `${next}-01`);
                  }}
                  showOutsideDays={isMobile}
                  formatters={{
                    formatWeekdayName: (date) =>
                      isMobile ? format(date, "EEEEEE") : format(date, "EEE"),
                  }}
                  className="w-full bg-transparent p-0 [--cell-size:2rem] sm:[--cell-size:2.25rem] md:px-0 md:py-0.5"
                  classNames={{
                    root: "w-full",
                    month: "flex w-full flex-col gap-2 sm:gap-3 md:gap-4",
                    month_grid: "w-full border-collapse md:table-fixed",
                    weekdays: "grid grid-cols-7 pb-0.5 sm:pb-1 md:mt-1 md:border-b md:pb-1",
                    weekday:
                      "text-center text-[11px] sm:text-xs md:text-[0.8rem] font-medium md:font-normal text-muted-foreground select-none py-0.5 sm:py-1 md:py-0",
                    week: "mt-1 sm:mt-1.5 grid grid-cols-7 items-center md:mt-0.5 md:items-stretch md:gap-1",
                    day: "group/day flex w-full min-w-0 items-center justify-center p-0.5 text-center md:block md:p-0",
                    today: "bg-transparent text-foreground",
                    caption_label: "text-sm font-semibold",
                  }}
                  components={{ DayButton: WorkDayButton }}
                />
              </CalendarDaysContext.Provider>
              <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t pt-2 md:mt-1 md:pt-1.5 md:pl-1.5">
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground md:hidden">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="size-3 rounded-sm border border-sky-500/30 bg-sky-500/20 dark:border-sky-400/30 dark:bg-sky-400/25" />
                    Task
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="size-3 rounded-sm border border-violet-500/30 bg-violet-500/20 dark:border-violet-400/30 dark:bg-violet-400/25" />
                    Workflow deadline
                  </span>
                </div>
                <div className="hidden flex-wrap gap-x-3 gap-y-1 text-[11px] md:flex">
                  <span className={cn("rounded px-1.5 py-0.5", workTone.task)}>Task</span>
                  <span className={cn("rounded px-1.5 py-0.5", workTone.workflow)}>
                    Workflow deadline
                  </span>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="ml-auto min-h-9"
                  onClick={() => setSelected(undefined)}
                >
                  Today
                </Button>
              </div>
            </div>
          </CardContent>
        </Card>
        <div className="relative min-w-0 @min-[54rem]:col-start-2 @min-[54rem]:row-start-1 @min-[54rem]:self-stretch">
          <Card className="dashboard-panel flex flex-col overflow-hidden @min-[54rem]:absolute @min-[54rem]:inset-0">
            {attention}
          </Card>
        </div>
      </div>
      {isMobile ? (
        <Sheet open={agendaOpen} onOpenChange={setAgendaOpen}>
          <SheetContent
            id={agendaId}
            side="bottom"
            className="calendar-agenda-sheet flex max-h-[75dvh] flex-col gap-0 overflow-hidden rounded-t-2xl p-0 pb-[env(safe-area-inset-bottom)]"
            onCloseAutoFocus={focusDate}
          >
            <div
              className="mx-auto mt-2.5 h-1 w-10 shrink-0 rounded-full bg-border"
              aria-hidden="true"
            />
            <div className="shrink-0 space-y-1 px-4 pt-3 pr-14 pb-3">
              <SheetTitle>Agenda for {label}</SheetTitle>
              <SheetDescription>{agendaSummary}</SheetDescription>
            </div>
            {agendaBody}
          </SheetContent>
        </Sheet>
      ) : (
        <Popover open={agendaOpen} onOpenChange={setAgendaOpen}>
          <PopoverAnchor virtualRef={dateAnchor} />
          <PopoverContent
            id={agendaId}
            aria-labelledby={agendaId + "-title"}
            side="right"
            align="start"
            sideOffset={8}
            collisionPadding={12}
            onInteractOutside={() => {
              restoreFocus.current = false;
            }}
            onCloseAutoFocus={focusDate}
            className="calendar-agenda-popover flex w-80 max-h-[min(26rem,var(--radix-popover-content-available-height))] flex-col overflow-hidden p-0"
          >
            <div className="flex shrink-0 items-center justify-between gap-2 py-2 pr-1 pl-3">
              <div>
                <h3 id={agendaId + "-title"} className="text-sm font-semibold">
                  Agenda for {label}
                </h3>
                <p className="text-xs text-muted-foreground">{agendaSummary}</p>
              </div>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label="Close agenda"
                onClick={() => setAgendaOpen(false)}
              >
                <X aria-hidden="true" />
              </Button>
            </div>
            {agendaBody}
          </PopoverContent>
        </Popover>
      )}
    </div>
  );
}
