import { preLeadEstimateGenerationEnabled } from "@/lib/prelead-estimates";
import { userErrorMessage } from "@/lib/user-error";
import { PendingLabel, PreLeadLoading } from "@/components/app/prelead-feedback";
import {
  DEFAULT_TOWN_ID,
  INITIAL_PARCEL_BOUNDS,
  loadMapboxMap,
  loadMapCanvas,
  mapboxToken,
  municipalityOptions,
  nearbyParcelOptions,
} from "@/components/app/property-explorer/startup";
import { getParcelMunicipalities, queryParcels } from "@/lib/parcels.functions";
import {
  SalesPerformance,
  AssignHouseholds,
  AssignedHouseholds,
} from "@/components/app/household-sales";
import { getLeadConversionPreview } from "@/lib/leads.functions";
import { assignmentNavigationSchema, type AssignmentNavigation } from "@/lib/assignment-navigation";
import { createFileRoute, Link } from "@tanstack/react-router";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import {
  Inbox as InboxIcon,
  ChevronDown,
  CheckCircle2,
  XCircle,
  Clock,
  Mail,
  Phone,
  MapPin,
  ClipboardList,
  Flame,
  Search,
  UserCheck,
  Building,
  Calculator,
  Map,
  Globe,
} from "lucide-react";

import { PropertyEvaluationList } from "@/components/app/property-evaluation-list";
import { ArchivedLeads } from "@/components/app/archived-leads";
import { BulkActions } from "@/components/app/bulk-actions";
import {
  listLeads,
  qualifyWebsiteLead,
  rejectWebsiteLead,
  type Lead,
} from "@/lib/leads.functions";
import { getActiveEvaluationCount } from "@/lib/property-evaluation.functions";
import { useInboxCount } from "@/components/app/use-inbox-count";
import {
  WORKFLOW_TYPES,
  workflowOptions,
  WORKFLOW_LABELS,
  type WorkflowType,
  stagesForWorkflow,
  DEFAULT_WORKFLOW_CONFIG,
} from "@/lib/workflow";
import { countLabel } from "@/lib/count-label";
import { LEADS_PAGE_SIZE } from "@/lib/schemas";
import {
  useWorkspace,
  EmptyState,
  ListSkeleton,
  StickyPageHeader,
} from "@/components/app/workspace";
import { LeadOwnerAvatar, useOrgMembers, StatusBadge } from "@/components/app/leads-ui";
import { ImportLeadsDialog, ExportLeadsButton } from "@/components/app/lead-csv";
import { formatDate } from "@/lib/active-org";
import { cn } from "@/lib/utils";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Popover, PopoverClose, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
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
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Badge } from "@/components/ui/badge";

export const Route = createFileRoute("/_authenticated/inbox")({
  head: () => ({
    meta: [
      { title: "Pre-Leads — ZeroGrid CRM" },
      {
        name: "description",
        content: "Review, qualify, import and triage incoming website inquiries and pre-leads.",
      },
      { property: "og:title", content: "Pre-Leads — ZeroGrid CRM" },
      {
        property: "og:description",
        content: "Review, qualify, import and triage incoming website inquiries and pre-leads.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  validateSearch: (
    search: Record<string, unknown>,
  ): {
    view?: "properties" | "inquiries" | "evaluations" | "assigned" | "performance";
    record?: string;
    owner?: string;
    householdSearch?: string;
    householdStatus?: NonNullable<AssignmentNavigation["status"]>;
  } => {
    const view = search["view"];
    const record = search["record"];
    const filter = assignmentNavigationSchema.safeParse({
      owner: "mine",
      search: search["householdSearch"],
      status: search["householdStatus"],
    });
    return {
      ...(typeof search["owner"] === "string" &&
      /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(search["owner"])
        ? { owner: search["owner"] }
        : {}),
      ...(view === "properties" ||
      view === "inquiries" ||
      view === "evaluations" ||
      view === "assigned" ||
      view === "performance"
        ? { view }
        : {}),
      ...(typeof record === "string" && /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(record)
        ? { record }
        : {}),
      ...(filter.success && filter.data.search ? { householdSearch: filter.data.search } : {}),
      ...(filter.success && filter.data.status ? { householdStatus: filter.data.status } : {}),
    };
  },
  component: PreLeadsPage,
});

type InboxTab = "pending" | "archived" | "all";

const PropertyExplorer = lazy(() => import("@/components/app/property-explorer"));

function PreLeadsPage() {
  const { activeOrg, hasPermission, isAdmin } = useWorkspace();
  const {
    view = isAdmin || activeOrg.custom_role === "manager" ? "properties" : "assigned",
    record,
    owner,
    householdSearch,
    householdStatus,
  } = Route.useSearch();
  const management = isAdmin || activeOrg.custom_role === "manager";
  const canView = hasPermission("inbox.view");
  const canViewEvaluations = hasPermission("proposals.view");
  const orgId = activeOrg.org_id;
  const navigationRef = useRef<HTMLElement>(null);
  const queryClient = useQueryClient();
  const readMunicipality = useServerFn(getParcelMunicipalities);
  const readNearbyParcels = useServerFn(queryParcels);
  const loadEvaluations = useServerFn(getActiveEvaluationCount);
  const inquiries = useInboxCount(orgId, canView, true);
  const evaluations = useQuery({
    queryKey: ["property-evaluations", orgId, "active-count"],
    queryFn: () => loadEvaluations({ data: { orgId } }),
    enabled: canView && canViewEvaluations,
    refetchInterval: 30_000,
    retry: false,
  });
  useEffect(() => {
    if (!canView || view !== "properties") return;
    void (mapboxToken ? loadMapboxMap() : loadMapCanvas()).catch(() => {});
    void queryClient.prefetchQuery(municipalityOptions(readMunicipality, orgId, DEFAULT_TOWN_ID));
    if (!mapboxToken)
      void queryClient.prefetchQuery(
        nearbyParcelOptions(readNearbyParcels, orgId, DEFAULT_TOWN_ID, INITIAL_PARCEL_BOUNDS),
      );
  }, [canView, orgId, queryClient, readMunicipality, readNearbyParcels, view]);
  useEffect(() => {
    const navigation = navigationRef.current;
    const active = navigation?.querySelector('[aria-current="page"]');
    if (!navigation || !active || navigation.scrollWidth <= navigation.clientWidth) return;
    const bounds = navigation.getBoundingClientRect();
    const tab = active.getBoundingClientRect();
    if (tab.right > bounds.right) navigation.scrollLeft += Math.ceil(tab.right - bounds.right);
    else if (tab.left < bounds.left) navigation.scrollLeft -= Math.ceil(bounds.left - tab.left);
  }, [view, orgId, canView, canViewEvaluations, inquiries.isPending, evaluations.isPending]);
  if (!canView)
    return (
      <p className="p-8 text-sm text-muted-foreground">
        You do not have permission to view Pre-Leads.
      </p>
    );
  const renderNavigationLinks = (presentation: PreLeadsNavPresentation) => (
    <>
      {!management && (
        <PreLeadsNavLink
          presentation={presentation}
          view="assigned"
          current={view}
          label="My households"
          icon={UserCheck}
        />
      )}
      <PreLeadsNavLink
        presentation={presentation}
        view="properties"
        current={view}
        label="Property explorer"
        icon={Map}
      />
      <PreLeadsNavLink
        presentation={presentation}
        view="inquiries"
        current={view}
        label="Incoming inquiries"
        icon={InboxIcon}
        count={inquiries.data?.count}
        countLabel="Awaiting review"
      />
      {management && (
        <PreLeadsNavLink
          presentation={presentation}
          view="assigned"
          current={view}
          label="Households"
          icon={UserCheck}
        />
      )}
      {canViewEvaluations && (
        <PreLeadsNavLink
          presentation={presentation}
          view="evaluations"
          current={view}
          label="Estimates"
          icon={ClipboardList}
          count={evaluations.data?.count}
          countLabel="Active estimates"
        />
      )}
      {management && (
        <PreLeadsNavLink
          presentation={presentation}
          view="performance"
          current={view}
          label="Performance"
          icon={ClipboardList}
        />
      )}
    </>
  );
  const mapNavigation = view === "properties" && (
    <>
      <nav
        className="hidden shrink-0 items-center gap-1 overflow-x-auto border-b bg-card px-3 py-1 @min-[48rem]:flex"
        aria-label="Pre-Leads workspace"
      >
        {renderNavigationLinks("map")}
      </nav>
      <div className="shrink-0 border-b bg-card px-3 @min-[48rem]:hidden">
        <Popover>
          <PopoverTrigger asChild>
            <Button
              variant="ghost"
              className="min-h-11 gap-1.5 px-2.5"
            >
              Property explorer <ChevronDown className="size-3.5" aria-hidden="true" />
            </Button>
          </PopoverTrigger>
          <PopoverContent
            align="start"
            className="rounded-xl p-1"
            aria-label="Pre-Leads navigation"
          >
            <nav className="grid gap-0.5" aria-label="Pre-Leads workspace">
              {renderNavigationLinks("menu")}
            </nav>
          </PopoverContent>
        </Popover>
      </div>
    </>
  );
  return (
    <div className={view === "properties" ? "flex h-full min-h-[26rem] flex-col" : ""}>
      {view === "properties" ? (
        <h1 className="sr-only">Pre-Leads</h1>
      ) : (
        <StickyPageHeader className="shrink-0 px-3 pt-3 md:px-5">
          <h1 className="text-xl font-semibold tracking-tight">Pre-Leads</h1>
          <p className="mt-1 text-xs text-muted-foreground">
            {view === "inquiries"
              ? "Review and assign incoming requests."
              : view === "assigned"
                ? management
                  ? "Review the households your team is working on."
                  : "Follow up with the households assigned to you."
                : view === "evaluations"
                  ? "Reopen or manage saved property estimates."
                  : "Review your team’s household outreach."}
          </p>
          <nav
            ref={navigationRef}
            className="mt-2 flex gap-x-2 border-b border-border max-sm:overflow-x-auto sm:flex-wrap sm:gap-x-5"
            aria-label="Pre-Leads workspace"
          >
            {renderNavigationLinks("tabs")}
          </nav>
        </StickyPageHeader>
      )}
      {view === "performance" ? (
        <div className="p-4 md:p-5">
          <SalesPerformance full />
        </div>
      ) : view === "assigned" ? (
        <AssignedHouseholds
          key={`${orgId}:${owner ?? "all"}:${householdSearch ?? ""}:${householdStatus ?? ""}`}
          initialOwner={owner}
          initialSearch={householdSearch}
          initialStatus={householdStatus}
        />
      ) : view === "properties" ? (
        <Suspense
          fallback={
            <div className="@container flex min-h-0 flex-1 flex-col bg-muted">
              {mapNavigation}
              <div className="grid flex-1 place-items-center p-4">
                <PreLeadLoading title="Loading Property Explorer…" />
              </div>
            </div>
          }
        >
          <PropertyExplorer key={activeOrg.org_id} navigation={mapNavigation} />
        </Suspense>
      ) : view === "evaluations" ? (
        hasPermission("proposals.view") && (
          <PropertyEvaluationList key={activeOrg.org_id} orgId={activeOrg.org_id} />
        )
      ) : (
        <InboxPage key={record ?? "all"} initialRecord={record} />
      )}
    </div>
  );
}

type PreLeadsNavPresentation = "tabs" | "map" | "menu";

function PreLeadsNavLink({
  presentation,
  view,
  current,
  label,
  icon: Icon,
  count,
  countLabel: meaning,
}: {
  presentation: PreLeadsNavPresentation;
  view: "properties" | "inquiries" | "evaluations" | "assigned" | "performance";
  current: "properties" | "inquiries" | "evaluations" | "assigned" | "performance";
  label: string;
  icon: typeof Map;
  count?: number | null | undefined;
  countLabel?: string;
}) {
  const link = (
    <Link
      to="/inbox"
      search={{ view }}
      aria-current={view === current ? "page" : undefined}
      className={cn(
        "inline-flex min-h-11 shrink-0 items-center gap-1.5 whitespace-nowrap text-xs font-medium focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring",
        presentation === "tabs"
          ? cn(
              "border-b-2 px-1.5 sm:gap-2 sm:px-2 sm:text-sm",
              view === current
                ? "border-brand text-foreground"
                : "border-transparent text-muted-foreground hover:text-foreground",
            )
          : cn(
              "rounded-lg px-2.5",
              presentation === "menu" && "w-full gap-2 px-3 text-sm",
              view === current ? "bg-brand-soft font-semibold text-foreground" : "hover:bg-muted",
            ),
      )}
    >
      <Icon
        className={cn("size-4 shrink-0", presentation === "tabs" && "hidden sm:block")}
        aria-hidden="true"
      />
      {label}
      {count != null && (
        <span
          title={meaning}
          className={cn(
            "rounded-full px-1.5 py-0.5 text-[11px] tabular-nums",
            count > 0 ? "bg-brand-soft text-brand" : "bg-muted text-muted-foreground",
          )}
        >
          <span className="sr-only">{meaning}: </span>
          {count.toLocaleString()}
        </span>
      )}
    </Link>
  );
  return presentation === "menu" ? <PopoverClose asChild>{link}</PopoverClose> : link;
}

function parseInquiryDetails(notes: string | null) {
  if (!notes) return { tags: [], text: "" };
  const tags: string[] = [];
  const lines = notes.split("\n");
  const remainingLines: string[] = [];

  for (const line of lines) {
    const match = line.match(
      /\[(Inquiry Type|Average Monthly Bill|Property Type|System Interest): ([^\]]+)\]/g,
    );
    if (match) {
      match.forEach((m) => {
        const clean = m.replace(/^\[|\]$/g, "");
        tags.push(clean);
      });
    }
    remainingLines.push(
      line
        .replace(
          /\[(Inquiry Type|Average Monthly Bill|Property Type|System Interest): [^\]]+\]/g,
          "",
        )
        .trim(),
    );
  }

  const text = remainingLines
    .join("\n")
    .replace(/^Client Notes:\s*/, "")
    .trim();
  return { tags, text };
}

function InboxPage({ initialRecord }: { initialRecord: string | undefined }) {
  const { activeOrg, hasPermission } = useWorkspace();
  const queryClient = useQueryClient();
  const fetchLeads = useServerFn(listLeads);
  const qualify = useServerFn(qualifyWebsiteLead);
  const reject = useServerFn(rejectWebsiteLead);
  const { data: members } = useOrgMembers(activeOrg.org_id);

  const [tab, setTab] = useState<InboxTab>(initialRecord ? "all" : "pending");
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState<string[]>([]);
  const [showDeleted, setShowDeleted] = useState(false);
  const canDelete = hasPermission("inbox.view") && hasPermission("leads.delete");

  // Dialog states
  const [qualifyLead, setQualifyLead] = useState<Lead | null>(null);
  const [workflowType, setWorkflowType] = useState<WorkflowType | "">("general_rebates");
  const readConversionPreview = useServerFn(getLeadConversionPreview);
  const conversionPreview = useQuery({
    queryKey: ["lead-conversion-preview", activeOrg.org_id, qualifyLead?.id],
    queryFn: () =>
      readConversionPreview({ data: { orgId: activeOrg.org_id, leadId: qualifyLead!.id } }),
    enabled: Boolean(qualifyLead),
  });
  const [qualifyNote, setQualifyNote] = useState<string>("");

  const [rejectLead, setRejectLead] = useState<Lead | null>(null);
  const [rejectReason, setRejectReason] = useState<string>("Spam / Unqualified");

  const { data, isLoading, isError, isFetching, isPlaceholderData, fetchStatus, refetch } =
    useQuery({
      queryKey: ["inbox-leads", activeOrg.org_id, tab, page, search, initialRecord],
      queryFn: () =>
        fetchLeads({
          data: {
            orgId: activeOrg.org_id,
            page,
            mode: "inbox",
            inboxTab: tab,
            ...(initialRecord ? { record: initialRecord } : {}),
            ...(search ? { search } : {}),
          },
        }),
      staleTime: 60_000,
      placeholderData: keepPreviousData,
      enabled: !(canDelete && showDeleted),
    });

  const qualifyMutation = useMutation({
    mutationFn: () =>
      qualify({
        data: {
          orgId: activeOrg.org_id,
          leadId: qualifyLead!.id,
          workflowType: workflowType as WorkflowType,
          notes: qualifyNote.trim() || undefined,
        },
      }),
    onSuccess: () => {
      toast.success("Inquiry qualified and moved to main pipeline!");
      setQualifyLead(null);
      setQualifyNote("");
      queryClient.invalidateQueries();
    },
    onError: (err) => {
      toast.error(
        userErrorMessage(err, "We couldn’t qualify the inquiry. Review the details and try again."),
      );
    },
  });

  const rejectMutation = useMutation({
    mutationFn: () =>
      reject({
        data: {
          orgId: activeOrg.org_id,
          leadId: rejectLead!.id,
          reason: rejectReason.trim() || "Rejected from Inbox",
        },
      }),
    onSuccess: () => {
      toast.success("Inquiry archived.");
      setRejectLead(null);
      queryClient.invalidateQueries();
    },
    onError: (err) => {
      toast.error(userErrorMessage(err, "We couldn’t archive the inquiry. Try again."));
    },
  });

  const total = data?.total ?? 0;
  const pageCount = Math.max(1, Math.ceil(total / LEADS_PAGE_SIZE));
  const visibleIds = isPlaceholderData || isError ? [] : (data?.leads.map(({ id }) => id) ?? []);
  const selectedIds = visibleIds.filter((id) => selected.includes(id));
  const selectAll = visibleIds.length > 0 && selectedIds.length === visibleIds.length;

  useEffect(() => {
    if (data && !isPlaceholderData && page > pageCount) {
      setSelected([]);
      setPage(pageCount);
    }
  }, [data, isPlaceholderData, page, pageCount]);

  if (canDelete && showDeleted)
    return (
      <div className="mx-auto max-w-7xl px-3 pt-4 md:px-5">
        <Button size="sm" variant="outline" onClick={() => setShowDeleted(false)}>
          Back to incoming inquiries
        </Button>
        <ArchivedLeads orgId={activeOrg.org_id} preleads />
      </div>
    );

  return (
    <>
      <section className="mx-auto max-w-7xl space-y-4 px-3 pb-8 pt-4 md:px-5">
        <header className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-lg font-semibold">Incoming inquiries</h2>
          <div className="flex flex-wrap gap-2">
            {canDelete && (
              <Button
                size="sm"
                variant="outline"
                onClick={() => {
                  setSelected([]);
                  setShowDeleted(true);
                }}
              >
                Deleted inquiries
              </Button>
            )}
            <ExportLeadsButton
              orgId={activeOrg.org_id}
              buttonLabel="Export Pre-Leads"
              filters={{
                mode: "inbox",
                inboxTab: tab,
                ...(search ? { search } : {}),
              }}
            />
            {hasPermission("leads.create") && (
              <ImportLeadsDialog
                orgId={activeOrg.org_id}
                buttonLabel="Import Pre-Leads"
                title="Import Pre-Leads from CSV"
                defaultSource="pre-lead"
              />
            )}
          </div>
        </header>
        {initialRecord && (
          <Button size="sm" variant="outline" asChild>
            <Link to="/inbox" search={{ view: "inquiries" }}>
              Back to all inquiries
            </Link>
          </Button>
        )}
        {/* Navigation Tabs */}
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-card p-2">
          <div
            className="flex flex-wrap items-center gap-1"
            role="group"
            aria-label="Filter inquiries by status"
          >
            {[
              { id: "pending", label: "Needs Review" },
              { id: "archived", label: "Archived / Unqualified" },
              { id: "all", label: "All Pre-Leads" },
            ].map((t) => {
              const isActive = tab === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  aria-pressed={isActive}
                  onClick={() => {
                    setTab(t.id as InboxTab);
                    setPage(1);
                    setSelected([]);
                  }}
                  className={`inline-flex min-h-9 items-center gap-2 rounded-md px-2.5 py-2 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-ring ${
                    isActive
                      ? "bg-sidebar text-white shadow-xs font-semibold"
                      : "bg-muted text-muted-foreground hover:bg-muted/80 hover:text-foreground"
                  }`}
                >
                  {t.id === "pending" && <InboxIcon className="h-3.5 w-3.5" />}
                  <span>{t.label}</span>
                  {isActive && total > 0 && (
                    <Badge
                      variant="outline"
                      className="h-4.5 px-1.5 text-[10px] bg-white/20 text-white border-transparent"
                    >
                      {total}
                    </Badge>
                  )}
                </button>
              );
            })}
          </div>

          {/* Search box */}
          <div className="relative w-full sm:w-64">
            <Search className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
            <Input
              placeholder="Name, email or phone"
              aria-label="Search incoming inquiries"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
                setSelected([]);
              }}
              className="h-9 pl-9 text-xs"
            />
          </div>
        </div>

        {/* Content List */}
        {fetchStatus === "paused" && !data ? (
          <PreLeadLoading title="Loading incoming inquiries…" paused />
        ) : isLoading || (isFetching && isError) ? (
          <div className="space-y-3">
            <PreLeadLoading title="Loading incoming inquiries…" compact />
            <ListSkeleton rows={4} />
          </div>
        ) : isError ? (
          <EmptyState
            title="Could not load inquiries"
            description="Try loading the inquiry list again."
            action={
              <Button variant="outline" onClick={() => void refetch()}>
                Retry
              </Button>
            }
          />
        ) : !data ? (
          <ListSkeleton rows={4} />
        ) : data.leads.length === 0 ? (
          <EmptyState
            title={
              search
                ? "No matching inquiries"
                : initialRecord
                  ? "Inquiry unavailable"
                  : tab === "pending"
                    ? "No inquiries awaiting review"
                    : tab === "archived"
                      ? "No archived inquiries"
                      : "No incoming inquiries"
            }
            description={
              search
                ? "Try a different name, email, or phone number."
                : initialRecord
                  ? "This inquiry may have moved to Leads."
                  : "Website submissions and imported records appear in this workspace."
            }
            action={
              search ? (
                <Button
                  variant="outline"
                  onClick={() => {
                    setSearch("");
                    setPage(1);
                  }}
                >
                  Clear search
                </Button>
              ) : undefined
            }
          />
        ) : (
          <div className="space-y-4">
            {canDelete && (
              <>
                <label className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border bg-card px-3 text-sm">
                  <input
                    type="checkbox"
                    className="size-4 accent-primary"
                    checked={selectAll}
                    disabled={!visibleIds.length}
                    ref={(element) => {
                      if (element) element.indeterminate = !selectAll && selectedIds.length > 0;
                    }}
                    onChange={(event) => setSelected(event.target.checked ? visibleIds : [])}
                  />
                  Select this page
                </label>
                <BulkActions
                  orgId={activeOrg.org_id}
                  targets={selectedIds.map((id) => ({ kind: "inquiry", id }))}
                  actions={["archive"]}
                  onDone={() => setSelected([])}
                />
              </>
            )}
            {data.leads.map((lead) => {
              const { tags, text } = parseInquiryDetails(lead.notes);
              const isPending = lead.status !== "lost";
              const isArchived = lead.status === "lost";

              return (
                <div
                  key={lead.id}
                  className="rounded-2xl border border-border bg-card p-5 md:p-6 shadow-xs hover:border-sidebar/40 transition-colors"
                >
                  <div className="flex flex-col lg:flex-row lg:items-start lg:justify-between gap-4">
                    {/* Customer Info & Summary */}
                    <div className="space-y-3 flex-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2.5">
                        {canDelete && (
                          <label className="inline-flex min-h-11 min-w-11 cursor-pointer items-center justify-center rounded-lg border hover:bg-muted">
                            <input
                              type="checkbox"
                              aria-label={`Select inquiry from ${lead.name}`}
                              className="size-4 accent-primary"
                              checked={selectedIds.includes(lead.id)}
                              disabled={isPlaceholderData}
                              onChange={(event) => {
                                const checked = event.target.checked;
                                setSelected((ids) =>
                                  checked ? [...ids, lead.id] : ids.filter((id) => id !== lead.id),
                                );
                              }}
                            />
                          </label>
                        )}
                        <Link
                          to="/leads/$leadId"
                          params={{ leadId: lead.id }}
                          className="font-display font-semibold text-base md:text-lg text-foreground hover:underline"
                        >
                          {lead.name}
                        </Link>

                        <StatusBadge
                          status={lead.status}
                          customColor={lead.status_color}
                          leadStatuses={data?.config?.leadStatuses}
                        />

                        <Badge
                          variant="outline"
                          className={cn(
                            "text-[10px] py-0 border font-medium",
                            lead.source === "website"
                              ? "gap-1 border-primary/20 bg-brand-soft text-primary"
                              : "bg-muted/40 text-muted-foreground",
                          )}
                        >
                          {lead.source === "website" && (
                            <Globe className="size-3" aria-hidden="true" />
                          )}
                          {lead.source === "website"
                            ? "Website Inquiry"
                            : lead.source === "csv-import" ||
                                lead.source === "pre-lead" ||
                                lead.source === "import"
                              ? "Imported Pre-Lead"
                              : (lead.source ?? "Pre-Lead")}
                        </Badge>

                        {lead.lost_reason && (
                          <Badge
                            variant="outline"
                            className="text-destructive border-destructive/30 text-xs"
                          >
                            Reason: {lead.lost_reason}
                          </Badge>
                        )}

                        <span className="text-xs text-muted-foreground ml-auto lg:ml-0 flex items-center gap-1">
                          <Clock className="h-3 w-3" />
                          {formatDate(lead.created_at)}
                        </span>
                      </div>

                      <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                        {lead.assigned_to && <span>Owner</span>}
                        <LeadOwnerAvatar
                          members={members}
                          ownerId={lead.assigned_to}
                          empty="No owner assigned"
                        />
                      </div>

                      {/* Direct Contacts */}
                      <div className="flex flex-wrap items-center gap-4 text-xs text-muted-foreground">
                        {lead.email && (
                          <a
                            href={`mailto:${lead.email}`}
                            className="inline-flex items-center gap-1.5 hover:text-foreground hover:underline"
                          >
                            <Mail className="h-3.5 w-3.5 text-muted-foreground" />
                            {lead.email}
                          </a>
                        )}
                        {lead.phone && (
                          <a
                            href={`tel:${lead.phone}`}
                            className="inline-flex items-center gap-1.5 hover:text-foreground hover:underline"
                          >
                            <Phone className="h-3.5 w-3.5 text-muted-foreground" />
                            {lead.phone}
                          </a>
                        )}
                        {lead.address && (
                          <span className="inline-flex items-center gap-1.5">
                            <MapPin className="h-3.5 w-3.5 text-muted-foreground" />
                            {lead.address}
                          </span>
                        )}
                      </div>

                      {/* Form Details Chips */}
                      {tags.length > 0 && (
                        <div className="flex flex-wrap gap-1.5 pt-1">
                          {tags.map((tag, i) => (
                            <span
                              key={i}
                              className="inline-flex items-center rounded-md bg-muted px-2 py-0.5 text-[11px] font-medium text-foreground/80 border border-border/50"
                            >
                              {tag}
                            </span>
                          ))}
                        </div>
                      )}

                      {/* Customer Note / Message Box */}
                      {text && (
                        <div className="rounded-xl bg-background/80 border border-border/60 p-3.5 text-xs text-foreground/90 leading-relaxed font-sans">
                          <span className="font-semibold block text-[11px] uppercase tracking-wider text-muted-foreground mb-1">
                            Client Message / Inquiry Details:
                          </span>
                          <p className="whitespace-pre-line">{text}</p>
                        </div>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2 border-t border-border pt-3 lg:max-w-64 lg:justify-end lg:border-t-0 lg:pt-0">
                      {isPending && (
                        <AssignHouseholds
                          leadIds={[lead.id]}
                          address={lead.address || lead.name}
                          label={lead.assigned_to ? "Change owner" : "Assign owner"}
                          primary={!lead.assigned_to}
                        />
                      )}
                      {preLeadEstimateGenerationEnabled &&
                        isPending &&
                        hasPermission("inbox.qualify") &&
                        hasPermission("proposals.view") &&
                        hasPermission("proposals.create") && (
                          <Button
                            size="sm"
                            variant={lead.assigned_to ? "default" : "outline"}
                            className="min-h-11"
                            asChild
                          >
                            <Link
                              to="/property-evaluation"
                              search={{ inquiry: lead.id, from: "inquiries" }}
                            >
                              <Calculator className="size-4" aria-hidden="true" /> Estimate property
                            </Link>
                          </Button>
                        )}
                      {isPending && hasPermission("inbox.qualify") && (
                        <>
                          <Button
                            size="sm"
                            onClick={() => {
                              setQualifyLead(lead);
                              setWorkflowType("general_rebates");
                            }}
                            variant="outline"
                            className="min-h-11 gap-1.5"
                          >
                            <CheckCircle2 className="size-4" aria-hidden="true" />
                            <span>Move to Leads</span>
                          </Button>

                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => setRejectLead(lead)}
                            className="min-h-11 gap-1 text-muted-foreground hover:text-destructive"
                          >
                            <XCircle className="h-3.5 w-3.5" />
                            <span>Reject</span>
                          </Button>
                        </>
                      )}

                      <Link
                        to="/leads/$leadId"
                        params={{ leadId: lead.id }}
                        className="text-[11px] text-muted-foreground hover:text-foreground hover:underline ml-auto lg:ml-0"
                      >
                        Full timeline &rarr;
                      </Link>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* Pagination */}
        {pageCount > 1 && (
          <div className="flex items-center justify-between border-t border-border pt-4 text-xs text-muted-foreground">
            <div>
              Page {page} of {pageCount} ({total} {countLabel(total, "inquiry", "inquiries")})
            </div>
            <div className="flex gap-2">
              <Button
                variant="outline"
                size="sm"
                disabled={page <= 1}
                onClick={() => {
                  setSelected([]);
                  setPage((p) => Math.max(1, p - 1));
                }}
              >
                Previous
              </Button>
              <Button
                variant="outline"
                size="sm"
                disabled={page >= pageCount}
                onClick={() => {
                  setSelected([]);
                  setPage((p) => Math.min(pageCount, p + 1));
                }}
              >
                Next
              </Button>
            </div>
          </div>
        )}
      </section>

      {/* Qualify & Move Dialog */}
      <Dialog open={!!qualifyLead} onOpenChange={(open) => !open && setQualifyLead(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Qualify Pre-Lead</DialogTitle>
            <DialogDescription>
              Accept <strong>{qualifyLead?.name}</strong> and transition into the active leads
              pipeline.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-2">
            <div className="space-y-1.5">
              <Label htmlFor="workflow-type">Pre-lead type</Label>
              <Select
                value={workflowType}
                onValueChange={(value) => setWorkflowType(value as WorkflowType)}
              >
                <SelectTrigger id="workflow-type">
                  <SelectValue placeholder="Select a workflow" />
                </SelectTrigger>
                <SelectContent>
                  {workflowOptions(data?.config ?? DEFAULT_WORKFLOW_CONFIG).map(
                    ({ id: type, name }) => (
                      <SelectItem key={type} value={type}>
                        {name}
                      </SelectItem>
                    ),
                  )}
                </SelectContent>
              </Select>
              {workflowType && (
                <p className="text-xs text-muted-foreground">
                  Starts at{" "}
                  {
                    stagesForWorkflow(data?.config ?? DEFAULT_WORKFLOW_CONFIG, workflowType)[0]
                      ?.name
                  }
                  .
                </p>
              )}
            </div>
            <p className="text-sm text-muted-foreground">
              This inquiry will enter Leads as Qualified.
            </p>

            {/* Estimated Value */}
            <div className="space-y-1.5">
              <Label htmlFor="est-value">Estimated Project Value ($)</Label>
              <Input
                id="est-value"
                type="number"
                value={
                  conversionPreview.data?.estimatedValue == null
                    ? ""
                    : String(conversionPreview.data.estimatedValue)
                }
                readOnly
                placeholder="Applied from saved estimate, when available"
              />
            </div>

            <p className="text-xs text-muted-foreground">
              The saved property estimate supplies the project value automatically; otherwise the
              inquiry value is retained.
            </p>
            {conversionPreview.data?.unavailable && (
              <p role="alert" className="text-sm text-destructive">
                Apply migration 0025 before converting pre-leads.
              </p>
            )}
            {conversionPreview.error && (
              <p role="alert" className="text-sm text-destructive">
                {userErrorMessage(
                  conversionPreview.error,
                  "We couldn’t load the inquiry details. Close this dialog and try again.",
                )}
              </p>
            )}
            {/* Qualification Note */}
            <div className="space-y-1.5">
              <Label htmlFor="qual-notes">Qualification Notes (Optional)</Label>
              <Textarea
                id="qual-notes"
                rows={3}
                placeholder="Notes on customer requirements, home thermal profile, or sizing..."
                value={qualifyNote}
                onChange={(e) => setQualifyNote(e.target.value)}
              />
            </div>
          </div>

          <DialogFooter>
            <Button variant="ghost" onClick={() => setQualifyLead(null)}>
              Cancel
            </Button>
            <Button
              onClick={() => {
                if (workflowType) qualifyMutation.mutate();
              }}
              disabled={
                !workflowType ||
                qualifyMutation.isPending ||
                conversionPreview.isFetching ||
                conversionPreview.data?.unavailable === true
              }
              className="bg-sidebar text-white hover:bg-[#153825]"
            >
              <PendingLabel pending={qualifyMutation.isPending} label="Moving to Leads…">
                Qualify &amp; Move to Pipeline
              </PendingLabel>
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Reject / Archive Dialog */}
      <Dialog open={!!rejectLead} onOpenChange={(open) => !open && setRejectLead(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Reject / Archive Inquiry</DialogTitle>
            <DialogDescription>
              Archive <strong>{rejectLead?.name}</strong>. It will be removed from Inbox without
              cluttering your sales pipeline.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-2">
            <div className="space-y-1.5">
              <Label htmlFor="reject-reason">Reason for archiving</Label>
              <Select value={rejectReason} onValueChange={setRejectReason}>
                <SelectTrigger id="reject-reason">
                  <SelectValue placeholder="Select reason" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="Spam / Bot submission">Spam / Bot submission</SelectItem>
                  <SelectItem value="Outside Service Territory">
                    Outside Service Territory
                  </SelectItem>
                  <SelectItem value="Ineligible Property / Renters">
                    Ineligible Property / Renters
                  </SelectItem>
                  <SelectItem value="Price Shopping Only">Price Shopping Only</SelectItem>
                  <SelectItem value="Duplicate / Unresponsive">Duplicate / Unresponsive</SelectItem>
                  <SelectItem value="Other">Other</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>

          <DialogFooter>
            <Button variant="ghost" onClick={() => setRejectLead(null)}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              onClick={() => rejectMutation.mutate()}
              disabled={rejectMutation.isPending}
            >
              <PendingLabel pending={rejectMutation.isPending} label="Archiving…">
                Archive Inquiry
              </PendingLabel>
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
