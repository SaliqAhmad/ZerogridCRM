import { readFileSync, writeFileSync } from 'node:fs';
const path = 'src/routes/_authenticated/dashboard.tsx';
let code = readFileSync(path,'utf8').replaceAll('\r\n','\n');
function replace(from, to) {
  if (!code.includes(from)) throw new Error('Could not find '+from);
  code = code.replace(from,to);
}
function replaceBetween(start, end, replacement) {
  const first = code.indexOf(start);
  const last = code.indexOf(end, first);
  if (first < 0 || last < 0) throw new Error('Could not find '+start);
  code = code.slice(0,first) + replacement + code.slice(last);
}
replace('import { SalesPerformance }', 'import { ContextualHelp } from "@/components/app/contextual-help";\nimport { DashboardCalendar } from "@/components/app/dashboard-calendar";\nimport { SalesPerformance }');
for(const icon of ['AlertTriangle','CalendarClock','CalendarDays','Clock','Flame','Mail','TrendingUp','UserCheck']) replace('  '+icon+',\n','');
replace('  const { activeOrg } = useWorkspace();','  const { activeOrg, session } = useWorkspace();');
replace('  const { data, isLoading, isError, refetch }', '  const [showAllAttention, setShowAllAttention] = useState(false);\n\n  const { data, isLoading, isError, refetch }');
replace('["dashboard", activeOrg.org_id, today]','["dashboard", activeOrg.org_id, today, session.userId, activeOrg.custom_role]');
replace('    placeholderData: (previousData) => previousData,\n','');
replace('{activeOrg.name} / Workspace','{activeOrg.name}');
replace('            Operations Dashboard\n','            Dashboard\n');
replace('          <p className="mt-1 text-xs text-muted-foreground">\n            Actionable work queue, milestone deadlines, and installation progress.\n          </p>\n','');
replace('      <SalesPerformance />\n','');
replaceBetween('            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">', '            {/* TAB 2: DUE TODAY */}', `            <TabsList className="h-auto max-w-full flex-wrap justify-start">
              <TabsTrigger className="min-h-10" value="attention">Needs attention</TabsTrigger>
              <TabsTrigger className="min-h-10" value="today">Due today</TabsTrigger>
              <TabsTrigger className="min-h-10" value="upcoming">Upcoming</TabsTrigger>
              <TabsTrigger className="min-h-10" value="workflows">Workflows</TabsTrigger>
              <TabsTrigger className="min-h-10" value="overview">Overview</TabsTrigger>
            </TabsList>

            <TabsContent value="attention" className="mt-4 space-y-4 focus-visible:outline-none">
              <Card className="dashboard-panel overflow-hidden">
                <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3 space-y-0 border-b px-4 py-3">
                  <div>
                    <CardTitle className="text-base">Needs attention</CardTitle>
                    <p className="mt-0.5 text-sm text-muted-foreground">
                      {operations.counts.overdue} overdue {countLabel(operations.counts.overdue, "item")}
                    </p>
                  </div>
                  {operations.counts.overdue > 0 && (
                    <label className="flex items-center gap-2 text-xs font-medium">
                      Show
                      <select
                        aria-label="Filter overdue work"
                        className="field min-h-11"
                        value={attentionFilter}
                        onChange={(event) => {
                          setAttentionFilter(event.target.value as typeof attentionFilter);
                          setShowAllAttention(false);
                        }}
                      >
                        <option value="all">All overdue work</option>
                        <option value="task">Tasks</option>
                        <option value="workflow">Workflow deadlines</option>
                      </select>
                    </label>
                  )}
                </CardHeader>
                <CardContent className="p-0">
                  {filteredOverdue.length === 0 ? (
                    <p className="px-4 py-5 text-sm text-muted-foreground">
                      {attentionFilter === "all" ? "Nothing overdue." : "No overdue items match this filter."}
                    </p>
                  ) : (
                    <ul className="divide-y divide-border">
                      {(showAllAttention ? filteredOverdue : filteredOverdue.slice(0, 4)).map((item) => (
                        <ActionItemRow key={item.id} item={item} />
                      ))}
                    </ul>
                  )}
                  {filteredOverdue.length > 4 && (
                    <div className="border-t px-4 py-2">
                      <Button variant="outline" size="sm" className="min-h-11" onClick={() => setShowAllAttention(!showAllAttention)} aria-expanded={showAllAttention}>
                        {showAllAttention ? "Show fewer" : "Show all " + filteredOverdue.length}
                      </Button>
                    </div>
                  )}
                </CardContent>
              </Card>

              <DashboardCalendar key={activeOrg.org_id + session.userId} />
            </TabsContent>

`);
replace('              <DashboardOverviewMetrics totals={data.totals} />','              <DashboardOverviewMetrics totals={data.totals} />\n              <SalesPerformance />');
replaceBetween('  const isOverdue = item.status === "overdue";','function StagePipelineTracker', `  const days = item.daysRemaining;
  const isOverdue = item.status === "overdue";
  const deadlineLabel = isOverdue
    ? days == null ? "Overdue" : countLabel(Math.max(1, Math.abs(days)), "day", { includeCount: true }) + " overdue"
    : item.status === "due_today"
      ? "Due today"
      : item.dueDateFormatted ?? "No deadline";
  const deadlineDetails = [
    item.urgencyLabel,
    item.dueDateFormatted ? "Deadline: " + item.dueDateFormatted + "." : null,
    item.daysInStage ? item.daysInStage + " " + countLabel(item.daysInStage, "day") + " in this stage." : null,
  ].filter(Boolean).join(" ");
  const assignees = item.assignees ?? (item.assignedTo ? [item.assignedTo] : []);
  const kind = item.type === "task" ? "Task" : item.type === "workflow" ? "Workflow stage" : "Follow-up";

  return (
    <li className="grid min-w-0 gap-1 px-4 py-2.5 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center sm:gap-3">
      <div className="min-w-0 break-words">
        <p className="text-sm font-semibold">{item.title}</p>
        <p className="mt-0.5 text-xs text-muted-foreground">
          {kind} · {item.leadName} · {assignees.map(({name}) => name).join(", ") || "Unassigned"}
        </p>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-1 sm:justify-end">
        <div className="flex items-center gap-0.5">
          <span className={isOverdue ? "text-xs font-semibold text-destructive" : "text-xs text-muted-foreground"}>
            {deadlineLabel}
          </span>
          <ContextualHelp label={item.title + " deadline"} description={deadlineDetails} />
        </div>
        <Button variant="ghost" size="sm" className="min-h-11" asChild>
          {item.type === "task" && item.canOpenLead === false ? (
            <Link to="/tasks" hash={item.id} aria-label={"Open task " + item.title}>Open task</Link>
          ) : (
            <Link
              to="/leads/$leadId"
              params={{ leadId: item.leadId }}
              hash={item.type === "task" ? item.id : undefined}
              aria-label={item.type === "task" ? "Open task " + item.title : "Open lead " + item.leadName}
            >
              {item.type === "task" ? "Open task" : "Open lead"}
              <ArrowRight className="size-3.5" aria-hidden="true" />
            </Link>
          )}
        </Button>
      </div>
    </li>
  );
}

`);
code = code.replace('countLabel(Math.max(1, Math.abs(days)), "day", { includeCount: true })','(Math.max(1, Math.abs(days)) + " " + countLabel(Math.max(1, Math.abs(days)), "day"))');
writeFileSync(path, code);
