import { BulkActions } from "@/components/app/bulk-actions";
import { ContextualHelp } from "@/components/app/contextual-help";
import { ArchivedLeads } from "@/components/app/archived-leads";
import { ProfileAvatar } from "@/components/app/profile-avatar";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { Inbox, Clock, AlertTriangle, CheckCircle2 } from "lucide-react";

import { listLeads } from "@/lib/leads.functions";
import { useInboxCount } from "@/components/app/use-inbox-count";
import { countLabel } from "@/lib/count-label";
import { LEADS_PAGE_SIZE, type LeadStatus } from "@/lib/schemas";
import {
  DEFAULT_INSTALLATION_STAGES,
  DEFAULT_WORKFLOW_CONFIG,
  WORKFLOW_TYPES,
  workflowOptions,
  WORKFLOW_LABELS,
  stagesForWorkflow,
  getDeadlineRowClasses,
} from "@/lib/workflow";
import { cn } from "@/lib/utils";
import { useWorkspace, PageHeader, EmptyState, ListSkeleton } from "@/components/app/workspace";
import {
  LeadOwnerAvatar,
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

function LeadsPage() {
  const { activeOrg, session, hasPermission } = useWorkspace();
  const fetchLeads = useServerFn(listLeads);
  const navigate = useNavigate();
  const { data: members } = useOrgMembers(activeOrg.org_id);

  const [archived, setArchived] = useState(false);
  const [selection, setSelection] = useState<{ key: string; ids: string[] }>({ key: "", ids: [] });
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState<LeadStatus | "all">("all");
  const [installationStage, setInstallationStage] = useState<string>("all");
  const [owner, setOwner] = useState<string>("all");
  const [sort, setSort] = useState<"priority" | "newest">("priority");

  const { data, isLoading, error, refetch } = useQuery({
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

  return (
    <>
      <PageHeader
        title="Leads"
        description={
          data ? `${total} ${countLabel(total, "lead")} in ${activeOrg.name}` : activeOrg.name
        }
        action={
          <div className="flex flex-wrap gap-2">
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
            <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:gap-3">
              <Input
                aria-label="Search leads"
                placeholder="Search name, email or phone"
                className="col-span-2 w-full sm:max-w-xs"
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(1);
                }}
              />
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
                  {(["qualified", "quoted", "won", "lost"] as const).map((value) => (
                    <SelectItem key={value} value={value} className="capitalize">
                      {value}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Select
                value={installationStage}
                onValueChange={(v) => {
                  setInstallationStage(v);
                  setPage(1);
                }}
              >
                <SelectTrigger className="w-full sm:w-56" aria-label="Installation stage">
                  <SelectValue placeholder="Installation Stage" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All installation stages</SelectItem>
                  <SelectItem value="unassigned">Workflow assignment required</SelectItem>
                  {workflowOptions(workflowConfig).flatMap(({ id: type, name }) =>
                    stagesForWorkflow(workflowConfig, type).map((stage) => (
                      <SelectItem key={type + ":" + stage.id} value={type + ":" + stage.id}>
                        {name} · {stage.name}
                      </SelectItem>
                    )),
                  )}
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

            {isLoading && !data ? (
              <ListSkeleton message="Loading leads pipeline..." />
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
                      setStatus("all");
                      setInstallationStage("all");
                      setOwner("all");
                      setPage(1);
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
                  <Table mobileLayout="cards">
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
                            ? getDeadlineRowClasses("normal")
                            : deadline?.rowClass ||
                              (deadline
                                ? getDeadlineRowClasses(deadline.severity)
                                : "hover:bg-muted/40 transition-colors");

                        return (
                          <TableRow
                            key={lead.id}
                            className={cn("cursor-pointer", rowHighlightClass)}
                            onClick={() =>
                              navigate({ to: "/leads/$leadId", params: { leadId: lead.id } })
                            }
                          >
                            {hasPermission("leads.delete") && (
                              <TableCell onClick={(e) => e.stopPropagation()}>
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
                              </TableCell>
                            )}
                            <TableCell className="font-medium">
                              <Link
                                to="/leads/$leadId"
                                params={{ leadId: lead.id }}
                                className="block max-w-60 break-words hover:underline"
                              >
                                {lead.name}
                              </Link>
                              <p className="mt-1 text-[11px] font-normal text-muted-foreground">
                                {lead.workflow_type
                                  ? (workflowOptions(workflowConfig).find(
                                      (o) => o.id === lead.workflow_type,
                                    )?.name ?? "Workflow")
                                  : "Workflow assignment required"}
                              </p>
                              {lead.address ? (
                                <p className="max-w-60 break-words text-[11px] text-muted-foreground">
                                  {lead.address}
                                </p>
                              ) : null}
                            </TableCell>
                            <TableCell className="text-muted-foreground text-xs">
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
                            <TableCell>
                              <StatusBadge
                                status={lead.status}
                                customColor={lead.status_color}
                                leadStatuses={leadStatuses}
                              />
                            </TableCell>
                            <TableCell>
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
                            <TableCell>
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
                              className="text-muted-foreground text-xs"
                              onClick={
                                lead.assigned_to ? (event) => event.stopPropagation() : undefined
                              }
                            >
                              <LeadOwnerAvatar members={members} ownerId={lead.assigned_to} />
                            </TableCell>

                            <TableCell className="text-right text-muted-foreground text-xs">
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
                      onClick={() => setPage((p) => p - 1)}
                    >
                      Previous
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={page >= pageCount}
                      onClick={() => setPage((p) => p + 1)}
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
