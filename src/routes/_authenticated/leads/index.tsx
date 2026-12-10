import { BulkActions } from "@/components/app/bulk-actions";
import { ContextualHelp } from "@/components/app/contextual-help";
import { ArchivedLeads } from "@/components/app/archived-leads";
import { ProfileAvatar } from "@/components/app/profile-avatar";
import { useLeadListMemory } from "@/components/app/lead-list-memory";
import {
  MobileFilterChips,
  MobileFilterSelect,
  MobileListFilters,
  MobileListMore,
} from "@/components/app/mobile-list-controls";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useState } from "react";
import { Inbox, Clock, AlertTriangle, CheckCircle2 } from "lucide-react";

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
import { useWorkspace, PageHeader, EmptyState, ListSkeleton } from "@/components/app/workspace";
import {
  LeadOwnerAvatar,
  memberName,
  NewLeadDialog,
  StatusBadge,
  useOrgMembers,
} from "@/components/app/leads-ui";
import { ExportLeadsButton, ImportLeadsDialog } from "@/components/app/lead-csv";
import { userErrorMessage } from "@/lib/user-error";
import { formatCurrency, formatDate } from "@/lib/active-org";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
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
  const setStatus = (status: LeadStatus | "all") => setFilters((previous) => ({ ...previous, status }));
  const setOwner = (owner: string) => setFilters((previous) => ({ ...previous, owner }));
  const setSort = (sort: "priority" | "newest") => setFilters((previous) => ({ ...previous, sort }));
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
    }).finally(() => setStageChange((pending) => pending === change ? undefined : pending));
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
      : (stageOptions.find(({ value }) => value === installationStage)?.label ?? "Installation stage");
  const ownerMember = members?.find(({ user_id }) => user_id === owner);
  const ownerLabel =
    owner === session.userId
      ? "My leads"
      : owner === "unassigned"
        ? "Unassigned"
        : (ownerMember?.full_name ?? ownerMember?.email ?? "Selected owner");
  const chips = [
    ...(status !== "all" ? [{
      id: "status",
      label: status.charAt(0).toUpperCase() + status.slice(1),
      remove: () => applyLeadFilters({ ...appliedFilters, status: "all" }),
    }] : []),
    ...(installationStage !== "all" ? [{
      id: "stage",
      label: stageLabel,
      remove: () => applyLeadFilters({ ...appliedFilters, installationStage: "all" }),
    }] : []),
    ...(owner !== "all" ? [{
      id: "owner",
      label: ownerLabel,
      remove: () => applyLeadFilters({ ...appliedFilters, owner: "all" }),
    }] : []),
    ...(sort === "newest" ? [{
      id: "sort",
      label: "Newest first",
      remove: () => applyLeadFilters({ ...appliedFilters, sort: "priority" }),
    }] : []),
  ];
  const csvActions = (
    <>
      <ExportLeadsButton
        orgId={activeOrg.org_id}
        filters={{
          ...(search ? { search } : {}),
          ...(status !== "all" ? { status } : {}),
          ...(installationStage !== "all" ? { installationStage } : {}),
          ...(owner !== "all" ? { owner } : {}),
        }}
      />
      {hasPermission("leads.create") && (
        <ImportLeadsDialog orgId={activeOrg.org_id} buttonLabel="Import Leads" />
      )}
    </>
  );

  return (
    <>
      <PageHeader
        title="Leads"
        description={
          data ? `${total} ${countLabel(total, "lead")} in ${activeOrg.name}` : activeOrg.name
        }
        action={
          <div className="flex flex-wrap gap-2">
            <div className="hidden flex-wrap gap-2 sm:flex">{csvActions}</div>
            <MobileListMore label="More Leads actions">{csvActions}</MobileListMore>
            <NewLeadDialog orgId={activeOrg.org_id} />
          </div>
        }
      />

      {hasPermission("leads.delete") && (
        <div className="flex gap-2 px-4 pt-3 md:px-8" role="group" aria-label="Lead archive view">
          <Button
            variant={!archived ? "default" : "outline"}
            size="sm"
            onClick={() => {
              setArchived(false);
              setSelected([]);
            }}
          >
            Active leads
          </Button>
          <Button
            variant={archived ? "default" : "outline"}
            size="sm"
            onClick={() => {
              setArchived(true);
              setSelected([]);
            }}
          >
            Archived leads
          </Button>
        </div>
      )}
      {archived ? (
        <ArchivedLeads orgId={activeOrg.org_id} />
      ) : (
        <>
          {pendingInboxCount > 0 && (
            <div className="mx-4 md:mx-8 mt-4 rounded-xl border border-amber-500/20 bg-amber-500/10 p-3.5 text-xs text-amber-900 dark:text-amber-200 flex flex-wrap items-center justify-between gap-3 shadow-xs">
              <div className="flex items-center gap-2.5">
                <Inbox className="h-4 w-4 text-amber-600 shrink-0" />
                <span>
                  <strong>{pendingInboxCount}</strong> incoming{" "}
                  {countLabel(pendingInboxCount, "pre-lead")} waiting in <strong>Pre-Leads</strong>{" "}
                  for review & qualification.
                </span>
              </div>
              <Button
                asChild
                size="sm"
                variant="outline"
                className="h-7 text-xs font-semibold bg-white/70 border-amber-500/30 text-amber-950 hover:bg-white"
              >
                <Link to="/inbox">Open Pre-Leads &rarr;</Link>
              </Button>
            </div>
          )}

          <BulkActions
            orgId={activeOrg.org_id}
            targets={selected.map((id) => ({ kind: "lead", id }))}
            actions={["archive"]}
            onDone={() => setSelected([])}
          />
          <div className="space-y-4 p-4 pb-20 md:p-8">
            <div className="flex items-center gap-2 sm:flex-wrap sm:gap-3">
              <Input
                aria-label="Search leads"
                placeholder="Search name, email or phone"
                className="min-h-11 min-w-0 flex-1 sm:min-h-0 sm:min-w-56 sm:max-w-xs"
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(1);
                }}
              />
              <MobileListFilters
                title="Filter leads"
                value={appliedFilters}
                defaults={defaultLeadFilters}
                chips={chips}
                onApply={applyLeadFilters}
              >
                {(draft, update) => (
                  <>
                    <MobileFilterSelect
                      label="Sales status"
                      value={draft.status}
                      onChange={(status) => update({ ...draft, status: status as LeadStatus | "all" })}
                    >
                      <option value="all">All statuses</option>
                      {filterStatuses.map((value) => (
                        <option key={value} value={value}>
                          {value.charAt(0).toUpperCase() + value.slice(1)}
                        </option>
                      ))}
                    </MobileFilterSelect>
                    <MobileFilterSelect
                      label="Installation stage"
                      value={draft.installationStage}
                      onChange={(installationStage) => update({ ...draft, installationStage })}
                    >
                      <option value="all">All installation stages</option>
                      <option value="unassigned">Workflow assignment required</option>
                      {draft.installationStage !== "all" && draft.installationStage !== "unassigned" &&
                        !stageOptions.some(({ value }) => value === draft.installationStage) && (
                          <option value={draft.installationStage}>Selected installation stage</option>
                        )}
                      {stageOptions.map(({ value, label }) => (
                        <option key={value} value={value}>{label}</option>
                      ))}
                    </MobileFilterSelect>
                    <MobileFilterSelect
                      label="Owner"
                      value={draft.owner}
                      onChange={(owner) => update({ ...draft, owner })}
                    >
                      <option value="all">All owners</option>
                      <option value={session.userId}>My leads</option>
                      <option value="unassigned">Unassigned</option>
                      {draft.owner !== "all" && draft.owner !== session.userId && draft.owner !== "unassigned" &&
                        !members?.some(({ user_id }) => user_id === draft.owner) && (
                          <option value={draft.owner}>Selected owner</option>
                        )}
                      {(members ?? [])
                        .filter(({ user_id }) => user_id !== session.userId)
                        .map(({ user_id, full_name, email }) => (
                          <option key={user_id} value={user_id}>{full_name ?? email}</option>
                        ))}
                    </MobileFilterSelect>
                    <MobileFilterSelect
                      label="Sort"
                      value={draft.sort}
                      onChange={(sort) => update({ ...draft, sort: sort === "newest" ? "newest" : "priority" })}
                    >
                      <option value="priority">Action needed first</option>
                      <option value="newest">Newest first</option>
                    </MobileFilterSelect>
                  </>
                )}
              </MobileListFilters>
              <div className="hidden flex-wrap gap-3 sm:flex">
                <Select
                  value={status}
                  onValueChange={(v) => {
                    setStatus(v as LeadStatus | "all");
                    setPage(1);
                  }}
                >
                  <SelectTrigger className="w-full sm:w-44">
                    <SelectValue placeholder="Status" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All statuses</SelectItem>
                    {filterStatuses.map((value) => (
                      <SelectItem key={value} value={value} className="capitalize">
                        {value}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Select value={installationStage} onValueChange={(stage) => applyLeadFilters({ ...appliedFilters, installationStage: stage })}>
                  <SelectTrigger className="w-full sm:w-56" aria-label="Installation stage">
                    <SelectValue placeholder="Installation Stage" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All installation stages</SelectItem>
                    <SelectItem value="unassigned">Workflow assignment required</SelectItem>
                    {installationStage !== "all" &&
                      installationStage !== "unassigned" &&
                      !stageOptions.some(({ value }) => value === installationStage) && (
                        <SelectItem value={installationStage}>Selected installation stage</SelectItem>
                      )}
                    {stageOptions.map(({ value, label }) => (
                      <SelectItem key={value} value={value}>
                        {label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Select
                  value={owner}
                  onValueChange={(v) => {
                    setOwner(v);
                    setPage(1);
                  }}
                >
                  <SelectTrigger className="w-full sm:w-44">
                    <SelectValue placeholder="Owner" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All owners</SelectItem>
                    <SelectItem value={session.userId}>My leads</SelectItem>
                    <SelectItem value="unassigned">Unassigned</SelectItem>
                    {(members ?? [])
                      .filter((m) => m.user_id !== session.userId)
                      .map((m) => (
                        <SelectItem key={m.user_id} value={m.user_id}>
                          <span className="inline-flex items-center gap-2">
                            <ProfileAvatar
                              name={m.full_name ?? m.email}
                              path={m.avatar_path}
                              className="size-5 text-xs"
                            />
                            {m.full_name ?? m.email}
                          </span>
                        </SelectItem>
                      ))}
                  </SelectContent>
                </Select>
                <div className="col-span-2 flex items-center gap-1">
                  <Select
                    value={sort}
                    onValueChange={(value) => {
                      setSort(value === "newest" ? "newest" : "priority");
                      setPage(1);
                    }}
                  >
                    <SelectTrigger className="min-w-0 flex-1 sm:w-44" aria-label="Sort Leads">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="priority">Action needed first</SelectItem>
                      <SelectItem value="newest">Newest first</SelectItem>
                    </SelectContent>
                  </Select>
                  <ContextualHelp
                    label="Lead sort order"
                    description="Action needed first puts overdue leads and those nearing their stage deadline at the top. Newest first sorts by when the lead was created."
                  />
                </div>
              </div>
            </div>
            <MobileFilterChips chips={chips} />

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
                <div className="overflow-hidden rounded-lg border border-border bg-card">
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
                            data-crm-list-row={lead.id}
                            className={cn("cursor-pointer", rowHighlightClass)}
                            onClick={(event) => {
                              if ((event.target as Element).closest("a, button, input, select")) return;
                              markRow(lead.id);
                              void navigate({
                                to: "/leads/$leadId",
                                params: { leadId: lead.id },
                                state: detailState,
                              });
                            }}
                          >
                            {hasPermission("leads.delete") && (
                              <TableCell className="mobile-lead-select" onClick={(e) => e.stopPropagation()}>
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
                                <span className="min-w-0">{lead.name}</span>
                                <span aria-hidden="true" className="text-muted-foreground sm:hidden">›</span>
                              </Link>
                              <div className="space-y-1 sm:hidden">
                                <div className="flex flex-wrap items-center gap-2">
                                  <StatusBadge status={lead.status} customColor={lead.status_color} leadStatuses={leadStatuses} />
                                  <span className="break-all text-xs font-normal text-muted-foreground">
                                    {lead.assigned_to === session.userId
                                      ? "You"
                                      : lead.assigned_to && !members
                                        ? "Team member"
                                        : (memberName(members, lead.assigned_to) ?? "Unassigned")}
                                  </span>
                                </div>
                                <p className="text-xs font-normal text-muted-foreground">
                                  {lead.workflow_type
                                    ? [stageObj?.name, workflowOptions(workflowConfig).find(({ id }) => id === lead.workflow_type)?.name].filter(Boolean).join(" · ")
                                    : "Workflow assignment required"}
                                  {deadline && (deadline.isOverdue || deadline.severity === "warning") &&
                                    lead.status !== "lost" && lead.status !== "won" && (
                                    <span className={cn("ml-2 font-semibold", deadline.textClass)}>{deadline.label}</span>
                                  )}
                                </p>
                              </div>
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
