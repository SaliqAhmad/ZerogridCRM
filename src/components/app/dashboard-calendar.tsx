import {
  createContext,
  useContext,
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
import { addDays, endOfWeek, format, startOfWeek } from "date-fns";
import {
  ArrowRight,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  ListChecks,
  SlidersHorizontal,
  Wrench,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Calendar, CalendarDayButton } from "@/components/ui/calendar";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Popover, PopoverAnchor, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { countLabel } from "@/lib/count-label";
import { AssigneeAvatars } from "@/components/app/assignee-avatars";
import { getDashboardCalendar, type CalendarWorkItem } from "@/lib/dashboard-calendar.functions";
import { cn } from "@/lib/utils";
import { useIsMobile } from "@/hooks/use-mobile";
import { todayLocal } from "./tasks-ui";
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
  const date = todayLocal(props.day.date);
  const items = byDate.get(date) ?? [];
  const count = items.length;
  return (
    <CalendarDayButton
      {...props}
      id={`${agendaId}-month-${date}`}
      aria-haspopup="dialog"
      aria-expanded={openDate === date}
      aria-controls={openDate === date ? agendaId : undefined}
      aria-label={count ? `${props["aria-label"]}, ${count} due` : props["aria-label"]}
      className={cn(
        "aspect-auto h-12 min-w-0 gap-0.5 rounded-md border text-sm font-medium md:h-[clamp(4.75rem,10dvh,6rem)] md:w-full md:items-start md:justify-start md:bg-card md:p-1.5",
        count ? "border-sky-500/65 dark:border-sky-400/65" : "border-transparent md:border-border",
        !count && "data-[selected-single=true]:border-primary/55",
        "data-[selected-single=true]:bg-brand-soft data-[selected-single=true]:text-foreground data-[selected-single=true]:hover:bg-brand-soft",
        props.modifiers["today"] && "ring-1 ring-inset ring-primary/50",
      )}
    >
      <span className="[&]:text-sm [&]:opacity-100">{props.children}</span>
      <span
        aria-hidden="true"
        className={cn(
          "min-w-4 rounded-full bg-sky-500/10 px-1 py-0.5 font-semibold text-sky-800 tabular-nums md:hidden dark:text-sky-200 [&]:text-[10px] [&]:opacity-100",
          count === 0 && "invisible",
        )}
      >
        {count}
      </span>
      <span
        aria-hidden="true"
        className="hidden w-full min-w-0 space-y-0.5 text-left [&]:opacity-100 md:block"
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
}: {
  attention: ReactNode;
  today: string;
  selection: DashboardScheduleSearch;
  onSelectionChange: (change: DashboardScheduleSearch) => void;
}) {
  const { activeOrg, session } = useWorkspace();
  const isMobile = useIsMobile();
  const filterId = useId();
  const selected = selection.calendarDay ?? today;
  const setSelected = (day: string | undefined) =>
    onSelectionChange({ calendarDay: day === today ? undefined : day });
  const [agendaOpen, setAgendaOpen] = useState(false);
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
  const mobileView = selection.calendarView ?? "week";
  const kind = selection.calendarWork ?? "all";
  const fetchCalendar = useServerFn(getDashboardCalendar);
  const month = selected.slice(0, 7);
  const selectedDate = new Date(`${selected}T00:00:00`);
  const weekStart = startOfWeek(selectedDate);
  const weekEnd = endOfWeek(selectedDate);
  const startMonth = todayLocal(weekStart).slice(0, 7);
  const endMonth = todayLocal(weekEnd).slice(0, 7);
  const adjacentMonth = startMonth === month ? endMonth : startMonth;
  const getMonthOptions = (requestedMonth: string) => ({
    queryKey: [
      "dashboard",
      activeOrg.org_id,
      "calendar",
      session.userId,
      activeOrg.custom_role,
      requestedMonth,
    ],
    queryFn: () => fetchCalendar({ data: { orgId: activeOrg.org_id, month: requestedMonth } }),
    staleTime: 30_000,
  });
  const calendar = useQuery(getMonthOptions(month));
  const adjacentEnabled = isMobile && mobileView === "week" && adjacentMonth !== month;
  const adjacent = useQuery({ ...getMonthOptions(adjacentMonth), enabled: adjacentEnabled });
  const adjacentData = adjacentEnabled ? adjacent.data : undefined;
  const data = calendar.data;
  const calendarIncomplete = adjacentEnabled && adjacent.isError;
  const calendarLoading = calendar.isPending || (adjacentEnabled && adjacent.isPending);
  const calendarFailed = calendar.isError || calendarIncomplete;
  const calendarRetrying = calendar.isFetching || (adjacentEnabled && adjacent.isFetching);
  const calendarTasksUnavailable = data?.tasksUnavailable || adjacentData?.tasksUnavailable;
  const canViewTeam =
    data?.canViewTeam ?? ["admin", "super_admin"].includes(activeOrg.custom_role ?? "");
  const selectedMember = canViewTeam ? (selection.calendarMember ?? "all") : "all";
  const byDate = new Map<string, CalendarWorkItem[]>();
  const identities = new Map(
    [...(data?.people ?? []), ...(adjacentData?.people ?? [])].map((person) => [person.id, person]),
  );
  const people = [...identities.values()].sort((a, b) => a.name.localeCompare(b.name));
  for (const item of [...(data?.items ?? []), ...(adjacentData?.items ?? [])]) {
    if (kind !== "all" && item.kind !== kind) continue;
    if (selectedMember !== "all" && !item.assigneeIds.includes(selectedMember)) continue;
    const day = byDate.get(item.date) ?? [];
    day.push(item);
    byDate.set(item.date, day);
  }
  const openItems = [...(byDate.get(selected) ?? [])].sort(
    (a, b) => a.kind.localeCompare(b.kind) || a.title.localeCompare(b.title),
  );
  const label = selectedDate.toLocaleDateString(undefined, {
    weekday: "long",
    month: "short",
    day: "numeric",
  });
  const weekLabel =
    format(weekStart, "MMM d") +
    " – " +
    format(weekEnd, startMonth === endMonth ? "d, yyyy" : "MMM d, yyyy");

  function openAgenda(triggerId: string) {
    dateTriggerId.current = triggerId;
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
    if (calendarIncomplete) void adjacent.refetch();
  }

  const agendaSummary = data
    ? `${openItems.length} ${data.tasksUnavailable ? "known " : ""}${countLabel(openItems.length, "item")} due`
    : "Tasks and workflow deadlines";
  const agendaBody = (
    <div
      key={selected}
      role="region"
      aria-label="Day schedule"
      tabIndex={openItems.length ? 0 : undefined}
      className="min-h-0 overflow-y-auto overscroll-contain border-t focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
    >
      {calendar.isPending ? (
        <p role="status" className="p-3 text-sm text-muted-foreground">
          Loading schedule…
        </p>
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
              {openItems.map((item) => (
                <li
                  key={item.id}
                  className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-1.5 px-3 py-1.5"
                >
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
                  <Button variant="ghost" size="icon" className="min-h-11 min-w-11" asChild>
                    {item.leadId ? (
                      <Link
                        to="/leads/$leadId"
                        params={{ leadId: item.leadId }}
                        {...(item.kind === "task" && { hash: item.id })}
                        aria-label={`Open ${item.kind === "task" ? "task" : "lead"} for ${item.title}`}
                        title={item.kind === "task" ? "Open task" : "Open lead"}
                      >
                        <ArrowRight aria-hidden="true" />
                      </Link>
                    ) : (
                      <Link
                        to="/tasks"
                        hash={item.id}
                        aria-label={`Open task ${item.title}`}
                        title="Open task"
                      >
                        <ArrowRight aria-hidden="true" />
                      </Link>
                    )}
                  </Button>
                </li>
              ))}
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
    <fieldset className="min-w-0 md:w-88">
      <legend className="mb-1 text-xs font-semibold text-muted-foreground">Calendar filters</legend>
      <div className="grid gap-2 md:grid-flow-col md:auto-cols-fr">
        {canViewTeam && (
          <div className="min-w-0 text-xs font-medium">
            <label htmlFor={`${filterId}-member`}>Team member</label>
            <select
              id={`${filterId}-member`}
              className="field mt-1 min-h-11 md:min-h-9 md:py-1"
              value={selectedMember}
              onChange={(event) =>
                onSelectionChange({
                  calendarMember: event.target.value === "all" ? undefined : event.target.value,
                })
              }
            >
              <option value="all">All team members</option>
              {selectedMember !== "all" && !identities.has(selectedMember) && (
                <option value={selectedMember}>Selected team member</option>
              )}
              {people.map(({ id, name }) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
            </select>
          </div>
        )}
        <div className="min-w-0 text-xs font-medium">
          <label htmlFor={`${filterId}-type`}>Work type</label>
          <select
            id={`${filterId}-type`}
            className="field mt-1 min-h-11 md:min-h-9 md:py-1"
            value={kind}
            onChange={(event) => {
              const value = event.target.value;
              onSelectionChange({
                calendarWork: value === "task" || value === "workflow" ? value : undefined,
              });
            }}
          >
            <option value="all">All work</option>
            <option value="task">Tasks</option>
            <option value="workflow">Workflow deadlines</option>
          </select>
        </div>
      </div>
    </fieldset>
  );

  return (
    <div className="@container">
      <div className="grid items-start gap-3 sm:gap-4 @min-[54rem]:grid-cols-[minmax(0,1fr)_minmax(16rem,22rem)]">
        <div className="relative min-w-0 @min-[54rem]:col-start-2 @min-[54rem]:row-start-1 @min-[54rem]:self-stretch">
          <Card className="dashboard-panel flex flex-col overflow-hidden @min-[54rem]:absolute @min-[54rem]:inset-0">
            {attention}
          </Card>
        </div>
        <Card
          className="dashboard-panel @container min-w-0 overflow-hidden @min-[54rem]:col-start-1 @min-[54rem]:row-start-1"
          aria-labelledby="dashboard-calendar-title"
        >
          <CardHeader className="gap-3 space-y-0 border-b px-3 py-2.5 max-md:flex-row max-md:items-center max-md:justify-between sm:px-4 @min-[34rem]:flex-row @min-[34rem]:items-end @min-[34rem]:justify-between">
            <div className="flex items-center gap-3">
              <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-brand-soft text-primary">
                <CalendarDays className="size-4" aria-hidden="true" />
              </span>
              <div>
                <h2
                  id="dashboard-calendar-title"
                  tabIndex={-1}
                  className="scroll-mt-4 text-base font-semibold focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring"
                >
                  Calendar
                </h2>
                <span className="text-xs text-muted-foreground">
                  {canViewTeam ? "Team schedule" : "My schedule"}
                </span>
              </div>
            </div>
            {isMobile ? (
              <Popover>
                <PopoverTrigger asChild>
                  <Button type="button" variant="outline" size="sm" className="min-h-11">
                    <SlidersHorizontal aria-hidden="true" />
                    Filters
                    {(kind !== "all" || selectedMember !== "all") && <span>active</span>}
                  </Button>
                </PopoverTrigger>
                <PopoverContent
                  align="end"
                  aria-label="Calendar filters"
                  className="w-64 max-w-[calc(100vw-1.5rem)]"
                >
                  {filters}
                </PopoverContent>
              </Popover>
            ) : (
              filters
            )}
          </CardHeader>
          {calendarFailed ? (
            <div className="flex flex-wrap items-center justify-between gap-2 border-b bg-destructive/10 px-3 py-2 sm:px-4">
              <p role="alert" className="text-sm text-destructive">
                {calendar.isError
                  ? "Could not load the calendar."
                  : "Could not load the full week."}
                {(data || adjacentData) && " Showing available dates."}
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
            <p role="status" className="border-b px-3 py-2 text-sm text-muted-foreground sm:px-4">
              {data ? "Loading the full week…" : "Loading calendar…"}
            </p>
          ) : null}
          {calendarTasksUnavailable && (
            <p role="status" className="border-b px-3 py-2 text-sm text-destructive sm:px-4">
              Some calendar tasks are unavailable. Counts may be incomplete.
            </p>
          )}
          <CardContent className="p-3 sm:p-4">
            <div className="min-w-0 rounded-lg border bg-card p-1.5 sm:p-2">
              {mobileView === "week" && (
                <div className="md:hidden">
                  <div className="flex items-center justify-between gap-1">
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      aria-label="Previous week"
                      onClick={() => setSelected(todayLocal(addDays(selectedDate, -7)))}
                    >
                      <ChevronLeft aria-hidden="true" />
                    </Button>
                    <p className="text-center text-sm font-semibold" aria-live="polite">
                      {weekLabel}
                    </p>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      aria-label="Next week"
                      onClick={() => setSelected(todayLocal(addDays(selectedDate, 7)))}
                    >
                      <ChevronRight aria-hidden="true" />
                    </Button>
                  </div>
                  <div
                    className="grid grid-cols-7 gap-0.5"
                    role="group"
                    aria-label="Days of the week"
                  >
                    {Array.from({ length: 7 }, (_, index) => {
                      const date = addDays(weekStart, index);
                      const key = todayLocal(date);
                      const count = byDate.get(key)?.length ?? 0;
                      return (
                        <Button
                          key={key}
                          id={`${agendaId}-week-${key}`}
                          type="button"
                          variant="ghost"
                          className={cn(
                            "h-16 min-w-0 flex-col gap-0.5 border px-0",
                            count
                              ? "border-sky-500/65 dark:border-sky-400/65"
                              : selected === key
                                ? "border-primary/55"
                                : "border-transparent",
                            selected === key && "bg-brand-soft text-foreground hover:bg-brand-soft",
                            key === today && "ring-1 ring-inset ring-current/40",
                          )}
                          aria-label={`${format(date, "PPPP")}${count ? `, ${count} due` : ""}`}
                          aria-pressed={selected === key}
                          aria-haspopup="dialog"
                          aria-expanded={agendaOpen && selected === key}
                          aria-controls={agendaOpen && selected === key ? agendaId : undefined}
                          aria-current={key === today ? "date" : undefined}
                          onClick={(event) => {
                            setSelected(key);
                            openAgenda(event.currentTarget.id);
                          }}
                        >
                          <span aria-hidden="true" className="text-[10px]">
                            {format(date, "EEE")}
                          </span>
                          <span aria-hidden="true">{date.getDate()}</span>
                          <span
                            aria-hidden="true"
                            className={cn(
                              "text-[10px] font-semibold leading-none text-sky-800 dark:text-sky-200",
                              count === 0 && "invisible",
                            )}
                          >
                            {count}
                          </span>
                        </Button>
                      );
                    })}
                  </div>
                </div>
              )}
              <div className={cn(mobileView === "week" && "hidden md:block")}>
                <CalendarDaysContext.Provider
                  value={{ items: byDate, openDate: agendaOpen ? selected : null, agendaId }}
                >
                  <Calendar
                    aria-label="Work calendar"
                    mode="single"
                    required
                    month={new Date(`${month}-01T00:00:00`)}
                    today={new Date(`${today}T00:00:00`)}
                    selected={selectedDate}
                    onSelect={(date) => setSelected(todayLocal(date))}
                    onDayClick={(_date, _modifiers, event) => openAgenda(event.currentTarget.id)}
                    onMonthChange={(date) => {
                      const next = todayLocal(date).slice(0, 7);
                      setSelected(next === today.slice(0, 7) ? undefined : `${next}-01`);
                    }}
                    showOutsideDays={false}
                    className="w-full bg-transparent px-0 py-0.5"
                    classNames={{
                      root: "w-full",
                      month_grid: "w-full table-fixed",
                      day: "group/day w-full min-w-0 p-0 text-center",
                      today: "text-foreground",
                      week: "mt-0.5 grid grid-cols-7 md:gap-1",
                      weekdays: "mt-1 grid grid-cols-7 border-b pb-1",
                      caption_label: "text-sm font-semibold",
                    }}
                    components={{ DayButton: WorkDayButton }}
                  />
                </CalendarDaysContext.Provider>
              </div>
              <div className="mt-1 flex flex-wrap items-center justify-between gap-2 border-t pt-1.5 pl-1.5">
                <div className="hidden flex-wrap gap-x-3 gap-y-1 text-xs md:flex">
                  <span className={cn("rounded px-1.5 py-0.5", workTone.task)}>Task</span>
                  <span className={cn("rounded px-1.5 py-0.5", workTone.workflow)}>
                    Workflow deadline
                  </span>
                </div>
                <span className="text-xs text-muted-foreground md:hidden">
                  Blue outline means work is due
                </span>
                <div className="ml-auto flex items-center gap-1">
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="min-h-11 md:hidden"
                    onClick={() =>
                      onSelectionChange({
                        calendarView: mobileView === "week" ? "month" : undefined,
                      })
                    }
                  >
                    {mobileView === "week" ? "Month view" : "Week view"}
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="min-h-10"
                    onClick={() => setSelected(undefined)}
                  >
                    Today
                  </Button>
                </div>
              </div>
            </div>
          </CardContent>
        </Card>
      </div>
      {isMobile ? (
        <Sheet open={agendaOpen} onOpenChange={setAgendaOpen}>
          <SheetContent
            id={agendaId}
            side="bottom"
            className="flex max-h-[75dvh] flex-col gap-0 overflow-hidden rounded-t-xl p-0 pb-[env(safe-area-inset-bottom)]"
            onCloseAutoFocus={focusDate}
          >
            <div className="shrink-0 space-y-1 px-4 pt-4 pr-14 pb-3">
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
            className="flex w-80 max-h-[min(26rem,var(--radix-popover-content-available-height))] flex-col overflow-hidden p-0"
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
