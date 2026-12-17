import { ProfileAvatar } from "@/components/app/profile-avatar";
import { useHoldSelection } from "@/hooks/use-hold-selection";
import { mobileLeadLabel, mobileDeadlineLabel } from "@/lib/lead-mobile-labels";
import { BulkActions } from "@/components/app/bulk-actions";
import { ArchivedLeads } from "@/components/app/archived-leads";
import { useLeadListMemory } from "@/components/app/lead-list-memory";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useState } from "react";
import {
  Inbox,
  Clock,
  AlertTriangle,
  CheckCircle2,
  Mail,
  Phone,
  Search,
  ListFilter,
  Layers,
  UsersRound,
  ArrowDownWideNarrow,
  Archive,
  ArrowLeft,
  FileSpreadsheet,
  ChevronDown,
  MoreHorizontal,
  Upload,
  X,
} from "lucide-react";

import { listLeads } from "@/lib/leads.functions";
import { useInboxCount } from "@/components/app/use-inbox-count";
import { countLabel } from "@/lib/count-label";
import { LEADS_PAGE_SIZE, type LeadStatus } from "@/lib/schemas";
import {
  DEFAULT_INSTALLATION_STAGES,
  DEFAULT_WORKFLOW_CONFIG,
  WORKFLOW_TYPES,
  WORKFLOW_ID_PATTERN,
  workflowOptions,
  WORKFLOW_LABELS,
  stagesForWorkflow,
  getDeadlineRowClasses,
} from "@/lib/workflow";
import { cn } from "@/lib/utils";
import {
  useWorkspace,
  StickyPageHeader,
  EmptyState,
  ListSkeleton,
} from "@/components/app/workspace";
import { memberName, useOrgMembers } from "@/components/app/use-org-members";
import { LeadOwnerAvatar, NewLeadDialog, StatusBadge } from "@/components/app/leads-ui";
import { ExportLeadsButton, ImportLeadsDialog } from "@/components/app/lead-csv";
import { userErrorMessage } from "@/lib/user-error";
import { formatCurrency, formatDate } from "@/lib/active-org";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

export const Route = createFileRoute("/_authenticated/leads/")({
  validateSearch: (search: Record<string, unknown>): { installationStage?: string } => {
    const { installationStage } = search;
    if (typeof installationStage !== "string") return {};
    if (installationStage === "unassigned") return { installationStage };
    const workflowId = /^([^:]{1,80}):.{1,80}$/.exec(installationStage)?.[1];
    return workflowId && WORKFLOW_ID_PATTERN.test(workflowId) ? { installationStage } : {};
  },
  head: () => ({
    meta: [
      { title: "Leads — ZeroGrid CRM" },
      { name: "description", content: "Search, filter and manage every lead in your pipeline." },
      { property: "og:title", content: "Leads — ZeroGrid CRM" },
      { property: "og:description", content: "Search, filter and manage your leads." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: LeadsPage,
});

const filterStatuses = ["qualified", "quoted", "won", "lost"] as const;
const defaultLeadFilters = {
  status: "all" as LeadStatus | "all",
  installationStage: "all",
  owner: "all",
  sort: "priority" as "priority" | "newest",
};

function LeadsPage() {
  const { activeOrg, session, hasPermission } = useWorkspace();
  const fetchLeads = useServerFn(listLeads);
  const [importOpen, setImportOpen] = useState(false);
  const navigate = useNavigate();
  const { data: members } = useOrgMembers(activeOrg.org_id);
  const routeStage = Route.useSearch().installationStage ?? "all";
  const [stageChange, setStageChange] = useState<{ from: string; to: string }>();
  const installationStage = stageChange?.from === routeStage ? stageChange.to : routeStage;

  const [selection, setSelection] = useState<{ key: string; ids: string[] }>({ key: "", ids: [] });
  const { filters, setFilters, origin, markRow, restore } = useLeadListMemory<{
    archived: boolean;
    search: string;
    status: LeadStatus | "all";
    owner: string;
    sort: "priority" | "newest";
    page: number;
    pageStage: string;
  }>("leads", `${activeOrg.org_id}:${session.userId}`, {
    archived: false,
    search: "",
    status: "all",
    owner: "all",
    sort: "priority",
    page: 1,
    pageStage: installationStage,
  });
  const { archived, search, status, owner, sort } = filters;
  const page = filters.pageStage === installationStage ? filters.page : 1;
  const setPage = (page: number) =>
    setFilters((previous) => ({ ...previous, page, pageStage: installationStage }));
  const setArchived = (archived: boolean) => setFilters((previous) => ({ ...previous, archived }));
  const setSearch = (search: string) => setFilters((previous) => ({ ...previous, search }));
  const detailState = origin ? { leadListOrigin: origin } : {};

  const appliedFilters = { status, installationStage, owner, sort };
  function applyLeadFilters(next: typeof defaultLeadFilters) {
    const { installationStage: stage, ...values } = next;
    setFilters((previous) => ({ ...previous, ...values, page: 1, pageStage: stage }));
    if (stage === routeStage) return;
    const change = { from: routeStage, to: stage };
    setStageChange(change);
    void navigate({
      to: "/leads",
      search: stage === "all" ? {} : { installationStage: stage },
    }).finally(() => setStageChange((pending) => (pending === change ? undefined : pending)));
  }

  const { data, isLoading, isPlaceholderData, error, refetch } = useQuery({
    queryKey: ["leads", activeOrg.org_id, page, search, status, installationStage, owner, sort],
    queryFn: () =>
      fetchLeads({
        data: {
          orgId: activeOrg.org_id,
          page,
          sort,
          ...(search ? { search } : {}),
          ...(status !== "all" ? { status } : {}),
          ...(installationStage !== "all" ? { installationStage } : {}),
          ...(owner !== "all" ? { owner } : {}),
        },
      }),
    staleTime: 60_000,
    placeholderData: keepPreviousData,
  });
  useEffect(
    () => restore(!isLoading && !isPlaceholderData),
    [restore, isLoading, isPlaceholderData],
  );

  const selectionKey = JSON.stringify([
    activeOrg.org_id,
    page,
    search,
    status,
    installationStage,
    owner,
    sort,
  ]);
  const selected = selection.key === selectionKey ? selection.ids : [];
  const setSelected = (ids: string[]) => setSelection({ key: selectionKey, ids });
  const holdSelection = useHoldSelection(selected, setSelected, hasPermission("leads.delete"));
  const total = data?.total ?? 0;
  const pageCount = Math.max(1, Math.ceil(total / LEADS_PAGE_SIZE));

  const { data: inboxCountData } = useInboxCount(activeOrg.org_id, hasPermission("inbox.view"));
  const pendingInboxCount = inboxCountData?.count ?? 0;

  const stages = data?.config?.stages ?? DEFAULT_INSTALLATION_STAGES;
  const workflowConfig = data?.config ?? DEFAULT_WORKFLOW_CONFIG;
  const leadStatuses = data?.config?.leadStatuses;
  const stageOptions = workflowOptions(workflowConfig).flatMap(({ id, name }) =>
    stagesForWorkflow(workflowConfig, id).map((stage) => ({
      value: id + ":" + stage.id,
      label: name + " · " + stage.name,
    })),
  );
  const stageLabel =
    installationStage === "unassigned"
      ? "Workflow assignment required"
      : (stageOptions.find(({ value }) => value === installationStage)?.label ??
        "Installation stage");
  const ownerMember = members?.find(({ user_id }) => user_id === owner);
  const ownerLabel =
    owner === session.userId
      ? "My leads"
      : owner === "unassigned"
        ? "Unassigned"
        : (ownerMember?.full_name ?? ownerMember?.email ?? "Selected owner");
  const chips = [
    ...(status !== "all"
      ? [
          {
            id: "status",
            label: status.charAt(0).toUpperCase() + status.slice(1),
            remove: () => applyLeadFilters({ ...appliedFilters, status: "all" }),
          },
        ]
      : []),
    ...(installationStage !== "all"
      ? [
          {
            id: "stage",
            label: stageLabel,
            remove: () => applyLeadFilters({ ...appliedFilters, installationStage: "all" }),
          },
        ]
      : []),
    ...(owner !== "all"
      ? [
          {
            id: "owner",
            label: ownerLabel,
            remove: () => applyLeadFilters({ ...appliedFilters, owner: "all" }),
          },
        ]
      : []),
    ...(sort === "newest"
      ? [
          {
            id: "sort",
            label: "Newest first",
            remove: () => applyLeadFilters({ ...appliedFilters, sort: "priority" }),
          },
        ]
      : []),
  ];
  const csvActions = (
    <>
      <ExportLeadsButton
        orgId={activeOrg.org_id}
        buttonLabel="Export CSV"
        filters={{
          ...(search ? { search } : {}),
          ...(status !== "all" ? { status } : {}),
          ...(installationStage !== "all" ? { installationStage } : {}),
          ...(owner !== "all" ? { owner } : {}),
        }}
      />
      {hasPermission("leads.create") && (
        <Button variant="outline" onClick={() => setImportOpen(true)}>
          <Upload className="mr-2 size-4" aria-hidden="true" />
          Import CSV
        </Button>
      )}
    </>
  );

  const filterMenus = [
    {
      label: "Sales status",
      icon: ListFilter,
      value: status,
      active: status !== "all",
      onChange: (value: string) =>
        applyLeadFilters({ ...appliedFilters, status: value as LeadStatus | "all" }),
      options: [
        { value: "all", label: "All statuses" },
        ...filterStatuses.map((value) => ({
          value,
          label: value.charAt(0).toUpperCase() + value.slice(1),
        })),
      ],
    },
    {
      label: "Installation stage",
      icon: Layers,
      value: installationStage,
      active: installationStage !== "all",
      onChange: (value: string) =>
        applyLeadFilters({ ...appliedFilters, installationStage: value }),
      options: [
        { value: "all", label: "All installation stages" },
        { value: "unassigned", label: "Workflow assignment required" },
        ...(installationStage !== "all" &&
        installationStage !== "unassigned" &&
        !stageOptions.some(({ value }) => value === installationStage)
          ? [{ value: installationStage, label: "Selected installation stage" }]
          : []),
        ...stageOptions,
      ],
    },
    {
      label: "Owner",
      icon: UsersRound,
      value: owner,
      active: owner !== "all",
      onChange: (value: string) => applyLeadFilters({ ...appliedFilters, owner: value }),
      options: [
        { value: "all", label: "All owners" },
        { value: session.userId, label: "My leads" },
        { value: "unassigned", label: "Unassigned" },
        ...(owner !== "all" && owner !== session.userId && owner !== "unassigned" && !ownerMember
          ? [{ value: owner, label: "Selected owner" }]
          : []),
        ...(members ?? [])
          .filter(({ user_id }) => user_id !== session.userId)
          .map(({ user_id, full_name, email }) => ({ value: user_id, label: full_name ?? email })),
      ],
    },
    {
      label: "Sort leads",
      icon: ArrowDownWideNarrow,
      value: sort,
      active: sort !== "priority",
      onChange: (value: string) =>
        applyLeadFilters({ ...appliedFilters, sort: value === "newest" ? "newest" : "priority" }),
      options: [
        { value: "priority", label: "Action needed first" },
        { value: "newest", label: "Newest first" },
      ],
    },
  ];
  const openArchive = () => {
    setArchived(true);
    setSelected([]);
  };

  return (
    <>
      <span data-leads-page hidden />
      {hasPermission("leads.create") && (
        <ImportLeadsDialog
          orgId={activeOrg.org_id}
          open={importOpen}
          onOpenChange={setImportOpen}
          hideTrigger
        />
      )}
      <StickyPageHeader className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 gap-y-0.5 border-b border-border px-4 py-2 sm:grid-cols-[minmax(0,1fr)_auto] sm:gap-x-3 sm:py-4 md:px-8">
        <h1 className="hidden min-w-0 break-words font-display sm:block sm:text-2xl md:text-3xl">
          Leads
        </h1>
        <div className="relative min-w-0 sm:hidden">
          <Search
            className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground"
            aria-hidden="true"
          />
          <Input
            aria-label="Search leads"
            placeholder="Search…"
            className="h-11 bg-card pl-8 shadow-none"
            value={search}
            onChange={(event) => {
              setSearch(event.target.value);
              setPage(1);
            }}
          />
        </div>
        <div className="col-start-2 row-start-1 sm:row-span-2 max-sm:[&_button]:px-3 max-sm:[&_button]:text-xs">
          <NewLeadDialog orgId={activeOrg.org_id} />
        </div>
        <p className="hidden text-sm text-muted-foreground sm:block">Manage your sales pipeline.</p>
      </StickyPageHeader>
      {archived ? (
        <>
          <div className="px-4 pt-4 md:px-8">
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                setArchived(false);
                setSelected([]);
              }}
            >
              <ArrowLeft className="size-4" aria-hidden="true" />
              Back to leads
            </Button>
          </div>
          <ArchivedLeads orgId={activeOrg.org_id} />
        </>
      ) : (
        <>
          <BulkActions
            orgId={activeOrg.org_id}
            targets={selected.map((id) => ({ kind: "lead", id }))}
            actions={["archive"]}
            onDone={() => setSelected([])}
          />
          <div className="space-y-4 p-4 pb-20 md:px-8 md:py-5">
            <TooltipProvider delayDuration={150}>
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative hidden w-full sm:block sm:w-64 lg:w-72">
                  <Search
                    className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
                    aria-hidden="true"
                  />
                  <Input
                    aria-label="Search leads"
                    placeholder="Search name, email or phone"
                    className="h-11 bg-card pl-9 shadow-none sm:h-9"
                    value={search}
                    onChange={(e) => {
                      setSearch(e.target.value);
                      setPage(1);
                    }}
                  />
                </div>
                <div
                  className="flex shrink-0 items-center gap-1"
                  role="group"
                  aria-label="Lead filters"
                >
                  {filterMenus.map(({ label, icon: Icon, value, active, onChange, options }) => (
                    <DropdownMenu key={label}>
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <DropdownMenuTrigger asChild>
                            <Button
                              variant={active ? "default" : "outline"}
                              size="icon"
                              className="size-11 sm:size-9"
                              aria-label={`${label}: ${options.find((option) => option.value === value)?.label ?? value}`}
                            >
                              <Icon className="size-4" aria-hidden="true" />
                            </Button>
                          </DropdownMenuTrigger>
                        </TooltipTrigger>
                        <TooltipContent>{label}</TooltipContent>
                      </Tooltip>
                      <DropdownMenuContent
                        align="start"
                        className="max-h-80 max-w-[calc(100vw-2rem)] overflow-y-auto"
                      >
                        <DropdownMenuLabel>{label}</DropdownMenuLabel>
                        {label === "Sort leads" && (
                          <p className="max-w-60 px-2 pb-2 text-xs text-muted-foreground">
                            Action needed first prioritizes overdue leads and upcoming stage
                            deadlines.
                          </p>
                        )}
                        <DropdownMenuRadioGroup value={value} onValueChange={onChange}>
                          {options.map((option) => (
                            <DropdownMenuRadioItem
                              key={option.value}
                              value={option.value}
                              className="min-h-11 sm:min-h-8"
                            >
                              {option.label}
                            </DropdownMenuRadioItem>
                          ))}
                        </DropdownMenuRadioGroup>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  ))}
                </div>
                <p className="min-w-0 flex-1 text-right text-xs tabular-nums text-muted-foreground sm:ml-auto">
                  {data ? (
                    <>
                      {total.toLocaleString()} {countLabel(total, "lead")}
                      <span className="hidden sm:inline"> · Page {page}</span>
                    </>
                  ) : (
                    "Loading…"
                  )}
                </p>
                <Popover>
                  <PopoverTrigger asChild>
                    <Button
                      variant="outline"
                      className="size-11 shrink-0 p-0 sm:h-9 sm:w-auto sm:gap-1.5 sm:px-3"
                      aria-label="Import, export and lead actions"
                    >
                      <MoreHorizontal className="size-4 sm:hidden" aria-hidden="true" />
                      <FileSpreadsheet className="hidden size-4 sm:block" aria-hidden="true" />
                      <span className="hidden sm:inline">Import / Export</span>
                      <ChevronDown
                        className="hidden size-3.5 opacity-60 sm:block"
                        aria-hidden="true"
                      />
                    </Button>
                  </PopoverTrigger>
                  <PopoverContent
                    align="end"
                    className="grid w-48 gap-1 p-2 [&_button]:min-h-11 [&_button]:justify-start [&_button]:border-0 [&_button]:bg-transparent [&_button]:shadow-none [&_button:hover]:bg-muted"
                    onFocusOutside={(event) => {
                      if (
                        event.target instanceof Element &&
                        event.target.closest('[role="dialog"]')
                      )
                        event.preventDefault();
                    }}
                  >
                    {csvActions}
                    {hasPermission("leads.delete") && (
                      <Button variant="ghost" className="sm:hidden" onClick={openArchive}>
                        <Archive className="mr-2 size-4" aria-hidden="true" />
                        Archived leads
                      </Button>
                    )}
                  </PopoverContent>
                </Popover>
                {hasPermission("leads.delete") && (
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <Button
                        variant="outline"
                        size="icon"
                        className="hidden size-9 sm:inline-flex"
                        aria-label="Archived leads"
                        onClick={openArchive}
                      >
                        <Archive className="size-4" aria-hidden="true" />
                      </Button>
                    </TooltipTrigger>
                    <TooltipContent>Archived leads</TooltipContent>
                  </Tooltip>
                )}
              </div>
            </TooltipProvider>
            {chips.length > 0 && (
              <div className="flex flex-wrap gap-1.5" role="group" aria-label="Active lead filters">
                {chips.map(({ id, label, remove }) => (
                  <button
                    key={id}
                    type="button"
                    onClick={remove}
                    aria-label={`Remove filter ${label}`}
                    className="inline-flex min-h-9 max-w-full items-center gap-1.5 rounded-md bg-brand-soft px-2.5 text-xs font-medium focus-visible:outline-2 focus-visible:outline-ring"
                  >
                    <span className="min-w-0 break-words">{label}</span>
                    <X className="size-3.5 shrink-0" aria-hidden="true" />
                  </button>
                ))}
              </div>
            )}
            {pendingInboxCount > 0 && (
              <Link
                to="/inbox"
                search={{ view: "assigned" }}
                className="flex min-h-11 items-center gap-2 rounded-lg border border-amber-500/25 bg-amber-500/10 px-3 py-2 text-xs text-amber-900 transition-colors hover:bg-amber-500/15 focus-visible:outline-2 focus-visible:outline-ring dark:text-amber-200"
              >
                <Inbox className="size-4 shrink-0" aria-hidden="true" />
                <span className="min-w-0 flex-1">
                  <strong className="font-medium text-foreground">
                    {pendingInboxCount} {countLabel(pendingInboxCount, "pre-lead")}
                  </strong>{" "}
                  awaiting review
                </span>
                <span className="shrink-0 font-medium text-foreground">Open Households →</span>
              </Link>
            )}

            {isLoading && !data ? (
              <ListSkeleton layout="people" message="Loading leads…" />
            ) : error ? (
              <EmptyState
                title="Could not load leads"
                description={userErrorMessage(error, "We couldn’t load the Leads list. Try again.")}
                action={
                  <Button variant="outline" onClick={() => void refetch()}>
                    Try again
                  </Button>
                }
              />
            ) : total === 0 &&
              (search || status !== "all" || installationStage !== "all" || owner !== "all") ? (
              <EmptyState
                title="No leads match your filters"
                description="Try a different search or clear the filters."
                action={
                  <Button
                    variant="outline"
                    onClick={() => {
                      setSearch("");
                      applyLeadFilters({ ...defaultLeadFilters, sort });
                    }}
                  >
                    Clear filters
                  </Button>
                }
              />
            ) : total === 0 ? (
              <EmptyState
                title="No leads yet"
                description="Create a lead manually or start posting to your lead capture API."
                action={<NewLeadDialog orgId={activeOrg.org_id} />}
              />
            ) : (
              <>
                <div className="lead-list-surface overflow-hidden rounded-lg border border-border bg-card">
                  <Table mobileLayout="cards" className="mobile-leads-table">
                    <TableHeader>
                      <TableRow>
                        {hasPermission("leads.delete") && (
                          <TableHead>
                            <input
                              type="checkbox"
                              aria-label="Select leads on this page"
                              checked={
                                !!data?.leads.length &&
                                data.leads.every((l) => selected.includes(l.id))
                              }
                              onChange={(e) =>
                                setSelected(
                                  e.target.checked ? (data?.leads ?? []).map((l) => l.id) : [],
                                )
                              }
                            />
                          </TableHead>
                        )}
                        <TableHead>Name</TableHead>
                        <TableHead>Contact</TableHead>
                        <TableHead>Status</TableHead>
                        <TableHead>Installation Stage</TableHead>
                        <TableHead>Deadline / Schedule</TableHead>
                        <TableHead>Owner</TableHead>
                        <TableHead className="text-right">Created</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {(data?.leads ?? []).map((lead) => {
                        const deadline = lead.deadline_info;
                        const stageObj =
                          stagesForWorkflow(workflowConfig, lead.workflow_type).find(
                            (s) => s.id === (lead.installation_stage || "not_started"),
                          ) ?? stages[0];
                        const rowHighlightClass =
                          lead.status === "lost" || lead.status === "won"
                            ? getDeadlineRowClasses("normal", workflowConfig.deadlines)
                            : deadline?.rowClass ||
                              (deadline
                                ? getDeadlineRowClasses(deadline.severity, workflowConfig.deadlines)
                                : "hover:bg-muted/40 transition-colors");

                        return (
                          <TableRow
                            key={lead.id}
                            {...holdSelection(lead.id)}
                            data-mobile-selected={selected.includes(lead.id) || undefined}
                            data-crm-list-row={lead.id}
                            className={cn(
                              "cursor-pointer",
                              rowHighlightClass.replace(/\bborder-l-\S+/g, "").trim(),
                            )}
                            onClick={(event) => {
                              if ((event.target as Element).closest("a, button, input, select"))
                                return;
                              markRow(lead.id);
                              void navigate({
                                to: "/leads/$leadId",
                                params: { leadId: lead.id },
                                state: detailState,
                              });
                            }}
                          >
                            {hasPermission("leads.delete") && (
                              <TableCell
                                className="mobile-lead-select"
                                onClick={(e) => e.stopPropagation()}
                              >
                                <label className="inline-flex items-center justify-center max-sm:size-11">
                                  <input
                                    type="checkbox"
                                    aria-label={`Select ${lead.name}`}
                                    checked={selected.includes(lead.id)}
                                    onChange={(e) =>
                                      setSelected(
                                        e.target.checked
                                          ? [...selected, lead.id]
                                          : selected.filter((id) => id !== lead.id),
                                      )
                                    }
                                  />
                                </label>
                              </TableCell>
                            )}
                            <TableCell className="mobile-lead-name font-medium">
                              <Link
                                to="/leads/$leadId"
                                params={{ leadId: lead.id }}
                                state={detailState}
                                data-crm-list-link
                                onClick={() => markRow(lead.id)}
                                className="flex min-h-11 items-center justify-between gap-2 break-words rounded-sm hover:underline active:bg-brand-soft motion-safe:transition-colors sm:block sm:min-h-0 sm:max-w-60"
                              >
                                <span className="flex min-w-0 items-center gap-2">
                                  <span className="shrink-0 sm:hidden">
                                    <ProfileAvatar
                                      name={lead.name}
                                      className="size-7 text-[10px]"
                                    />
                                  </span>
                                  <span className="min-w-0">
                                    <span
                                      className="block truncate sm:whitespace-normal"
                                      title={lead.name}
                                    >
                                      {lead.name}
                                    </span>
                                    {lead.address && (
                                      <span
                                        className="block truncate text-[11px] font-normal text-muted-foreground sm:hidden"
                                        title={lead.address}
                                      >
                                        {lead.address}
                                      </span>
                                    )}
                                  </span>
                                </span>
                                <span className="max-w-20 shrink-0 overflow-hidden sm:hidden [&>span]:block [&>span]:truncate [&>span]:text-[10px]">
                                  <StatusBadge
                                    status={lead.status}
                                    customColor={lead.status_color}
                                    leadStatuses={leadStatuses}
                                  />
                                </span>
                              </Link>
                              <div className="mt-1 space-y-1 rounded-md bg-muted/40 px-2 py-1 sm:hidden">
                                <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                                  <span className="break-all text-xs font-normal text-muted-foreground">
                                    {lead.assigned_to === session.userId
                                      ? "You"
                                      : lead.assigned_to && !members
                                        ? "Team member"
                                        : (memberName(members, lead.assigned_to) ?? "Unassigned")}
                                  </span>
                                  <span className="ml-auto text-[11px] font-normal tabular-nums text-muted-foreground">
                                    {formatDate(lead.created_at)}
                                  </span>
                                </div>
                                <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs font-normal text-muted-foreground">
                                  <span className="min-w-0 break-words">
                                    {lead.workflow_type
                                      ? [
                                          stageObj?.name,
                                          workflowOptions(workflowConfig).find(
                                            ({ id }) => id === lead.workflow_type,
                                          )?.name,
                                        ]
                                          .filter(Boolean)
                                          .map((name) => mobileLeadLabel(name!))
                                          .join(" · ")
                                      : "Choose workflow"}
                                  </span>
                                  {deadline &&
                                    (deadline.isOverdue || deadline.severity === "warning") &&
                                    lead.status !== "lost" &&
                                    lead.status !== "won" && (
                                      <span
                                        className={cn("shrink-0 font-semibold", deadline.textClass)}
                                      >
                                        {mobileDeadlineLabel(deadline)}
                                      </span>
                                    )}
                                </div>
                              </div>
                              {(lead.email || lead.phone) && (
                                <div className="mt-2 flex flex-wrap items-center gap-1 border-t border-border/60 pt-1 sm:hidden">
                                  {lead.phone && (
                                    <a
                                      href={`tel:${lead.phone}`}
                                      aria-label={`Call ${lead.name}`}
                                      className="inline-flex min-h-11 items-center gap-1.5 rounded-md px-2 text-xs font-medium hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring"
                                    >
                                      <Phone className="size-3.5 shrink-0" aria-hidden="true" />
                                      Call
                                    </a>
                                  )}
                                  {lead.email && (
                                    <a
                                      href={`mailto:${lead.email}`}
                                      aria-label={`Email ${lead.name}`}
                                      className="inline-flex min-h-11 items-center gap-1.5 rounded-md px-2 text-xs font-medium hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring"
                                    >
                                      <Mail className="size-3.5 shrink-0" aria-hidden="true" />
                                      Email
                                    </a>
                                  )}
                                </div>
                              )}
                              <p className="mt-1 hidden text-[11px] font-normal text-muted-foreground sm:block">
                                {lead.workflow_type
                                  ? (workflowOptions(workflowConfig).find(
                                      (o) => o.id === lead.workflow_type,
                                    )?.name ?? "Workflow")
                                  : "Workflow assignment required"}
                              </p>
                              {lead.address ? (
                                <p className="hidden max-w-60 break-words text-[11px] text-muted-foreground sm:block">
                                  {lead.address}
                                </p>
                              ) : null}
                            </TableCell>
                            <TableCell className="mobile-lead-detail text-muted-foreground text-xs">
                              {lead.email || lead.phone ? (
                                <div className="flex flex-col">
                                  {lead.email ? (
                                    <span className="max-w-52 break-all text-foreground">
                                      {lead.email}
                                    </span>
                                  ) : null}
                                  {lead.phone ? (
                                    <span
                                      className={
                                        lead.email
                                          ? "text-[11px] text-muted-foreground"
                                          : "text-foreground"
                                      }
                                    >
                                      {lead.phone}
                                    </span>
                                  ) : null}
                                </div>
                              ) : (
                                "—"
                              )}
                            </TableCell>
                            <TableCell className="mobile-lead-detail">
                              <StatusBadge
                                status={lead.status}
                                customColor={lead.status_color}
                                leadStatuses={leadStatuses}
                              />
                            </TableCell>
                            <TableCell className="mobile-lead-detail">
                              <Badge
                                variant="outline"
                                className={cn(
                                  "max-w-64 whitespace-normal break-words text-left text-[11px] font-medium border",
                                  stageObj?.color,
                                )}
                              >
                                {stageObj?.name ?? lead.installation_stage}
                              </Badge>
                            </TableCell>
                            <TableCell className="mobile-lead-detail">
                              {deadline &&
                              lead.status !== "lost" &&
                              lead.status !== "won" &&
                              lead.installation_stage &&
                              lead.installation_stage !== "not_started" &&
                              !stageObj?.isTerminal ? (
                                <div
                                  className="flex items-center gap-1.5 text-xs"
                                  title={deadline.label}
                                >
                                  <span
                                    className={cn(
                                      "inline-flex items-center gap-1 font-semibold",
                                      deadline.textClass,
                                    )}
                                  >
                                    {deadline.severity === "critical" ||
                                    deadline.severity === "overdue" ? (
                                      <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                                    ) : deadline.severity === "warning" ? (
                                      <Clock className="h-3.5 w-3.5 shrink-0" />
                                    ) : (
                                      <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                                    )}
                                    {deadline.severity === "warning"
                                      ? `Due in ${deadline.daysRemaining}d`
                                      : deadline.severity === "normal"
                                        ? "On schedule"
                                        : `${Math.abs(deadline.daysRemaining ?? 0)}d Overdue`}
                                  </span>
                                </div>
                              ) : stageObj?.isTerminal ? (
                                <span className="inline-flex items-center gap-1 text-xs text-emerald-600 dark:text-emerald-400 font-medium">
                                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                                  {lead.status === "won" ? "Installed" : "Awaiting completion"}
                                </span>
                              ) : (
                                <span className="text-xs text-muted-foreground">—</span>
                              )}
                            </TableCell>
                            <TableCell
                              className="mobile-lead-detail text-muted-foreground text-xs"
                              onClick={
                                lead.assigned_to ? (event) => event.stopPropagation() : undefined
                              }
                            >
                              <LeadOwnerAvatar members={members} ownerId={lead.assigned_to} />
                            </TableCell>

                            <TableCell className="mobile-lead-detail text-right text-muted-foreground text-xs">
                              {formatDate(lead.created_at)}
                            </TableCell>
                          </TableRow>
                        );
                      })}
                    </TableBody>
                  </Table>
                </div>

                <div className="flex items-center justify-between">
                  <p className="text-sm text-muted-foreground">
                    Page {page} of {pageCount}
                  </p>
                  <div className="flex gap-2">
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={page <= 1}
                      onClick={() => setPage(page - 1)}
                    >
                      Previous
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={page >= pageCount}
                      onClick={() => setPage(page + 1)}
                    >
                      Next
                    </Button>
                  </div>
                </div>
              </>
            )}
          </div>
        </>
      )}
    </>
  );
}
