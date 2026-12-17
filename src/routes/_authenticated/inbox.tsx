import { loadExplorer, warmMapModules } from "@/components/app/property-explorer/map-modules";
import { SalesMapGate } from "@/components/app/sales-location";
import { preLeadEstimateGenerationEnabled } from "@/lib/prelead-estimates";
import { userErrorMessage } from "@/lib/user-error";
import { refreshLeadQueries } from "@/lib/lead-query-refresh";
import { PendingLabel, PreLeadLoading } from "@/components/app/prelead-feedback";
import { useLeadListMemory } from "@/components/app/lead-list-memory";
import {
  MobileFilterChips,
  MobileListFilters,
  MobileListMore,
} from "@/components/app/mobile-list-controls";
import {
  explorerStart,
  initialParcelBounds,
  startupMunicipalityOptions,
  startupParcelOptions,
} from "@/components/app/property-explorer/startup";
import { getParcelMunicipalities, getNearbyParcels } from "@/lib/parcels.functions";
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
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import {
  Inbox as InboxIcon,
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
import { listLeads, qualifyWebsiteLead, rejectWebsiteLead, type Lead } from "@/lib/leads.functions";
import { getActiveEvaluationCount } from "@/lib/property-evaluation.functions";
import {
  WORKFLOW_TYPES,
  workflowOptions,
  WORKFLOW_LABELS,
  type WorkflowType,
  stagesForWorkflow,
  DEFAULT_WORKFLOW_CONFIG,
} from "@/lib/workflow";
import { parseInquiryDetails } from "@/lib/household-sales";
import { countLabel } from "@/lib/count-label";
import { LEADS_PAGE_SIZE } from "@/lib/schemas";
import {
  useWorkspace,
  EmptyState,
  ListSkeleton,
  StickyPageHeader,
} from "@/components/app/workspace";
import { memberName, useOrgMembers } from "@/components/app/use-org-members";
import { LeadOwnerAvatar, StatusBadge } from "@/components/app/leads-ui";
import { ImportLeadsDialog, ExportLeadsButton } from "@/components/app/lead-csv";
import { formatDate } from "@/lib/active-org";
import { cn } from "@/lib/utils";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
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
const inquiryViews = [
  { id: "pending", label: "Needs review" },
  { id: "archived", label: "Archived / Unqualified" },
  { id: "all", label: "All Pre-Leads" },
] as const;

const PropertyExplorer = lazy(loadExplorer);

function PreLeadsPage() {
  const { activeOrg, hasPermission, isAdmin, session } = useWorkspace();
  const {
    view: requestedView = isAdmin || activeOrg.custom_role === "manager"
      ? "properties"
      : "assigned",
    record,
    owner,
    householdSearch,
    householdStatus,
  } = Route.useSearch();
  const view = requestedView === "inquiries" ? "assigned" : requestedView;
  const management = isAdmin || activeOrg.custom_role === "manager";
  const canView = hasPermission("inbox.view");
  const canViewEvaluations = hasPermission("proposals.view");
  const orgId = activeOrg.org_id;
  const queryClient = useQueryClient();
  const readMunicipality = useServerFn(getParcelMunicipalities);
  const readNearbyParcels = useServerFn(getNearbyParcels);
  const loadEvaluations = useServerFn(getActiveEvaluationCount);
  const evaluations = useQuery({
    queryKey: ["property-evaluations", orgId, "active-count"],
    queryFn: () => loadEvaluations({ data: { orgId } }),
    enabled: canView && canViewEvaluations,
    refetchInterval: 30_000,
    retry: false,
  });
  const warmMap = useCallback(() => {
    if (!canView) return;
    warmMapModules();
    const start = explorerStart(orgId, session.userId);
    void queryClient.prefetchQuery(
      startupMunicipalityOptions(readMunicipality, orgId, start.townId),
    );
    void queryClient.prefetchQuery(
      startupParcelOptions(
        readNearbyParcels,
        orgId,
        start.townId,
        initialParcelBounds(start.focus),
        session.userId,
        queryClient,
      ),
    );
  }, [canView, orgId, queryClient, readMunicipality, readNearbyParcels, session.userId]);
  useEffect(() => {
    if (view === "properties") warmMap();
  }, [view, warmMap]);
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
          label="Households"
          icon={UserCheck}
        />
      )}
      <PreLeadsNavLink
        presentation={presentation}
        view="properties"
        onIntent={warmMap}
        current={view}
        label="Map"
        icon={Map}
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
  const sectionNavigation = (
    <nav
      className="relative flex min-w-0 max-w-full items-center justify-around gap-1 overflow-x-auto overscroll-x-contain"
      aria-label="Pre-Leads workspace"
      ref={(nav) => {
        const active = nav?.querySelector<HTMLElement>('[aria-current="page"]');
        if (nav && active) {
          nav.scrollLeft = active.offsetLeft - (nav.clientWidth - active.offsetWidth) / 2;
        }
      }}
    >
      {renderNavigationLinks("map")}
    </nav>
  );
  const mapNavigation = view === "properties" && (
    <>
      <nav
        className="hidden shrink-0 items-center gap-1 overflow-x-auto border-b bg-card px-3 py-1 @min-[48rem]:flex"
        aria-label="Pre-Leads workspace"
      >
        {renderNavigationLinks("map")}
      </nav>
      <div className="hidden min-w-0 shrink-0 border-b bg-card px-3 py-2 sm:block @min-[48rem]:hidden">
        {sectionNavigation}
      </div>
    </>
  );
  return (
    <div className={view === "properties" ? "flex h-full min-h-[26rem] flex-col" : ""}>
      <div className="sticky top-0 z-30 min-w-0 shrink-0 border-b border-border bg-card px-3 py-1 sm:hidden">
        {view !== "properties" && <h1 className="sr-only">Pre-Leads</h1>}
        {sectionNavigation}
      </div>
      {view === "properties" ? (
        <h1 className="sr-only">Pre-Leads</h1>
      ) : (
        <StickyPageHeader className="hidden shrink-0 px-3 pt-3 sm:block md:px-5">
          <h1 className="sr-only text-xl font-semibold tracking-tight sm:not-sr-only">Pre-Leads</h1>
          <p className="mt-1 hidden text-xs text-muted-foreground sm:block">
            {view === "assigned"
              ? management
                ? "Review the households your team is working on."
                : "Follow up with the households assigned to you."
              : view === "evaluations"
                ? "Reopen or manage saved property estimates."
                : "Review your team’s household outreach."}
          </p>
          <nav
            className="mt-2 hidden flex-wrap gap-x-5 border-b border-border sm:flex"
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
          key={`${orgId}:${owner ?? "all"}:${householdSearch ?? ""}:${householdStatus ?? ""}:${record ?? ""}`}
          initialOwner={owner}
          initialSearch={householdSearch}
          initialStatus={householdStatus}
          initialRecord={record}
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
          <SalesMapGate navigation={mapNavigation}>
            <PropertyExplorer
              key={`${orgId}:${session.userId}:${record ?? ""}`}
              navigation={mapNavigation}
              destinationId={record}
            />
          </SalesMapGate>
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

type PreLeadsNavPresentation = "tabs" | "map";

function PreLeadsNavLink({
  presentation,
  view,
  current,
  label,
  icon: Icon,
  count,
  countLabel: meaning,
  onIntent,
}: {
  presentation: PreLeadsNavPresentation;
  view: "properties" | "inquiries" | "evaluations" | "assigned" | "performance";
  current: "properties" | "inquiries" | "evaluations" | "assigned" | "performance";
  label: string;
  icon: typeof Map;
  count?: number | null | undefined;
  countLabel?: string;
  onIntent?: () => void;
}) {
  const link = (
    <Link
      to="/inbox"
      search={{ view }}
      onPointerEnter={onIntent}
      onFocus={onIntent}
      aria-current={view === current ? "page" : undefined}
      className={cn(
        "preleads-nav-item relative inline-flex min-h-11 min-w-0 flex-none flex-col justify-center items-center gap-0.5 whitespace-normal text-center text-[10px] leading-tight font-medium sm:min-h-11 sm:flex-none sm:flex-row sm:gap-1.5 sm:whitespace-nowrap sm:text-xs focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring",
        presentation === "tabs"
          ? cn(
              "border-b-2 px-1.5 sm:gap-2 sm:px-2 sm:text-sm",
              view === current
                ? "border-brand text-foreground"
                : "border-transparent text-muted-foreground hover:text-foreground",
            )
          : cn(
              "min-w-12 rounded-lg border-0 px-2 py-1 sm:px-2.5",
              view === current
                ? "font-semibold text-foreground sm:bg-brand-soft"
                : "text-muted-foreground hover:text-foreground sm:hover:bg-muted",
            ),
      )}
    >
      <Icon className="size-3.5 shrink-0 sm:size-4" aria-hidden="true" />
      <span>{label}</span>
      {count != null && (
        <span
          title={meaning}
          className={cn(
            "absolute right-1 top-0 rounded-full px-1 py-0.5 text-[10px] tabular-nums sm:static sm:px-1.5 sm:text-[11px]",
            count > 0 ? "bg-brand-soft text-brand" : "bg-muted text-muted-foreground",
          )}
        >
          <span className="sr-only">{meaning}: </span>
          {count.toLocaleString()}
        </span>
      )}
    </Link>
  );
  return link;
}

function InboxPage({ initialRecord }: { initialRecord: string | undefined }) {
  const { activeOrg, hasPermission, session, isAdmin } = useWorkspace();
  const queryClient = useQueryClient();
  const fetchLeads = useServerFn(listLeads);
  const qualify = useServerFn(qualifyWebsiteLead);
  const reject = useServerFn(rejectWebsiteLead);
  const { data: members } = useOrgMembers(activeOrg.org_id);

  const { filters, setFilters, origin, markRow, restore } = useLeadListMemory<{
    tab: InboxTab;
    page: number;
    search: string;
    showDeleted: boolean;
  }>("inquiries", `${activeOrg.org_id}:${session.userId}`, {
    tab: initialRecord ? "all" : "pending",
    page: 1,
    search: "",
    showDeleted: false,
  });
  const { tab, page, search, showDeleted } = filters;
  function applyInquiryView(tab: InboxTab) {
    setFilters((previous) => ({ ...previous, tab, page: 1 }));
    setSelected([]);
  }
  const setPage = useCallback(
    (page: number | ((previous: number) => number)) =>
      setFilters((previous) => ({
        ...previous,
        page: typeof page === "function" ? page(previous.page) : page,
      })),
    [setFilters],
  );
  const setSearch = (search: string) => setFilters((previous) => ({ ...previous, search }));
  const setShowDeleted = (showDeleted: boolean) =>
    setFilters((previous) => ({ ...previous, showDeleted }));
  const detailState = origin ? { leadListOrigin: origin } : {};
  const [selected, setSelected] = useState<string[]>([]);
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
  const [moved, setMoved] = useState<{ id: string; name: string; index: number }>();
  const movedLink = useRef<HTMLAnchorElement>(null);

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
  useEffect(
    () => restore(!isLoading && !isPlaceholderData),
    [restore, isLoading, isPlaceholderData],
  );

  const qualifyMutation = useMutation({
    mutationFn: async (lead: Lead) => {
      const orgId = activeOrg.org_id;
      const result = await qualify({
        data: {
          orgId,
          leadId: lead.id,
          workflowType: workflowType as WorkflowType,
          notes: qualifyNote.trim() || undefined,
        },
      });
      return { ...result, orgId };
    },
    onSuccess: ({ lead: qualified, orgId }, lead) => {
      const index = data?.leads.findIndex(({ id }) => id === lead.id) ?? 0;
      setMoved({ id: qualified.id, name: lead.name, index: Math.max(0, index) });
      setQualifyLead(null);
      setQualifyNote("");
      void refreshLeadQueries(queryClient, orgId, { kind: "inquiry", leadId: qualified.id });
    },
  });

  const rejectMutation = useMutation({
    mutationFn: async () => {
      const orgId = activeOrg.org_id;
      const result = await reject({
        data: {
          orgId,
          leadId: rejectLead!.id,
          reason: rejectReason.trim() || "Rejected from Inbox",
        },
      });
      return { ...result, orgId };
    },
    onSuccess: ({ lead, orgId }) => {
      toast.success("Inquiry archived.");
      setRejectLead(null);
      void refreshLeadQueries(queryClient, orgId, { kind: "inquiry", leadId: lead.id });
    },
    onError: (err) => {
      toast.error(userErrorMessage(err, "We couldn’t archive the inquiry. Try again."));
    },
  });

  const total = data?.total ?? 0;
  const visibleLeads = data?.leads.filter(({ id }) => id !== moved?.id) ?? [];
  const moveIndex = moved ? Math.min(moved.index, Math.max(visibleLeads.length - 1, 0)) : -1;
  const movedNotice = moved && (
    <div
      key={moved.id}
      className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-brand-soft px-3 py-2 text-sm"
    >
      <p role="status">
        <strong>{moved.name}</strong> moved to Leads.
      </p>
      <Button asChild size="sm" className="min-h-11">
        <Link
          ref={movedLink}
          to="/leads/$leadId"
          params={{ leadId: moved.id }}
          state={detailState}
          onClick={() => {
            const neighbor = visibleLeads[moveIndex];
            if (neighbor) markRow(neighbor.id);
          }}
        >
          Open lead
        </Link>
      </Button>
    </div>
  );
  const pageCount = Math.max(1, Math.ceil(total / LEADS_PAGE_SIZE));
  const visibleIds = isPlaceholderData || isError ? [] : visibleLeads.map(({ id }) => id);
  const selectedIds = visibleIds.filter((id) => selected.includes(id));
  const selectAll = visibleIds.length > 0 && selectedIds.length === visibleIds.length;
  const defaultTab: InboxTab = initialRecord ? "all" : "pending";
  const currentView = inquiryViews.find(({ id }) => id === tab)?.label ?? "Needs review";
  const chips =
    tab === defaultTab
      ? []
      : [{ id: "view", label: currentView, remove: () => applyInquiryView(defaultTab) }];
  const listActions = (
    <>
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
        filters={{ mode: "inbox", inboxTab: tab, ...(search ? { search } : {}) }}
      />
      {hasPermission("leads.create") && (
        <ImportLeadsDialog
          orgId={activeOrg.org_id}
          buttonLabel="Import Pre-Leads"
          title="Import Pre-Leads from CSV"
          defaultSource="pre-lead"
        />
      )}
    </>
  );

  useEffect(() => {
    if (data && !isPlaceholderData && page > pageCount) {
      setSelected([]);
      setPage(pageCount);
    }
  }, [data, isPlaceholderData, page, pageCount, setPage]);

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
          <div className="hidden flex-wrap gap-2 sm:flex">{listActions}</div>
          <MobileListMore label="More inquiry list actions">{listActions}</MobileListMore>
        </header>
        {initialRecord && (
          <Button size="sm" variant="outline" asChild>
            <Link to="/inbox" search={{ view: "inquiries" }}>
              Back to all inquiries
            </Link>
          </Button>
        )}
        {/* Navigation Tabs */}
        <div className="flex items-center gap-2 sm:flex-wrap sm:justify-between sm:gap-3 sm:rounded-lg sm:border sm:border-border sm:bg-card sm:p-2">
          <div
            className="hidden flex-wrap items-center gap-1 sm:flex"
            role="group"
            aria-label="Filter inquiries by status"
          >
            {inquiryViews.map((t) => {
              const isActive = tab === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  aria-pressed={isActive}
                  onClick={() => applyInquiryView(t.id)}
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
          <div className="relative min-w-0 flex-1 sm:w-64 sm:flex-none">
            <Search
              aria-hidden="true"
              className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
            />
            <Input
              placeholder="Search inquiries"
              aria-label="Search incoming inquiries"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
                setSelected([]);
              }}
              className="h-11 pl-9 sm:h-9 sm:text-xs"
            />
          </div>
          <MobileListFilters
            title="Filter inquiries"
            value={tab}
            defaults={defaultTab}
            chips={chips}
            onApply={applyInquiryView}
          >
            {(draft, update) => (
              <fieldset className="space-y-1">
                <legend className="sr-only">Review view</legend>
                {inquiryViews.map(({ id, label }) => (
                  <label
                    key={id}
                    className="flex min-h-11 items-center gap-3 rounded-md px-2 has-checked:bg-brand-soft"
                  >
                    <input
                      type="radio"
                      name="inquiry-review-view"
                      value={id}
                      checked={draft === id}
                      onChange={() => update(id)}
                      className="size-4 accent-primary"
                    />
                    {label}
                  </label>
                ))}
              </fieldset>
            )}
          </MobileListFilters>
        </div>
        {chips.length ? (
          <MobileFilterChips chips={chips} />
        ) : (
          <p className="text-xs font-medium text-muted-foreground sm:hidden">{currentView}</p>
        )}

        {/* Content List */}
        {fetchStatus === "paused" && !data ? (
          <PreLeadLoading title="Loading incoming inquiries…" paused />
        ) : isLoading || (isFetching && isError) ? (
          <ListSkeleton rows={4} layout="people" message="Loading incoming inquiries…" />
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
          <ListSkeleton rows={4} layout="people" message="Loading incoming inquiries…" />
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
            {visibleLeads.map((lead, index) => {
              const { tags, text } = parseInquiryDetails(lead.notes);
              const isPending = lead.status !== "lost";
              const isArchived = lead.status === "lost";
              const canAssign = isPending && isAdmin;
              const canQualify = isPending && hasPermission("inbox.qualify");
              const eligibleToMove = canQualify && Boolean(lead.phone || lead.email);
              const assignFirst = canAssign && !lead.assigned_to;
              const moveFirst = eligibleToMove && Boolean(lead.assigned_to);
              const canEstimate =
                preLeadEstimateGenerationEnabled &&
                canQualify &&
                hasPermission("proposals.view") &&
                hasPermission("proposals.create");
              const assignAction = canAssign && (
                <AssignHouseholds
                  leadIds={[lead.id]}
                  address={lead.address || lead.name}
                  label={lead.assigned_to ? "Change owner" : "Assign owner"}
                  primary={assignFirst}
                />
              );
              const moveAction = (primary: boolean) => (
                <Button
                  size="sm"
                  variant={primary ? "default" : "outline"}
                  className="min-h-11"
                  onClick={() => {
                    qualifyMutation.reset();
                    setQualifyLead(lead);
                    setQualifyNote("");
                    setWorkflowType("general_rebates");
                  }}
                >
                  <CheckCircle2 aria-hidden="true" />
                  Convert
                </Button>
              );
              const estimateAction = canEstimate && (
                <Button size="sm" variant="outline" className="min-h-11" asChild>
                  <Link to="/property-evaluation" search={{ inquiry: lead.id, from: "inquiries" }}>
                    <Calculator aria-hidden="true" /> Estimate property
                  </Link>
                </Button>
              );
              const rejectAction = canQualify && (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => setRejectLead(lead)}
                  className="min-h-11 text-muted-foreground hover:text-destructive"
                >
                  <XCircle aria-hidden="true" /> Reject
                </Button>
              );

              return [
                index === moveIndex && movedNotice,
                <div
                  key={lead.id}
                  data-crm-list-row={lead.id}
                  className="rounded-xl border border-border bg-card p-3 shadow-xs hover:border-sidebar/40 motion-safe:transition-colors sm:rounded-2xl sm:p-5 md:p-6"
                >
                  <div className="flex flex-col gap-2 sm:gap-4 lg:flex-row lg:items-start lg:justify-between">
                    {/* Customer Info & Summary */}
                    <div className="min-w-0 flex-1 space-y-2 sm:space-y-3">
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
                          state={detailState}
                          data-crm-list-link
                          onClick={() => markRow(lead.id)}
                          className="inline-flex min-h-11 items-center rounded-sm font-display text-base font-semibold text-foreground hover:underline active:bg-brand-soft motion-safe:transition-colors md:text-lg"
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

                        <span className="ml-auto hidden items-center gap-1 text-xs text-muted-foreground sm:flex lg:ml-0">
                          <Clock className="h-3 w-3" />
                          {formatDate(lead.created_at)}
                        </span>
                      </div>

                      <div className="break-words text-xs text-muted-foreground sm:hidden">
                        {lead.assigned_to === session.userId
                          ? "Owner · You"
                          : lead.assigned_to
                            ? `Owner · ${members ? memberName(members, lead.assigned_to) : "Team member"}`
                            : "Unassigned"}
                      </div>
                      <div className="hidden items-center gap-1.5 text-xs text-muted-foreground sm:flex">
                        {lead.assigned_to && <span>Owner</span>}
                        <LeadOwnerAvatar
                          members={members}
                          ownerId={lead.assigned_to}
                          empty="No owner assigned"
                        />
                      </div>

                      {/* Direct Contacts */}
                      <div className="hidden flex-wrap items-center gap-4 text-xs text-muted-foreground sm:flex">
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
                        <div className="hidden flex-wrap gap-1.5 pt-1 sm:flex">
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
                        <div className="rounded-xl border border-border/60 bg-background/80 p-2 text-xs leading-relaxed text-foreground/90 sm:p-3.5">
                          <span className="font-semibold block text-[11px] uppercase tracking-wider text-muted-foreground mb-1">
                            Client Message / Inquiry Details:
                          </span>
                          <p className="line-clamp-2 whitespace-pre-line sm:line-clamp-none">
                            {text}
                          </p>
                        </div>
                      )}
                    </div>

                    {(canAssign || canQualify || lead.phone || lead.email) && (
                      <div className="flex flex-wrap items-center gap-2 border-t pt-2 sm:hidden">
                        {assignFirst && assignAction}
                        {moveFirst && moveAction(true)}
                        {((canAssign && !assignFirst) ||
                          canQualify ||
                          lead.phone ||
                          lead.email) && (
                          <MobileListMore label={`More actions for ${lead.name}`}>
                            {!assignFirst && assignAction}
                            {!moveFirst && eligibleToMove && moveAction(false)}
                            {estimateAction}
                            {lead.phone && (
                              <Button asChild variant="outline" size="sm">
                                <a href={`tel:${lead.phone}`}>
                                  <Phone aria-hidden="true" /> Call
                                </a>
                              </Button>
                            )}
                            {lead.email && (
                              <Button asChild variant="outline" size="sm">
                                <a href={`mailto:${lead.email}`}>
                                  <Mail aria-hidden="true" /> Email
                                </a>
                              </Button>
                            )}
                            {rejectAction}
                          </MobileListMore>
                        )}
                      </div>
                    )}
                    <div className="hidden flex-wrap items-center gap-2 border-t border-border pt-3 sm:flex lg:max-w-64 lg:justify-end lg:border-t-0 lg:pt-0">
                      {assignAction}
                      {estimateAction}
                      {canQualify && moveAction(false)}
                      {rejectAction}

                      <Link
                        to="/leads/$leadId"
                        params={{ leadId: lead.id }}
                        state={detailState}
                        onClick={() => markRow(lead.id)}
                        className="ml-auto inline-flex min-h-11 items-center rounded-sm px-1 text-xs text-muted-foreground hover:text-foreground hover:underline active:bg-brand-soft motion-safe:transition-colors lg:ml-0"
                      >
                        Full timeline &rarr;
                      </Link>
                    </div>
                  </div>
                </div>,
              ];
            })}
          </div>
        )}
        {visibleLeads.length === 0 && movedNotice}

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
      <Dialog
        open={!!qualifyLead}
        onOpenChange={(open) => {
          if (!open && !qualifyMutation.isPending) setQualifyLead(null);
        }}
      >
        <DialogContent
          className="motion-reduce:animate-none sm:max-w-md"
          onCloseAutoFocus={(event) => {
            if (qualifyMutation.isSuccess && movedLink.current) {
              event.preventDefault();
              movedLink.current.focus({ preventScroll: true });
            }
          }}
        >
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
                disabled={qualifyMutation.isPending}
              />
            </div>
            {qualifyMutation.isError && (
              <p role="alert" className="text-sm text-destructive">
                {userErrorMessage(
                  qualifyMutation.error,
                  "We couldn’t move this inquiry. Try again.",
                )}
              </p>
            )}
          </div>

          <DialogFooter>
            <Button
              variant="ghost"
              disabled={qualifyMutation.isPending}
              onClick={() => setQualifyLead(null)}
            >
              Cancel
            </Button>
            <Button
              onClick={() => {
                if (workflowType && qualifyLead) qualifyMutation.mutate(qualifyLead);
              }}
              disabled={
                !workflowType ||
                qualifyMutation.isPending ||
                conversionPreview.isFetching ||
                conversionPreview.data?.unavailable === true
              }
              className="bg-sidebar text-white hover:bg-[#153825]"
              aria-busy={qualifyMutation.isPending}
            >
              <PendingLabel pending={qualifyMutation.isPending} label="Moving to Leads…">
                {qualifyMutation.isError ? "Try again" : "Qualify & Move to Pipeline"}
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
