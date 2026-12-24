import {
  PropertyHeader,
  PropertySection,
  PropertyDetailCell,
  drawerBody,
  propertyDrawer,
} from "./property-drawer";
import { SinglePropertyMap } from "./single-property-map";
import { SheetContent } from "@/components/ui/sheet";
import { useParcelOwners } from "./use-parcel-owners";
import { householdListOptions } from "@/lib/household-list-query";
import type { HouseholdListOrder } from "@/lib/household-street-order";
import { MobileMapSheetHandle } from "./property-explorer/mobile-map-sheet";
import { finishMobileMapSheetMotion } from "./property-explorer/mobile-map-sheet-motion";
import { MobileSalesPerformance } from "./mobile-sales-performance";
import { MobilePersonalSalesPerformance } from "./mobile-personal-sales-performance";
import { StatusIcon } from "./property-explorer/status-marker";
import { useHoldSelection } from "@/hooks/use-hold-selection";
import { outreachRollback, suggestedOutreachStatus, OUTREACH_HELP } from "@/lib/household-sales";
import { preLeadEstimateGenerationEnabled } from "@/lib/prelead-estimates";
import { cn } from "@/lib/utils";
import { userErrorMessage } from "@/lib/user-error";
import { PendingLabel, PreLeadLoading } from "./prelead-feedback";
import { useRefreshSales } from "./use-sales-refresh";
import { SalesTeamPicker } from "./sales-team-picker";
import { catalogStreet } from "@/lib/property-card-catalog";
import { AssignStreet } from "./assign-street";
import { householdAssignmentEligibility, unitKey } from "@/lib/properties/household";
import { ArchivedLeads } from "./archived-leads";
import { BulkActions } from "./bulk-actions";
import {
  Fragment,
  useEffect,
  useId,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
  type ReactNode,
} from "react";
import {
  AlertTriangle,
  ArrowRight,
  ArrowDownAZ,
  Calculator,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  CheckSquare,
  Clock,
  Home,
  Download,
  Eye,
  FileSpreadsheet,
  Globe,
  GraduationCap,
  Mail,
  MapPin,
  Minus,
  MoreHorizontal,
  Phone,
  Search,
  StickyNote,
  Star,
  Pencil,
  ListFilter,
  UsersRound,
  Archive,
  Upload,
  UserRound,
  UserRoundMinus,
  UserRoundPlus,
} from "lucide-react";
import { countLabel } from "@/lib/count-label";
import { Link, useNavigate } from "@tanstack/react-router";
import { keepPreviousData, useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import type { AssignmentNavigation } from "@/lib/assignment-navigation";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { downloadCsv } from "@/components/app/download-csv";
import { ImportLeadsDialog } from "./lead-csv";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
  DialogFooter,
  DialogDescription,
} from "@/components/ui/dialog";
import { useWorkspace } from "./workspace";
import { ListSkeleton, Skeleton, SkeletonRegion } from "@/components/ui/skeleton";
import { useOrgMembers } from "@/components/app/use-org-members";
import { ProfileAvatar } from "./profile-avatar";
import { AssigneeAvatars } from "./assignee-avatars";
import {
  getHouseholdPropertyDetails,
  getPropertyAssignments,
  listAssignmentNavigation,
  assignSalesHouseholds,
  updateHouseholdOutreach,
  recentHouseholdOutreach,
  getSalesPerformance,
} from "@/lib/household-sales.functions";
import { bulkCrmAction } from "@/lib/bulk-actions.functions";
import { exportLeads, getLeadConversionPreview, qualifyWebsiteLead } from "@/lib/leads.functions";
import { assessorHeatingType, parcelFuelLabel } from "@/lib/parcel-fuel";
import { FuelIcon } from "./fuel-icon";
import { useParcelAssessor } from "./use-parcel-assessor";
import {
  canMoveHouseholdToLeads,
  householdMarker,
  householdLabels,
  type Lifecycle,
  type HouseholdMarker,
  HOUSEHOLD_MAP_STATUS,
  isInquiryLead,
  OUTREACH_STATUSES,
  OUTREACH_LABELS,
  parseInquiryDetails,
  type OutreachStatus,
} from "@/lib/household-sales";
import { leadContactFields } from "@/lib/schemas";
import { dashboardDay } from "@/lib/dashboard-date";
import { ACTIVITY_OUTCOMES, formatActivityTime, type ActivityInput } from "@/lib/lead-activity";
import type { ParcelProperties } from "@/lib/parcels";
import { TRAINING_COURSES } from "@/lib/training-courses";
import type { MemberTrainingSummary } from "@/lib/training-types";
import { formatDate } from "@/lib/active-org";
import {
  TrainingInspectDialog,
  type InspectableTrainingMember,
} from "@/components/app/training/training-inspect-dialog";

export function AssignHouseholds({
  leadIds = [],
  properties = [],
  onDone,
  label,
  address,
  primary = false,
  reviewSelection,
  className,
  open: controlledOpen,
  onOpenChange,
  hideTrigger = false,
}: {
  leadIds?: string[];
  properties?: { objectId: number; key: string; unit?: string; wholeBuilding?: boolean }[];
  onDone?: () => void;
  label?: ReactNode;
  address?: string;
  primary?: boolean;
  reviewSelection?: AssignmentSelection[];
  className?: string;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  hideTrigger?: boolean;
}) {
  const { activeOrg, isAdmin } = useWorkspace();
  const orgId = activeOrg.org_id;
  const count = leadIds.length + (reviewSelection?.length ?? properties.length);
  const [internalOpen, setInternalOpen] = useState(false),
    [owners, setOwners] = useState<string[]>([]);
  const open = controlledOpen ?? internalOpen;
  const setOpen = (next: boolean) => {
    setInternalOpen(next);
    onOpenChange?.(next);
  };
  const [review, setReview] = useState<AssignmentSelection[]>([]);
  const reviewHeading = useRef<HTMLHeadingElement>(null);
  const unitInput = useRef<HTMLInputElement>(null);
  const unitId = useId();
  const singleRequiredUnit = reviewSelection?.length === 1 && reviewSelection[0]?.requiresUnit;
  const missingUnit = review.some((item) => item.requiresUnit && !item.unit?.trim());
  const assign = useServerFn(assignSalesHouseholds);
  const refresh = useRefreshSales();
  const mutation = useMutation({
    mutationFn: async () => {
      await assign({
        data: {
          orgId,
          owners,
          leadIds,
          properties: reviewSelection
            ? review.map(({ objectId, key, unit }) => ({ objectId, key, unit: unit?.trim() }))
            : properties,
        },
      });
      return orgId;
    },
    onSuccess: (assignedOrgId) => {
      refresh(assignedOrgId);
      setOpen(false);
      onDone?.();
      toast.success(count === 1 ? "Household assigned." : `${count} households assigned.`);
    },
    onError: (e) =>
      toast.error(userErrorMessage(e, "We couldn’t save the household change. Try again.")),
  });
  if (!isAdmin) return null;
  return (
    <Dialog
      open={open}
      onOpenChange={(value) => {
        if (mutation.isPending) return;
        if (value) {
          setOwners([]);
          setReview(reviewSelection ?? []);
          mutation.reset();
        }
        setOpen(value);
      }}
    >
      {!hideTrigger && (
        <DialogTrigger asChild>
          <Button
            size="sm"
            variant={primary ? "default" : "outline"}
            disabled={!count}
            className={cn("min-h-11", className)}
          >
            <UserRoundPlus className="size-4" aria-hidden="true" />
            {label ?? (count > 1 ? `Assign ${count} households` : "Assign owner")}
          </Button>
        </DialogTrigger>
      )}
      <DialogContent
        className="max-h-[calc(100dvh-2rem)] overflow-y-auto overscroll-contain max-sm:inset-x-0 max-sm:top-auto max-sm:bottom-0 max-sm:w-full max-sm:max-w-none max-sm:translate-x-0 max-sm:translate-y-0 max-sm:rounded-b-none max-sm:rounded-t-2xl max-sm:max-h-[92dvh] max-sm:pb-[max(1rem,env(safe-area-inset-bottom))] max-sm:data-[state=open]:slide-in-from-bottom-4 max-sm:data-[state=closed]:slide-out-to-bottom-4 max-sm:data-[state=open]:zoom-in-100 max-sm:data-[state=closed]:zoom-out-100"
        onOpenAutoFocus={(event) => {
          if (!reviewSelection) return;
          event.preventDefault();
          (singleRequiredUnit ? unitInput.current : reviewHeading.current)?.focus();
        }}
      >
        <DialogHeader>
          <DialogTitle ref={reviewHeading} tabIndex={-1}>
            {count === 1 ? "Assign household" : "Assign households"}
          </DialogTitle>
          <DialogDescription>
            {address && (
              <span className="mb-1 block break-words font-medium text-foreground">{address}</span>
            )}
            {count === 1
              ? "The owner will find this record in My households."
              : reviewSelection
                ? `Review the ${count} selected households and choose their owners.`
                : `${count} households will appear in the selected owners’ My households views.`}
          </DialogDescription>
        </DialogHeader>
        {singleRequiredUnit && (
          <div className="space-y-1.5">
            <label htmlFor={unitId} className="text-sm font-medium">
              Unit number
            </label>
            <Input
              id={unitId}
              ref={unitInput}
              required
              maxLength={80}
              disabled={mutation.isPending}
              value={review[0]?.unit ?? ""}
              aria-describedby={`${unitId}-hint`}
              onChange={(event) => {
                const unit = event.target.value;
                setReview((items) => items.map((item) => ({ ...item, unit })));
              }}
            />
            <p id={`${unitId}-hint`} className="text-xs text-muted-foreground">
              Enter the apartment or unit you want to assign.
            </p>
          </div>
        )}
        {reviewSelection && !singleRequiredUnit && (
          <ul
            aria-label="Selected households"
            className="max-h-52 divide-y overflow-y-auto rounded-lg border"
          >
            {review.map((item, index) => (
              <li
                key={`${item.key}:${index}`}
                className="flex flex-wrap items-center justify-between gap-2 p-2.5"
              >
                <span className="min-w-0 flex-1 break-words text-sm font-medium">
                  {item.address}
                </span>
                <Input
                  aria-label={`Unit for ${item.address}`}
                  placeholder={item.requiresUnit ? "Enter unit" : "Unit (if applicable)"}
                  required={item.requiresUnit}
                  value={item.unit ?? ""}
                  maxLength={80}
                  disabled={mutation.isPending}
                  className="w-36"
                  onChange={(event) => {
                    const unit = event.target.value;
                    setReview((items) =>
                      items.map((row, i) => (i === index ? { ...row, unit } : row)),
                    );
                  }}
                />
              </li>
            ))}
          </ul>
        )}
        <SalesTeamPicker
          owners={owners}
          onChange={setOwners}
          count={count}
          disabled={mutation.isPending}
          singleOwner={Boolean(reviewSelection)}
        />
        {mutation.isError && (
          <p role="alert" className="text-sm text-destructive">
            {userErrorMessage(
              mutation.error,
              "We couldn’t assign the households. Check the selections and try again.",
            )}
          </p>
        )}
        {mutation.isPending && (
          <p role="status" className="text-sm text-muted-foreground">
            {mutation.isPaused ? "Waiting for a connection…" : "Saving the assignment…"}
          </p>
        )}
        <DialogFooter>
          <Button variant="outline" disabled={mutation.isPending} onClick={() => setOpen(false)}>
            Cancel
          </Button>
          <Button
            disabled={!owners.length || missingUnit || mutation.isPending}
            onClick={() => mutation.mutate()}
          >
            <PendingLabel pending={mutation.isPending} label="Assigning…">
              Confirm assignment
            </PendingLabel>
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
export type AssignmentSelection = {
  objectId: number;
  key: string;
  unit?: string;
  address: string;
  requiresUnit?: boolean;
};
export function AssignExplorerHousehold({
  property,
  saveAction,
  activeAssignment,
  mobileDetail = false,
  mobileHeaderStatus,
}: {
  property: ParcelProperties;
  saveAction?: ReactNode;
  activeAssignment?: string | null;
  mobileDetail?: boolean;
  mobileHeaderStatus?: HouseholdMarker | undefined;
}) {
  const { isAdmin, activeOrg, hasPermission, session } = useWorkspace();
  const headingId = useId();
  const fetchAssignments = useServerFn(getPropertyAssignments);
  const assignments = useQuery({
    queryKey: ["property-assignments", activeOrg.org_id, property.key, session.userId],
    queryFn: () => fetchAssignments({ data: { orgId: activeOrg.org_id, key: property.key! } }),
    enabled: Boolean(property.key),
    retry: false,
    refetchInterval: 30_000,
  });
  const eligibility = householdAssignmentEligibility(property);
  if (!property.key) return saveAction ?? null;
  const multifamily = eligibility === "unit";
  const selection: AssignmentSelection = {
    objectId: property.objectId,
    key: property.key,
    unit: "",
    address: property.address,
    requiresUnit: multifamily,
  };
  const canEstimate =
    preLeadEstimateGenerationEnabled &&
    hasPermission("inbox.qualify") &&
    hasPermission("proposals.view") &&
    hasPermission("proposals.create");
  const rows = assignments.data ?? [];
  const matchingHousehold = rows.find((row) => row.property_unit === unitKey("single", ""));
  const visibleHouseholds =
    multifamily || !eligibility
      ? rows
      : rows.filter((row) => row.property_unit === unitKey("single", ""));
  const estimateInquiry =
    matchingHousehold?.is_prelead && matchingHousehold.status !== "lost"
      ? matchingHousehold.id
      : null;
  const hasOwner = visibleHouseholds.some((row) => row.assigned_to);
  const hasStreetAction = Boolean(
    isAdmin &&
    eligibility &&
    catalogStreet(property.street, property.address).trim() &&
    property.town?.trim() &&
    property.townId,
  );
  const hasAssignmentActions = Boolean(
    (isAdmin && eligibility) || hasStreetAction || (canEstimate && eligibility),
  );
  const hasFooterActions = hasAssignmentActions || Boolean(saveAction);
  return (
    <section
      aria-labelledby={headingId}
      className="space-y-3 rounded-xl border border-border bg-card p-3.5 shadow-xs"
    >
      <div className="space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <h3 id={headingId} className="text-sm font-semibold">
            <span className={mobileDetail ? "max-sm:hidden" : undefined}>CRM status and owner</span>
            {mobileDetail && <span className="sm:hidden">CRM assignment</span>}
          </h3>
          {visibleHouseholds.length === 0 && !assignments.isPending && !assignments.isError && (
            <span className="rounded-full bg-muted px-2.5 py-0.5 text-[11px] font-medium text-muted-foreground">
              Unassigned
            </span>
          )}
          {mobileDetail && saveAction && (
            <div className="ml-auto shrink-0 sm:hidden">{saveAction}</div>
          )}
        </div>
        <div aria-live="polite" className="space-y-2 text-xs text-muted-foreground">
          {assignments.isPending || (assignments.isFetching && assignments.isError) ? (
            <PreLeadLoading
              compact
              title="Checking assignment…"
              paused={assignments.fetchStatus === "paused"}
            />
          ) : assignments.isError ? (
            <p>
              Could not check the assignment.{" "}
              <button
                type="button"
                className="min-h-8 underline"
                onClick={() => void assignments.refetch()}
              >
                Retry
              </button>
            </p>
          ) : visibleHouseholds.length ? (
            <div className="space-y-2">
              {visibleHouseholds.map((row) => (
                <div
                  key={row.id}
                  className={`flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border/80 px-3 py-2.5 ${
                    row.id === activeAssignment ? "bg-accent/35" : "bg-muted/25"
                  }`}
                >
                  <div className="flex min-w-0 items-center gap-2">
                    {row.assigned_to ? (
                      <>
                        <AssigneeAvatars
                          label="Owner"
                          people={[{ ...row.owner, id: row.assigned_to }]}
                        />
                        <div className="min-w-0">
                          <p
                            className={cn(
                              "truncate text-xs font-medium text-foreground",
                              mobileDetail &&
                                "max-sm:whitespace-normal max-sm:[overflow-wrap:anywhere]",
                            )}
                          >
                            {row.owner.name}
                          </p>
                          <p className="text-[11px] text-muted-foreground">
                            {mobileDetail && <span className="sm:hidden">CRM assignee · </span>}
                            {row.is_prelead ? "Pre-Lead" : "Lead"}
                            {row.property_unit === "building" && " · Whole building"}
                            {row.property_unit?.startsWith("unit:") &&
                              ` · Unit ${row.property_unit.slice(5)}`}
                          </p>
                        </div>
                      </>
                    ) : (
                      <div className="min-w-0">
                        <p className="text-xs font-medium text-foreground">Unassigned</p>
                        <p className="text-[11px] text-muted-foreground">
                          {row.is_prelead ? "Pre-Lead" : "Lead"}
                          {row.property_unit === "building" && " · Whole building"}
                          {row.property_unit?.startsWith("unit:") &&
                            ` · Unit ${row.property_unit.slice(5)}`}
                        </p>
                      </div>
                    )}
                  </div>
                  <span
                    className={
                      mobileDetail &&
                      visibleHouseholds.length === 1 &&
                      mobileHeaderStatus === householdMarker(row)
                        ? "contents max-sm:hidden"
                        : "contents"
                    }
                  >
                    <HouseholdStatus record={row} />
                  </span>
                </div>
              ))}
            </div>
          ) : (
            <p>No visible CRM record for this property.</p>
          )}
        </div>
      </div>
      {hasOwner && canEstimate && (
        <p className="text-xs text-muted-foreground">
          <span className={mobileDetail ? "max-sm:hidden" : undefined}>The owner</span>
          {mobileDetail && <span className="sm:hidden">The assignee</span>} can find this household
          in My households. You can also prepare its estimate here.
        </p>
      )}
      {hasFooterActions && (
        <div
          className={cn(
            "flex flex-wrap items-center gap-1.5 border-t border-border/60 pt-3",
            mobileDetail && !hasAssignmentActions && "max-sm:hidden",
          )}
        >
          {eligibility && (
            <AssignHouseholds
              properties={[{ ...selection, wholeBuilding: multifamily }]}
              address={property.address}
              label={
                mobileDetail ? (
                  <>
                    <span className="max-sm:hidden">
                      {hasOwner && !multifamily ? "Change owner" : "Assign owner"}
                    </span>
                    <span className="sm:hidden">
                      {hasOwner && !multifamily ? "Reassign" : "Assign staff"}
                    </span>
                  </>
                ) : hasOwner && !multifamily ? (
                  "Change owner"
                ) : (
                  "Assign owner"
                )
              }
              primary={isAdmin}
              className="h-9 min-h-9 px-2.5 text-xs"
            />
          )}
          {hasStreetAction && (
            <AssignStreet
              objectId={property.objectId}
              expectedFootprint={property.footprint}
              residentialOnly
              prefetch
              className="h-9 min-h-9 px-2.5 text-xs"
            />
          )}
          {mobileDetail ? <div className="hidden sm:contents">{saveAction}</div> : saveAction}
          {canEstimate && eligibility && (
            <Button
              size="sm"
              variant={!isAdmin || hasOwner ? "default" : "outline"}
              className="h-9 min-h-9 px-2.5 text-xs"
              asChild
            >
              <Link
                to="/property-evaluation"
                search={
                  estimateInquiry
                    ? { inquiry: estimateInquiry, from: "properties" }
                    : { parcel: property.objectId, key: property.key, from: "properties" }
                }
              >
                <Calculator className="size-3.5" aria-hidden="true" />
                {multifamily && !estimateInquiry ? "Estimate building" : "Estimate property"}
              </Link>
            </Button>
          )}
        </div>
      )}
      {isAdmin && !eligibility && (
        <p className="text-xs text-muted-foreground">
          Assignment requires recorded residential use.
        </p>
      )}
    </section>
  );
}

function compactTrainingLabel(training: MemberTrainingSummary | null | undefined) {
  if (!training) return null;
  if (training.certifiedCourses === training.totalCourses && training.totalCourses > 0) {
    return {
      label: `${training.certifiedCourses}/${training.totalCourses} Certified`,
      tone: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400",
    };
  }
  if (training.certifiedCourses > 0) {
    return {
      label: `${training.certifiedCourses}/${training.totalCourses} Certified`,
      tone: "bg-primary/15 text-primary",
    };
  }
  if (training.totalAttempts > 0) {
    const latest = training.recentAttempts[0];
    return {
      label: latest ? `Last ${latest.scorePercent}%` : `${training.totalAttempts} attempts`,
      tone: "bg-amber-500/15 text-amber-700 dark:text-amber-400",
    };
  }
  const anyModules = Object.values(training.courses).some((c) => c.modulesCompleted > 0);
  if (anyModules) {
    const completed = Object.values(training.courses).reduce(
      (sum, c) => sum + c.modulesCompleted,
      0,
    );
    const total = Object.values(training.courses).reduce((sum, c) => sum + c.modulesTotal, 0);
    return {
      label: `${completed}/${total} modules`,
      tone: "bg-muted text-foreground",
    };
  }
  return {
    label: "Not started",
    tone: "bg-muted text-muted-foreground",
  };
}

export function SalesPerformance({
  full = false,
  dashboardMobile = false,
}: {
  full?: boolean;
  dashboardMobile?: boolean;
}) {
  const { activeOrg, session } = useWorkspace();
  return (
    <WorkspaceSalesPerformance
      key={JSON.stringify([
        activeOrg.org_id,
        session.userId,
        activeOrg.role,
        activeOrg.custom_role,
      ])}
      full={full}
      dashboardMobile={dashboardMobile}
    />
  );
}

function elapsed(seconds: number | undefined) {
  if (seconds == null) return "—";
  if (seconds < 60) return "<1m";
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return minutes + "m";
  const hours = Math.floor(minutes / 60);
  return hours < 24
    ? hours + "h " + (minutes % 60) + "m"
    : Math.floor(hours / 24) + "d " + (hours % 24) + "h";
}

function StatusTimes({ timing }: { timing: Record<string, number> | null }) {
  if (!timing) return <p className="text-xs text-muted-foreground">Timing unavailable</p>;
  const measured = OUTREACH_STATUSES.filter((status) => timing[status] != null);
  if (!measured.length)
    return <p className="text-xs text-muted-foreground">No completed intervals yet.</p>;
  return (
    <dl className="grid grid-cols-2 gap-3 text-xs sm:grid-cols-3 lg:grid-cols-6">
      {measured.map((status) => (
        <div key={status}>
          <dt className="text-muted-foreground">{OUTREACH_LABELS[status]}</dt>
          <dd className="mt-1 font-semibold tabular-nums">{elapsed(timing[status])}</dd>
        </div>
      ))}
    </dl>
  );
}

const activityMetrics = [
  ["assigned", "Assigned"],
  ["contacted", "Contacted"],
  ["visited", "Visited"],
  ["hits", "Reached"],
  ["followups", "Follow-ups"],
  ["interested", "Interested"],
  ["converted", "Converted"],
] as const;

function WorkspaceSalesPerformance({
  full,
  dashboardMobile,
}: {
  full: boolean;
  dashboardMobile: boolean;
}) {
  const [page, setPage] = useState(1),
    [search, setSearch] = useState(""),
    [inspectMember, setInspectMember] = useState<InspectableTrainingMember | null>(null);
  const [term, setTerm] = useState("");
  const [expanded, setExpanded] = useState<string | null>(null);
  const [activity, setActivity] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => {
      setSearch(term.trim());
      setPage(1);
    }, 250);
    return () => clearTimeout(timer);
  }, [term]);
  const { activeOrg, session } = useWorkspace();
  const fetch = useServerFn(getSalesPerformance);
  const report = useQuery({
    queryKey: [
      "sales-performance",
      activeOrg.org_id,
      session.userId,
      activeOrg.role,
      activeOrg.custom_role,
      page,
      full,
      search,
    ],
    queryFn: () => fetch({ data: { orgId: activeOrg.org_id, page, size: full ? 25 : 5, search } }),
    placeholderData: keepPreviousData,
    refetchInterval: 30_000,
    retry: false,
  });
  if (report.isPending || (report.isFetching && report.isError))
    return report.fetchStatus === "paused" ? (
      <PreLeadLoading title="Loading sales performance…" paused />
    ) : (
      <ListSkeleton rows={4} layout="people" message="Loading sales performance…" />
    );
  if (report.isError)
    return (
      <div className="space-y-3 rounded-xl border bg-card p-4 text-sm">
        <p role="alert">
          {userErrorMessage(report.error, "We couldn’t load sales performance. Try again.")}
        </p>
        <Button size="sm" variant="outline" onClick={() => void report.refetch()}>
          Try again
        </Button>
      </div>
    );
  if (report.data.unavailable)
    return (
      <section className="space-y-2 rounded-xl border bg-card p-4">
        <h2 className="text-lg font-semibold">Household outreach</h2>
        <p className="text-sm text-muted-foreground">
          Outreach performance is unavailable in this workspace.
        </p>
      </section>
    );
  const { canViewTeam, trainingUnavailable } = report.data;
  const showTiming = full && canViewTeam;
  const personalMobile = full && !canViewTeam && activeOrg.role === "sales";
  const personalRow = personalMobile
    ? report.data.rows.find((row) => row.user_id === session.userId)
    : undefined;
  const personalTraining = personalRow?.training;
  const { rows, total } = report.data;
  const metrics = !showTiming
    ? activityMetrics
    : activity
      ? activityMetrics.slice(0, 5)
      : activityMetrics.filter(([key]) =>
          ["assigned", "followups", "interested", "converted"].includes(key),
        );
  const updating = report.isPlaceholderData || term.trim() !== search;
  return (
    <div className="space-y-5">
      {personalMobile && (
        <MobilePersonalSalesPerformance
          counts={personalRow}
          training={personalTraining}
          trainingUnavailable={trainingUnavailable}
          onTrainingDetails={
            personalRow && personalTraining
              ? () =>
                  setInspectMember({
                    name: personalRow.profile.name,
                    subtitle: "Salesperson training progress",
                    summary: personalTraining,
                  })
              : undefined
          }
        />
      )}
      {showTiming && (
        <MobileSalesPerformance
          rows={rows}
          total={total}
          page={page}
          term={term}
          search={search}
          updating={updating}
          trainingUnavailable={trainingUnavailable}
          onSearch={setTerm}
          onPage={setPage}
          onInspect={setInspectMember}
          elapsed={elapsed}
        />
      )}
      <section
        className={cn(
          "min-w-0 space-y-4 rounded-xl border bg-card p-3 sm:p-5",
          dashboardMobile && "space-y-2.5",
          (showTiming || personalMobile) && "hidden sm:block",
        )}
      >
        <div
          className={cn(
            "flex flex-wrap items-center justify-between gap-3",
            dashboardMobile && "gap-y-0",
          )}
        >
          <div>
            <h2 className="text-lg font-semibold">
              {canViewTeam ? "Household outreach" : "My household outreach"}
            </h2>
            <p className="text-xs text-muted-foreground" role="status">
              {updating
                ? "Updating results..."
                : canViewTeam
                  ? `${total} ${total === 1 ? "salesperson" : "salespeople"}${search ? " matching your search" : ""}`
                  : "Your current assignments and recorded outreach"}
            </p>
          </div>
          {showTiming && (
            <div className="relative w-full sm:w-64">
              <Search
                aria-hidden="true"
                className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
              />
              <input
                type="search"
                className="field w-full pl-9!"
                aria-label="Search salespeople"
                maxLength={100}
                placeholder="Search salespeople"
                value={term}
                onChange={(e) => setTerm(e.target.value)}
              />
            </div>
          )}
          {!full && (
            <Button
              variant={dashboardMobile ? "ghost" : "outline"}
              size="sm"
              className={dashboardMobile ? "min-h-11 px-2" : undefined}
              asChild
            >
              <Link to="/inbox" search={{ view: "performance" }}>
                {canViewTeam ? "View all performance" : "View my performance"}
              </Link>
            </Button>
          )}
        </div>
        {showTiming && rows.length > 0 && (
          <>
            {total > rows.length && (
              <p className="text-xs text-muted-foreground">Totals for this page</p>
            )}
            <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border bg-border sm:grid-cols-4">
              {(
                [
                  ["assigned", "Assigned", Home],
                  ["followups", "Follow-ups", Clock],
                  ["interested", "Interested", Star],
                  ["converted", "Converted", CheckCircle2],
                ] as const
              ).map(([key, label, Icon]) => (
                <div
                  key={key}
                  className={cn(
                    "bg-card px-4 py-3",
                    key === "converted" && "bg-primary text-primary-foreground",
                  )}
                >
                  <dt className="flex items-center gap-2 text-xs font-medium">
                    <Icon className="size-4" aria-hidden="true" />
                    {label}
                  </dt>
                  <dd className="mt-1 text-2xl font-semibold tabular-nums">
                    {rows.reduce((sum, row) => sum + Number(row[key]), 0)}
                  </dd>
                </div>
              ))}
            </dl>
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="hidden rounded-lg bg-muted p-1 md:flex">
                {["Results", "Activity"].map((label, i) => (
                  <button
                    key={label}
                    type="button"
                    aria-pressed={activity === !!i}
                    onClick={() => setActivity(!!i)}
                    className="rounded-md px-3 py-1.5 text-xs font-medium aria-pressed:bg-card aria-pressed:shadow-sm"
                  >
                    {label}
                  </button>
                ))}
              </div>
              <details className="max-w-md text-xs text-muted-foreground">
                <summary className="cursor-pointer py-2 md:text-right">How metrics work</summary>
                Counts reflect logged activity. Conversion credit starts at rollout. Average time to
                lead runs from assignment to conversion. Status averages include completed intervals
                only. Reassignment or rollback restarts timing. A dash means no measured interval.
              </details>
            </div>
          </>
        )}
        <div className="space-y-2.5 md:hidden">
          {report.data.rows.map((r) => {
            const trainingBadge = compactTrainingLabel(r.training);
            const metrics = [
              ["Assigned", r.assigned],
              ["Contacted", r.contacted],
              ["Visited", r.visited],
              ["Reached", r.hits],
              ["Follow-ups", r.followups],
              ["Interested", r.interested],
              ["Converted", r.converted],
              ...(showTiming ? [["Avg. to lead", elapsed(r.timing?.["conversion"])] as const] : []),
            ] as const;
            return (
              <div
                key={r.user_id}
                className={cn(
                  "rounded-xl border border-border/80 bg-muted/15 p-2.5",
                  dashboardMobile && "bg-card py-1.5",
                )}
              >
                <div className="flex items-center justify-between gap-2">
                  <Link
                    to="/inbox"
                    search={{ view: "assigned", owner: r.user_id }}
                    className={cn(
                      "flex min-w-0 items-center gap-2 text-sm font-semibold underline-offset-4 hover:underline",
                      dashboardMobile && "min-h-11",
                    )}
                  >
                    <ProfileAvatar
                      name={r.profile.name}
                      path={r.profile.avatarPath}
                      className="size-7 shrink-0"
                    />
                    <span className={dashboardMobile ? "[overflow-wrap:anywhere]" : "truncate"}>
                      {r.profile.name}
                    </span>
                  </Link>
                  {trainingUnavailable || !r.training || !trainingBadge ? (
                    <span className="text-xs text-muted-foreground">—</span>
                  ) : (
                    <button
                      type="button"
                      onClick={() =>
                        setInspectMember({
                          name: r.profile.name,
                          subtitle: "Salesperson training progress",
                          summary: r.training!,
                        })
                      }
                      className={cn(
                        "inline-flex shrink-0 items-center rounded-full focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
                        dashboardMobile && "min-h-11",
                      )}
                      aria-label={
                        dashboardMobile
                          ? `Training for ${r.profile.name}: ${trainingBadge.label}`
                          : undefined
                      }
                    >
                      <Badge
                        variant="secondary"
                        className={`cursor-pointer whitespace-nowrap text-[11px] hover:opacity-85 ${trainingBadge.tone}`}
                      >
                        {trainingBadge.label}
                      </Badge>
                    </button>
                  )}
                </div>
                {dashboardMobile ? (
                  <>
                    <dl className="grid grid-cols-3 divide-x rounded-lg bg-muted/45 py-1.5">
                      {metrics
                        .filter(([label]) => ["Assigned", "Contacted", "Converted"].includes(label))
                        .map(([label, val]) => (
                          <div key={label} className="min-w-0 px-2">
                            <dt className="text-[11px] text-muted-foreground [overflow-wrap:anywhere]">
                              {label}
                            </dt>
                            <dd className="text-sm font-semibold tabular-nums [overflow-wrap:anywhere]">
                              {val}
                            </dd>
                          </div>
                        ))}
                    </dl>
                    <details className="group">
                      <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 px-1 text-xs font-medium text-muted-foreground [&::-webkit-details-marker]:hidden">
                        More metrics<span className="sr-only"> for {r.profile.name}</span>
                        <ChevronDown
                          className="size-3.5 group-open:rotate-180"
                          aria-hidden="true"
                        />
                      </summary>
                      <dl className="grid grid-cols-2 gap-x-3 gap-y-2 border-t px-1 py-2">
                        {metrics
                          .filter(
                            ([label]) => !["Assigned", "Contacted", "Converted"].includes(label),
                          )
                          .map(([label, val]) => (
                            <div
                              key={label}
                              className="flex min-w-0 flex-wrap items-baseline justify-between gap-x-1"
                            >
                              <dt className="text-xs text-muted-foreground">{label}</dt>
                              <dd className="text-xs font-semibold tabular-nums">{val}</dd>
                            </div>
                          ))}
                      </dl>
                    </details>
                  </>
                ) : (
                  <div className="mt-2 grid grid-cols-2 gap-1.5 min-[440px]:grid-cols-4">
                    {metrics.map(([label, val]) => (
                      <div
                        key={label}
                        className="rounded-lg border border-border/60 bg-card px-2 py-1"
                      >
                        <p className="text-xs font-semibold tabular-nums text-foreground">{val}</p>
                        <p className="truncate text-[10px] text-muted-foreground">{label}</p>
                      </div>
                    ))}
                  </div>
                )}
                {showTiming && (
                  <details className="mt-2 text-xs">
                    <summary className="cursor-pointer py-2 font-medium">
                      Average time per status
                    </summary>
                    <StatusTimes timing={r.timing} />
                  </details>
                )}
              </div>
            );
          })}
        </div>
        <div className="hidden max-h-[32rem] overflow-auto rounded-lg border md:block">
          <table className="w-full text-left text-sm">
            <thead className="sticky top-0 z-10 bg-muted text-xs text-muted-foreground">
              <tr>
                {[
                  "Salesperson",
                  ...metrics.map(([, label]) => label),
                  ...(showTiming ? ["Avg. to lead"] : []),
                  "Training",
                  ...(showTiming ? ["Timing"] : []),
                ].map((label) => (
                  <th
                    key={label}
                    scope="col"
                    className="whitespace-nowrap border-b px-2 py-3 text-center font-medium first:text-left"
                  >
                    {label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => {
                const trainingBadge = compactTrainingLabel(r.training);
                const open = expanded === r.user_id;
                return (
                  <Fragment key={r.user_id}>
                    <tr className="border-b last:border-0 hover:bg-muted/30">
                      <td data-label="Salesperson" className="p-3 font-medium">
                        <Link
                          to="/inbox"
                          search={{ view: "assigned", owner: r.user_id }}
                          className="flex items-center gap-2 underline-offset-4 hover:underline"
                        >
                          <ProfileAvatar
                            name={r.profile.name}
                            path={r.profile.avatarPath}
                            className="size-7"
                          />
                          {r.profile.name}
                        </Link>
                      </td>
                      {metrics.map(([key, label]) => (
                        <td
                          key={key}
                          data-label={label}
                          className={cn(
                            "p-2 text-center tabular-nums",
                            !r[key] && "text-muted-foreground",
                            key === "converted" && "bg-primary/5 font-semibold text-primary",
                          )}
                        >
                          {r[key]}
                        </td>
                      ))}
                      {showTiming && (
                        <td className="whitespace-nowrap p-2 text-center tabular-nums">
                          {elapsed(r.timing?.["conversion"])}
                        </td>
                      )}
                      <td data-label="Training" className="p-2 text-center">
                        {trainingUnavailable || !r.training || !trainingBadge ? (
                          <span className="text-xs text-muted-foreground">—</span>
                        ) : (
                          <button
                            type="button"
                            onClick={() =>
                              setInspectMember({
                                name: r.profile.name,
                                subtitle: "Salesperson training progress",
                                summary: r.training!,
                              })
                            }
                            className="inline-flex items-center rounded-full focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                          >
                            <Badge
                              variant="secondary"
                              className={`cursor-pointer whitespace-nowrap hover:opacity-85 ${trainingBadge.tone}`}
                            >
                              {trainingBadge.label}
                            </Badge>
                          </button>
                        )}
                      </td>
                      {showTiming && (
                        <td className="text-center">
                          <Button
                            variant="ghost"
                            size="sm"
                            aria-label={`Average time per status for ${r.profile.name}`}
                            aria-expanded={open}
                            onClick={() => setExpanded(open ? null : r.user_id)}
                          >
                            <ChevronDown className={cn("size-4", open && "rotate-180")} />
                          </Button>
                        </td>
                      )}
                    </tr>
                    {showTiming && open && (
                      <tr className="border-b bg-muted/30">
                        <td colSpan={metrics.length + 4} className="p-4">
                          <p className="mb-3 text-xs font-semibold">Average time per status</p>
                          <StatusTimes timing={r.timing} />
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
        {showTiming && (total > 25 || page > 1) && (
          <div className="flex items-center justify-between gap-2">
            <Button
              variant="outline"
              disabled={updating || page === 1}
              onClick={() => setPage((p) => p - 1)}
            >
              Previous
            </Button>
            <span className="text-xs">Page {page}</span>
            <Button
              variant="outline"
              disabled={updating || page * 25 >= total}
              onClick={() => setPage((p) => p + 1)}
            >
              Next
            </Button>
          </div>
        )}
        {!report.data.rows.length && (
          <p className="text-sm text-muted-foreground">
            {canViewTeam
              ? search
                ? "No salespeople match your search."
                : "No salespeople have joined yet."
              : "Your performance is unavailable."}
          </p>
        )}
      </section>

      {full && (
        <section
          className={cn(
            "min-w-0 space-y-3 rounded-xl border bg-card p-4",
            (showTiming || personalMobile) && "hidden sm:block",
          )}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <GraduationCap className="size-5 text-primary" aria-hidden="true" />
              <h2 className="text-lg font-semibold">
                {canViewTeam ? "Sales training & certifications" : "My training & certifications"}
              </h2>
            </div>
            <Button variant="outline" size="sm" asChild>
              <Link to="/training">Open Training</Link>
            </Button>
          </div>
          {trainingUnavailable ? (
            <p className="text-xs text-muted-foreground">
              Apply migration{" "}
              <code className="rounded bg-muted px-1.5 py-0.5">0055_training.sql</code> to track
              course modules and quiz scores here.
            </p>
          ) : (
            <>
              <p className="text-xs text-muted-foreground">
                {canViewTeam
                  ? "Live module completion and quiz results per salesperson across Mass Save courses."
                  : "Your module completion and quiz results across Mass Save courses."}
              </p>
              <div className="max-h-[30rem] overflow-auto">
                <table className="mobile-record-cards w-full text-left text-sm">
                  <thead className="sticky top-0 bg-card">
                    <tr>
                      <th className="whitespace-nowrap border-b p-2 font-medium">Salesperson</th>
                      {TRAINING_COURSES.map((course) => (
                        <th key={course.id} className="whitespace-nowrap border-b p-2 font-medium">
                          {course.shortTitle}
                        </th>
                      ))}
                      <th className="whitespace-nowrap border-b p-2 text-right font-medium">
                        Attempts
                      </th>
                      <th className="whitespace-nowrap border-b p-2 text-right font-medium">
                        Details
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {report.data.rows.map((r) => {
                      const training = r.training;
                      return (
                        <tr key={r.user_id}>
                          <td data-label="Salesperson" className="p-2">
                            <div className="flex items-center gap-2">
                              <ProfileAvatar
                                name={r.profile.name}
                                path={r.profile.avatarPath}
                                className="size-7"
                              />
                              <span>{r.profile.name}</span>
                            </div>
                          </td>
                          {TRAINING_COURSES.map((course) => {
                            const st = training?.courses[course.id];
                            return (
                              <td key={course.id} data-label={course.shortTitle} className="p-2">
                                {!st ? (
                                  <span className="text-xs text-muted-foreground">—</span>
                                ) : st.passed ? (
                                  <div className="space-y-0.5">
                                    <Badge className="bg-emerald-500/15 text-emerald-700 dark:text-emerald-400">
                                      <CheckCircle2 className="mr-1 size-3" /> Passed (
                                      {st.bestScorePercent}%)
                                    </Badge>
                                    {st.lastSubmittedAt && (
                                      <p className="text-[11px] text-muted-foreground">
                                        {formatDate(st.lastSubmittedAt)}
                                      </p>
                                    )}
                                  </div>
                                ) : st.attemptsCount > 0 ? (
                                  <div className="space-y-0.5">
                                    <Badge
                                      variant="secondary"
                                      className="bg-amber-500/15 text-amber-700 dark:text-amber-400"
                                    >
                                      Last: {st.latestScorePercent}%
                                    </Badge>
                                    <p className="text-[11px] text-muted-foreground">
                                      {st.modulesCompleted}/{st.modulesTotal} modules
                                    </p>
                                  </div>
                                ) : st.modulesCompleted > 0 ? (
                                  <Badge variant="secondary">
                                    {st.modulesCompleted}/{st.modulesTotal} modules
                                  </Badge>
                                ) : (
                                  <span className="text-xs text-muted-foreground">Not started</span>
                                )}
                              </td>
                            );
                          })}
                          <td data-label="Attempts" className="p-2 text-right tabular-nums">
                            {training?.totalAttempts ?? 0}
                          </td>
                          <td data-label="Details" className="p-2 text-right">
                            {training && (
                              <Button
                                variant="ghost"
                                size="sm"
                                onClick={() =>
                                  setInspectMember({
                                    name: r.profile.name,
                                    subtitle: "Salesperson training progress",
                                    summary: training,
                                  })
                                }
                              >
                                <Eye className="size-4" /> Inspect
                              </Button>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              {!report.data.rows.length && (
                <p className="text-sm text-muted-foreground">
                  {search ? "No salespeople match your search." : "No salespeople have joined yet."}
                </p>
              )}
            </>
          )}
        </section>
      )}
      <TrainingInspectDialog member={inspectMember} onClose={() => setInspectMember(null)} />
    </div>
  );
}

type HouseholdStatusFilter = OutreachStatus | "converted" | "";

function HouseholdFilterOption({
  value,
  icon,
  children,
}: {
  value: string;
  icon: ReactNode;
  children: ReactNode;
}) {
  return (
    <DropdownMenuRadioItem value={value}>
      <span aria-hidden="true" className="household-filter-option-icon sm:hidden">
        {icon}
      </span>
      <span className="household-filter-option-label sm:contents">{children}</span>
      <Check className="household-filter-option-check size-4 sm:hidden" aria-hidden="true" />
    </DropdownMenuRadioItem>
  );
}

const householdPhoneQuery = "(max-width: 639px)";
function subscribeToHouseholdPhoneLayout(notify: () => void) {
  const media = window.matchMedia(householdPhoneQuery);
  media.addEventListener("change", notify);
  return () => media.removeEventListener("change", notify);
}
function isHouseholdPhoneLayout() {
  return window.matchMedia(householdPhoneQuery).matches;
}

export function AssignedHouseholds({
  initialOwner,
  initialSearch = "",
  initialStatus = "",
  initialRecord,
}: {
  initialOwner?: string | undefined;
  initialSearch?: string | undefined;
  initialStatus?: HouseholdStatusFilter | undefined;
  initialRecord?: string | undefined;
}) {
  const { activeOrg, isAdmin, hasPermission, session } = useWorkspace();
  const orgId = activeOrg.org_id;
  const phoneLayout = useSyncExternalStore(
    subscribeToHouseholdPhoneLayout,
    isHouseholdPhoneLayout,
    () => false,
  );
  const [archived, setArchived] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [assignTarget, setAssignTarget] = useState<{ id: string; address: string } | null>(null);
  const [outreachTarget, setOutreachTarget] = useState<HouseholdActionRecord | null>(null);
  const [moveTarget, setMoveTarget] = useState<{
    record: HouseholdActionRecord;
    direct: boolean;
  } | null>(null);
  const [detailsTarget, setDetailsTarget] = useState<
    | (HouseholdActionRecord & {
        is_prelead: boolean;
        source?: string | null;
        address?: string | null;
        email?: string | null;
        phone?: string | null;
        notes?: string | null;
        assigned_to?: string | null;
        created_at?: string;
      })
    | null
  >(null);
  const mobileDetailsTrigger = useRef<HTMLButtonElement | null>(null);
  const householdListTop = useRef<HTMLDivElement | null>(null);
  const [archiveReason, setArchiveReason] = useState("");
  const [deleteTarget, setDeleteTarget] = useState<HouseholdActionRecord | null>(null);
  const broad = isAdmin || activeOrg.custom_role === "manager"; // Server always enforces the effective scope.
  const personalSalesList = !broad && activeOrg.role === "sales";
  const navigate = useNavigate();
  const client = useQueryClient();
  const refresh = useRefreshSales();
  const loadNavigation = useServerFn(listAssignmentNavigation);
  const runExport = useServerFn(exportLeads);
  const runBulk = useServerFn(bulkCrmAction);
  const [page, setPage] = useState(1),
    [search, setSearch] = useState(initialSearch),
    [owner, setOwner] = useState(initialOwner ?? ""),
    [status, setStatus] = useState<HouseholdStatusFilter>(initialStatus),
    [recordId, setRecordId] = useState<string | undefined>(initialRecord);
  const [order, setOrder] = useState<HouseholdListOrder>("street");
  const [selected, setSelected] = useState<string[]>([]);
  const [settledSearch, setSettledSearch] = useState(initialSearch);
  useEffect(() => {
    if (!search || search === settledSearch) return;
    const timer = setTimeout(() => setSettledSearch(search), 250);
    return () => clearTimeout(timer);
  }, [search, settledSearch]);
  const canAssign = isAdmin;
  const canCreate = hasPermission("leads.create");
  const canDelete = hasPermission("leads.delete");
  const canBulk = canAssign || canDelete;
  const holdSelection = useHoldSelection(selected, setSelected, canBulk);
  const reviewContext: AssignmentNavigation | undefined =
    owner !== "unassigned" && (!broad || owner)
      ? {
          owner: broad ? owner : "mine",
          ...(search ? { search } : {}),
          ...(status ? { status } : {}),
        }
      : undefined;
  const startReview = useMutation({
    mutationFn: async (assignment: AssignmentNavigation) => {
      const records = await client.fetchQuery({
        queryKey: ["property-assignments", orgId, "navigation", assignment],
        queryFn: () => loadNavigation({ data: { orgId, navigation: assignment } }),
      });
      if (!records[0]) {
        toast.info("No households match the current filters.");
        return;
      }
      await navigate({
        to: "/leads/$leadId",
        params: { leadId: records[0].id },
        search: { assignment },
      });
    },
    onError: (error) =>
      toast.error(userErrorMessage(error, "We couldn’t save the household change. Try again.")),
  });
  const exportMutation = useMutation({
    mutationFn: () =>
      runExport({
        data: {
          orgId,
          mode: "inbox",
          inboxTab: "pending",
          ...(search ? { search } : {}),
        },
      }),
    onSuccess: ({ csv, count }) => {
      downloadCsv(`zerogrid-households-${dashboardDay()}.csv`, csv);
      toast.success(`Exported ${count} ${countLabel(count, "lead")}`);
    },
    onError: () => toast.error("Could not export leads"),
  });
  const deleteMutation = useMutation({
    mutationFn: (id: string) =>
      runBulk({
        data: {
          orgId,
          action: "archive",
          ...(archiveReason.trim() ? { archiveReason: archiveReason.trim() } : {}),
          targets: [{ kind: "inquiry", id }],
        },
      }),
    onSuccess: (_res, id) => {
      toast.success("Pre-lead archived.");
      setDeleteTarget(null);
      if (detailsTarget?.id === id) setDetailsTarget(null);
      refresh(orgId, id);
    },
    onError: (err) =>
      toast.error(userErrorMessage(err, "We couldn’t archive this pre-lead. Try again.")),
  });
  const { data: members } = useOrgMembers(orgId);
  const filterAssignees = members?.filter(
    (member) => member.status === "active" && (!isAdmin || member.user_id !== session.userId),
  );
  const query = useQuery({
    ...householdListOptions(orgId, session.userId, page, search, owner, status, recordId, order),
    enabled: !archived && search === settledSearch,
    refetchInterval: 30_000,
  });
  // Keep Sales field labels intact. Admins resolve assessor names on opening details.
  const fieldOwners = useParcelOwners(
    orgId,
    session.userId,
    archived || broad
      ? []
      : (query.data?.rows ?? []).flatMap((row) => (row.property_key ? [row.property_key] : [])),
  );
  const headerUtilities = (
    <div className="flex flex-wrap items-center gap-2">
      {!broad && (
        <Button size="sm" variant="outline" className="min-h-11 sm:min-h-9 md:hidden" asChild>
          <Link to="/tasks">My tasks</Link>
        </Button>
      )}
      {reviewContext && (
        <Button
          size="sm"
          variant="outline"
          className="h-9"
          disabled={startReview.isPending}
          onClick={() => startReview.mutate(reviewContext)}
        >
          <PendingLabel pending={startReview.isPending} label="Opening assignments…">
            Start review
          </PendingLabel>
        </Button>
      )}
      {canCreate ? (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              size="sm"
              variant="outline"
              className="h-9 gap-1.5"
              disabled={exportMutation.isPending}
            >
              <FileSpreadsheet className="size-3.5" aria-hidden="true" />
              <span>{exportMutation.isPending ? "Exporting…" : "Import / Export"}</span>
              <ChevronDown className="size-3.5 opacity-60" aria-hidden="true" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-44">
            <DropdownMenuItem onClick={() => setImportOpen(true)}>
              <Upload className="size-4" aria-hidden="true" />
              <span>Import CSV</span>
            </DropdownMenuItem>
            <DropdownMenuItem
              disabled={exportMutation.isPending}
              onClick={() => exportMutation.mutate()}
            >
              <Download className="size-4" aria-hidden="true" />
              <span>Export CSV</span>
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      ) : (
        <Button
          size="sm"
          variant="outline"
          className="h-9 gap-1.5"
          disabled={exportMutation.isPending}
          onClick={() => exportMutation.mutate()}
        >
          <Download className="size-3.5" aria-hidden="true" />
          <span>{exportMutation.isPending ? "Exporting…" : "Export CSV"}</span>
        </Button>
      )}
      {canDelete && (
        <TooltipProvider delayDuration={150}>
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                type="button"
                size="icon"
                variant="outline"
                className="size-9 shrink-0"
                aria-label="Archive"
                onClick={() => {
                  setArchived(true);
                  setSelected([]);
                }}
              >
                <Archive className="size-4" aria-hidden="true" />
              </Button>
            </TooltipTrigger>
            <TooltipContent>Archive</TooltipContent>
          </Tooltip>
        </TooltipProvider>
      )}
    </div>
  );
  if (archived)
    return (
      <ArchivedLeads
        orgId={orgId}
        preleads
        householdArchive
        onBack={() => setArchived(false)}
        backLabel="Back to households"
      />
    );
  const rows = query.data?.rows ?? [];
  const pageStreetCounts = new Map<string, number>();
  for (const row of rows) {
    if (row.streetGroup)
      pageStreetCounts.set(
        row.streetGroup.key,
        (pageStreetCounts.get(row.streetGroup.key) ?? 0) + 1,
      );
  }
  const allRowsSelected = rows.length > 0 && rows.every((r) => selected.includes(r.id));
  const someRowsSelected = !allRowsSelected && rows.some((r) => selected.includes(r.id));
  return (
    <div ref={householdListTop} className="mx-auto max-w-7xl space-y-4 p-4 pb-20 md:p-5">
      <div className="household-list-toolbar flex flex-col gap-2 lg:flex-row lg:items-center lg:justify-between">
        <div className="max-sm:contents sm:flex sm:min-w-0 sm:flex-wrap sm:items-center sm:gap-1.5">
          <div className="household-list-search relative min-w-0 sm:w-64 lg:w-[clamp(20rem,34vw,30rem)]">
            <Search
              aria-hidden="true"
              className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground"
            />
            <Input
              className="h-8 rounded-md border-border bg-card pl-8 text-xs shadow-none focus-visible:ring-2 max-sm:rounded-xl lg:h-11 lg:pl-9 lg:text-sm"
              aria-label="Search households"
              placeholder="Search households…"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                if (!e.target.value) setSettledSearch("");
                setRecordId(undefined);
                setPage(1);
                setSelected([]);
              }}
            />
          </div>
          <div className="household-list-filters flex shrink-0 items-center gap-1.5">
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  size="icon"
                  variant={status ? "default" : "outline"}
                  className="household-filter-trigger size-8"
                  data-filter-active={Boolean(status) || undefined}
                  title="Filter by status"
                  aria-label={`Filter by status${status ? ": " + status : ""}`}
                >
                  <ListFilter className="size-4 max-sm:hidden" aria-hidden="true" />
                  <span className="sm:hidden">Status</span>
                  <ChevronDown className="size-3.5 sm:hidden" aria-hidden="true" />
                  {status && (
                    <span
                      className="size-1.5 shrink-0 rounded-full bg-current sm:hidden"
                      aria-hidden="true"
                    />
                  )}
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent
                align="start"
                className="household-filter-menu max-h-80 overflow-y-auto"
              >
                <DropdownMenuLabel className="household-filter-menu-heading">
                  <span className="hidden sm:inline">Status</span>
                  <span className="sm:hidden">Filter by status</span>
                  <span className="household-filter-menu-help sm:hidden">
                    Show households by contact outcome or whether they’ve been converted.
                  </span>
                </DropdownMenuLabel>
                <DropdownMenuRadioGroup
                  value={status}
                  onValueChange={(value) => {
                    setStatus(value as HouseholdStatusFilter);
                    setPage(1);
                    setSelected([]);
                  }}
                >
                  <HouseholdFilterOption value="" icon={<Home className="size-4" />}>
                    All statuses
                  </HouseholdFilterOption>
                  <HouseholdFilterOption value="converted" icon={<StatusIcon status="converted" />}>
                    Converted
                  </HouseholdFilterOption>
                  {OUTREACH_STATUSES.map((value) => (
                    <HouseholdFilterOption
                      key={value}
                      value={value}
                      icon={<StatusIcon status={value} />}
                    >
                      {OUTREACH_LABELS[value]}
                    </HouseholdFilterOption>
                  ))}
                </DropdownMenuRadioGroup>
              </DropdownMenuContent>
            </DropdownMenu>
            {broad && (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    size="icon"
                    variant={owner ? "default" : "outline"}
                    className="household-filter-trigger size-8"
                    data-filter-active={Boolean(owner) || undefined}
                    title="Filter by owner"
                    aria-label="Filter by owner"
                  >
                    <UsersRound className="size-4 max-sm:hidden" aria-hidden="true" />
                    <span className="sm:hidden">Assignee</span>
                    <ChevronDown className="size-3.5 sm:hidden" aria-hidden="true" />
                    {owner && (
                      <span
                        className="size-1.5 shrink-0 rounded-full bg-current sm:hidden"
                        aria-hidden="true"
                      />
                    )}
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent
                  align="start"
                  className="household-filter-menu max-h-80 overflow-y-auto"
                >
                  <DropdownMenuLabel className="household-filter-menu-heading">
                    <span className="sm:hidden">Filter by assignee</span>
                    <span className="hidden sm:inline">Owner</span>
                    <span className="household-filter-menu-help sm:hidden">
                      Show households assigned to a team member, or find unassigned households.
                    </span>
                  </DropdownMenuLabel>
                  <DropdownMenuRadioGroup
                    value={owner}
                    onValueChange={(value) => {
                      setOwner(value);
                      setPage(1);
                      setSelected([]);
                    }}
                  >
                    <HouseholdFilterOption value="" icon={<UsersRound className="size-4" />}>
                      <span className="sm:hidden">All households</span>
                      <span className="hidden sm:inline">All owners</span>
                    </HouseholdFilterOption>
                    {isAdmin && (
                      <HouseholdFilterOption
                        value={session.userId}
                        icon={<UserRound className="size-4" />}
                      >
                        My assignments
                      </HouseholdFilterOption>
                    )}
                    <HouseholdFilterOption
                      value="unassigned"
                      icon={<UserRoundMinus className="size-4" />}
                    >
                      Unassigned
                    </HouseholdFilterOption>
                    {Boolean(filterAssignees?.length) && (
                      <DropdownMenuLabel className="household-filter-team-label sm:hidden">
                        Team members
                      </DropdownMenuLabel>
                    )}
                    {filterAssignees?.map((member) => (
                      <HouseholdFilterOption
                        key={member.user_id}
                        value={member.user_id}
                        icon={<UserRound className="size-4" />}
                      >
                        {member.full_name || member.email}
                      </HouseholdFilterOption>
                    ))}
                  </DropdownMenuRadioGroup>
                </DropdownMenuContent>
              </DropdownMenu>
            )}
          </div>
        </div>
        <div className="max-sm:contents sm:flex sm:flex-wrap sm:items-center sm:justify-between sm:gap-2 lg:shrink-0 lg:justify-end">
          {!query.isPending && !query.isError && !query.data?.unavailable && (
            <p
              className="household-list-count shrink-0 whitespace-nowrap text-xs tabular-nums text-muted-foreground"
              aria-label={`${query.data.total} households · Page ${page}`}
            >
              {query.data.total.toLocaleString()}
              <span className="sm:hidden"> {countLabel(query.data.total, "household")}</span>
              <span className="hidden sm:inline">
                {" "}
                {countLabel(query.data.total, "household")} · Page {page}
              </span>
            </p>
          )}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant="outline"
                size="sm"
                aria-label="Sort households"
                className="household-list-sort min-h-11 gap-1.5 px-2.5 text-xs shadow-none sm:min-h-9"
              >
                <ArrowDownAZ className="size-4" aria-hidden="true" />
                <span>{order === "street" ? "Street order" : "Newest added"}</span>
                <ChevronDown className="size-3.5 opacity-60" aria-hidden="true" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="household-filter-menu w-48">
              <DropdownMenuLabel className="household-filter-menu-heading">
                Sort households
                <span className="household-filter-menu-help sm:hidden">
                  Street order groups by town, street and house number.
                </span>
              </DropdownMenuLabel>
              <DropdownMenuRadioGroup
                value={order}
                onValueChange={(value) => {
                  setOrder(value === "newest" ? "newest" : "street");
                  setPage(1);
                  setSelected([]);
                }}
              >
                <HouseholdFilterOption value="street" icon={<MapPin className="size-4" />}>
                  Street order
                </HouseholdFilterOption>
                <HouseholdFilterOption value="newest" icon={<Clock className="size-4" />}>
                  Newest added
                </HouseholdFilterOption>
              </DropdownMenuRadioGroup>
            </DropdownMenuContent>
          </DropdownMenu>
          {(status || owner) && (
            <Button
              className="household-clear-filters sm:hidden"
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => {
                setStatus("");
                setOwner("");
                setPage(1);
                setSelected([]);
              }}
            >
              Clear filters
            </Button>
          )}
          <div className="hidden sm:block">{headerUtilities}</div>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                size="icon"
                variant="ghost"
                className="household-list-utilities size-11 w-auto gap-1.5 px-2.5 sm:hidden"
                aria-label="More household list actions"
              >
                <MoreHorizontal className="size-4" aria-hidden="true" />
                <span>More</span>
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent
              align="end"
              className="w-48 max-h-[var(--radix-dropdown-menu-content-available-height)] overflow-y-auto sm:hidden [&_[role=menuitem]]:min-h-11"
            >
              <DropdownMenuLabel>List actions</DropdownMenuLabel>
              {canCreate && (
                <DropdownMenuItem onClick={() => setImportOpen(true)}>
                  <Upload className="size-4" />
                  Import CSV
                </DropdownMenuItem>
              )}
              <DropdownMenuItem
                disabled={exportMutation.isPending}
                onClick={() => exportMutation.mutate()}
              >
                <Download className="size-4" />
                {exportMutation.isPending ? "Exporting…" : "Export CSV"}
              </DropdownMenuItem>
              {canDelete && (
                <DropdownMenuItem
                  onClick={() => {
                    setArchived(true);
                    setSelected([]);
                  }}
                >
                  <Archive className="size-4" />
                  Archive
                </DropdownMenuItem>
              )}
              {!broad && (
                <DropdownMenuItem asChild>
                  <Link to="/tasks">My tasks</Link>
                </DropdownMenuItem>
              )}
              {reviewContext && (
                <DropdownMenuItem
                  disabled={startReview.isPending}
                  onClick={() => startReview.mutate(reviewContext)}
                >
                  Start review
                </DropdownMenuItem>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>

      {recordId && (
        <div className="flex items-center justify-between gap-2 rounded-lg border border-border bg-muted/40 px-3 py-2 text-xs">
          <span>Showing selected household record.</span>
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="h-7 px-2.5 text-xs"
            onClick={() => setRecordId(undefined)}
          >
            Show all households
          </Button>
        </div>
      )}

      {query.isPending || (query.isFetching && query.isError) ? (
        query.fetchStatus === "paused" ? (
          <PreLeadLoading title="Loading households…" paused />
        ) : (
          <ListSkeleton message="Loading households…" />
        )
      ) : query.isError ? (
        <div className="space-y-3 rounded-xl border bg-card p-4 text-sm">
          <p role="alert">
            {userErrorMessage(query.error, "We couldn’t load the household list. Try again.")}
          </p>
          <Button size="sm" variant="outline" onClick={() => void query.refetch()}>
            Try again
          </Button>
        </div>
      ) : query.data.unavailable ? (
        <p>Apply migration 0026 to enable household tracking.</p>
      ) : (
        <>
          {!rows.length && (
            <div className="rounded-xl border border-dashed bg-card p-8 text-center text-sm text-muted-foreground">
              {search || status || owner
                ? "No households match these filters."
                : "No households yet. An admin can assign properties from the map, import a CSV, or receive website inquiries."}
            </div>
          )}

          {canBulk && !!rows.length && selected.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 rounded-xl border border-border bg-card px-3 py-1.5 shadow-xs">
              <label className="inline-flex h-8 cursor-pointer items-center gap-2 text-xs font-medium">
                <input
                  type="checkbox"
                  className="size-4 accent-primary"
                  checked={allRowsSelected}
                  ref={(el) => {
                    if (el) el.indeterminate = someRowsSelected;
                  }}
                  onChange={(e) => setSelected(e.target.checked ? rows.map((r) => r.id) : [])}
                />
                <span>{selected.length} selected</span>
              </label>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="text-muted-foreground sm:hidden"
                onClick={() => setSelected([])}
              >
                Clear selection
              </Button>
              <div className="ml-auto flex flex-wrap items-center gap-1.5">
                {canAssign && (
                  <AssignHouseholds
                    leadIds={selected}
                    label={`Assign (${selected.length})`}
                    className="h-8 min-h-8 px-2.5 text-xs"
                    onDone={() => setSelected([])}
                  />
                )}
                {canDelete && (
                  <BulkActions
                    compact
                    orgId={orgId}
                    targets={selected.map((id) => ({ kind: "lead", id }))}
                    actions={["archive"]}
                    onDone={() => setSelected([])}
                  />
                )}
              </div>
            </div>
          )}

          {!!rows.length && (
            <div className="household-list-surface overflow-hidden rounded-lg border border-border bg-card">
              <Table
                mobileLayout="cards"
                className="household-list-table"
                data-household-order={order}
              >
                <TableHeader>
                  <TableRow>
                    {canBulk && (
                      <TableHead className="w-10">
                        <input
                          type="checkbox"
                          aria-label="Select households on this page"
                          className="size-4 accent-primary"
                          checked={allRowsSelected}
                          ref={(el) => {
                            if (el) el.indeterminate = someRowsSelected;
                          }}
                          onChange={(e) =>
                            setSelected(e.target.checked ? rows.map((r) => r.id) : [])
                          }
                        />
                      </TableHead>
                    )}
                    <TableHead>Name</TableHead>
                    <TableHead>Contact</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>Owner</TableHead>
                    <TableHead className="text-right">Created</TableHead>
                    <TableHead className="text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rows.flatMap((row, index) => {
                    const displayName = fieldOwners?.[row.property_key ?? ""] || row.name;
                    const { tags, text } = parseInquiryDetails(row.notes);
                    const directInquiry = isInquiryLead(row.source);
                    const interested = canMoveHouseholdToLeads(row.outreach_status);
                    const canQualify = row.is_prelead && hasPermission("inbox.qualify");
                    const canMoveDirect = directInquiry && Boolean(row.email || row.phone);
                    const canMove = canQualify && (interested || canMoveDirect);
                    const canEdit = row.is_prelead && hasPermission("leads.edit");
                    const canEstimate =
                      preLeadEstimateGenerationEnabled &&
                      row.is_prelead &&
                      hasPermission("proposals.view");
                    const showInlineAssign = canAssign && !row.assigned_to && !interested;
                    const overflowItems = {
                      changeOwner: canAssign && (Boolean(row.assigned_to) || interested),
                      editStatus: canEdit && interested,
                      estimate: canEstimate,
                      remove: row.is_prelead && canDelete,
                    };
                    const hasNotes = tags.length > 0 || Boolean(text);
                    const duplicateAddress =
                      row.address?.trim().toLowerCase() === displayName.trim().toLowerCase();
                    const ownAssignment = row.assigned_to === session.userId;
                    const canTrack =
                      (isAdmin || activeOrg.role === "sales") &&
                      row.is_prelead &&
                      Boolean(row.property_key) &&
                      ownAssignment &&
                      row.outreach_status !== "not_interested";
                    const hasOverflow =
                      overflowItems.changeOwner ||
                      overflowItems.editStatus ||
                      overflowItems.estimate ||
                      overflowItems.remove;
                    const hasPrimaryActions =
                      showInlineAssign || (canEdit && !interested) || canMove;
                    const hasMobileMenu = hasOverflow || hasNotes || canBulk;
                    const streetGroup = order === "street" ? row.streetGroup : null;
                    const showStreet =
                      streetGroup && rows[index - 1]?.streetGroup?.key !== streetGroup.key;
                    const endsStreet =
                      streetGroup && rows[index + 1]?.streetGroup?.key !== streetGroup.key;
                    const streetPageCount = streetGroup
                      ? (pageStreetCounts.get(streetGroup.key) ?? 0)
                      : 0;
                    return [
                      ...(showStreet && streetGroup
                        ? [
                            <TableRow
                              key={"street:" + streetGroup.key}
                              className="household-street-heading bg-muted/50 hover:bg-muted/50"
                            >
                              <TableCell
                                colSpan={canBulk ? 7 : 6}
                                className="household-street-heading-cell px-3 py-2.5"
                              >
                                <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                                  <div className="household-street-title flex min-w-0 flex-wrap items-baseline gap-x-2">
                                    <h3 className="min-w-0 break-words text-base font-semibold leading-tight text-foreground [overflow-wrap:anywhere]">
                                      {streetGroup.street}
                                    </h3>
                                    <span className="text-xs text-muted-foreground">
                                      {streetGroup.town}
                                    </span>
                                  </div>
                                  <span className="household-street-count shrink-0 rounded-full border border-border bg-card px-2.5 py-1 text-xs font-semibold tabular-nums text-foreground">
                                    {streetPageCount < streetGroup.total
                                      ? streetPageCount + " of "
                                      : ""}
                                    {streetGroup.total} {countLabel(streetGroup.total, "household")}
                                  </span>
                                </div>
                              </TableCell>
                            </TableRow>,
                          ]
                        : []),
                      <TableRow
                        key={row.id}
                        {...holdSelection(row.id)}
                        onClick={(event) => {
                          const target = event.target;
                          if (
                            !phoneLayout ||
                            event.defaultPrevented ||
                            !(target instanceof Element) ||
                            !event.currentTarget.contains(target) ||
                            target.closest(
                              "a, button, input, select, textarea, label, summary, [role=button], [role=menuitem], [role=checkbox], [contenteditable]",
                            )
                          )
                            return;
                          // Keep the name button as the keyboard and return-focus target.
                          mobileDetailsTrigger.current =
                            event.currentTarget.querySelector<HTMLButtonElement>(
                              ".household-name-action",
                            );
                          setDetailsTarget(row);
                        }}
                        data-street-row={streetGroup ? (endsStreet ? "last" : "middle") : undefined}
                        data-mobile-selected={selected.includes(row.id) || undefined}
                        data-mobile-actions={
                          hasPrimaryActions || canTrack || hasMobileMenu || undefined
                        }
                        style={
                          {
                            "--household-status": HOUSEHOLD_MAP_STATUS[householdMarker(row)],
                          } as CSSProperties
                        }
                        className="household-status-row"
                      >
                        {canBulk && (
                          <TableCell className="household-select">
                            <input
                              type="checkbox"
                              aria-label={`Select ${row.name}`}
                              className="size-4 accent-primary"
                              checked={selected.includes(row.id)}
                              onChange={(e) =>
                                setSelected((ids) =>
                                  e.target.checked
                                    ? [...ids, row.id]
                                    : ids.filter((id) => id !== row.id),
                                )
                              }
                            />
                          </TableCell>
                        )}
                        <TableCell className="household-name sm:min-w-48 font-medium">
                          <div className="max-w-72 space-y-1.5">
                            <div className="household-title flex items-start gap-2">
                              <button
                                type="button"
                                data-selection-target
                                className="household-name-action flex min-w-0 flex-1 items-center gap-2 break-words text-left font-medium text-foreground hover:underline max-sm:focus-visible:outline max-sm:focus-visible:outline-2 max-sm:focus-visible:outline-ring"
                                onClick={(event) => {
                                  mobileDetailsTrigger.current = window.matchMedia(
                                    "(max-width: 639px)",
                                  ).matches
                                    ? event.currentTarget
                                    : null;
                                  setDetailsTarget(row);
                                }}
                              >
                                <span className="min-w-0">
                                  <span
                                    className="block whitespace-normal [overflow-wrap:anywhere] sm:truncate sm:whitespace-normal"
                                    title={displayName}
                                  >
                                    {displayName}
                                  </span>
                                  {row.address && !duplicateAddress && (
                                    <span
                                      className="block [overflow-wrap:anywhere] text-xs font-normal text-muted-foreground sm:hidden"
                                      title={row.address}
                                    >
                                      {row.address}
                                    </span>
                                  )}
                                </span>
                                <span className="household-details-cue sm:hidden">
                                  <span className="sr-only">Details</span>
                                  <ChevronRight className="size-4" aria-hidden="true" />
                                </span>
                              </button>
                            </div>
                            {row.address && (
                              <p
                                className="hidden truncate text-[11px] font-normal text-muted-foreground sm:block"
                                title={row.address}
                              >
                                {row.address}
                              </p>
                            )}
                            <div className="household-labels flex flex-wrap items-center gap-1.5">
                              {row.source === "website" ? (
                                <Badge
                                  variant="outline"
                                  className="gap-1 border-primary/25 bg-brand-soft py-0 text-[10px] font-medium text-primary"
                                >
                                  <Globe className="size-3" aria-hidden="true" />
                                  Website Inquiry
                                </Badge>
                              ) : directInquiry ? (
                                <Badge
                                  variant="outline"
                                  className="bg-muted/50 py-0 text-[10px] font-medium text-muted-foreground"
                                >
                                  Imported
                                </Badge>
                              ) : null}
                              {row.property_unit?.startsWith("unit:") &&
                                row.property_unit.slice(5) && (
                                  <span className="rounded-full bg-muted px-2 py-0.5 text-xs font-medium">
                                    Unit {row.property_unit.slice(5)}
                                  </span>
                                )}
                            </div>
                          </div>
                        </TableCell>
                        <TableCell className="household-contact text-xs text-muted-foreground">
                          <div className="flex flex-col gap-1">
                            {row.email && (
                              <a
                                href={`mailto:${row.email}`}
                                className="inline-flex items-center gap-1 break-all hover:text-foreground hover:underline"
                              >
                                <Mail className="size-3.5 shrink-0" aria-hidden="true" />
                                {row.email}
                              </a>
                            )}
                            {row.phone && (
                              <a
                                href={`tel:${row.phone}`}
                                className="inline-flex items-center gap-1 hover:text-foreground hover:underline"
                              >
                                <Phone className="size-3.5 shrink-0" aria-hidden="true" />
                                {row.phone}
                              </a>
                            )}
                            {!row.email && !row.phone && (
                              <span className="text-muted-foreground/75">No contact details</span>
                            )}
                          </div>
                        </TableCell>
                        <TableCell className="household-status">
                          <HouseholdStatus record={row} />
                          {canTrack && (
                            <Button
                              variant="outline"
                              size="sm"
                              className="hidden sm:inline-flex"
                              asChild
                            >
                              <Link
                                to="/inbox"
                                search={{ view: "properties", record: row.id }}
                                aria-label={`Start tracking to ${row.address || row.name}`}
                              >
                                <MapPin /> Start tracking
                              </Link>
                            </Button>
                          )}
                        </TableCell>
                        <TableCell
                          className={cn(
                            "household-owner text-xs text-muted-foreground",
                            personalSalesList && "household-owner-personal",
                          )}
                        >
                          {row.assigned_to ? (
                            <span className="inline-flex min-w-0 items-center gap-1.5">
                              <AssigneeAvatars
                                label="Owner"
                                compactMobileName={phoneLayout}
                                people={[{ ...row.owner, id: row.assigned_to }]}
                              />
                            </span>
                          ) : (
                            <span className="inline-flex items-center rounded-md border border-dashed border-border px-1.5 py-0.5 text-[11px] font-medium text-muted-foreground">
                              Unassigned
                            </span>
                          )}
                        </TableCell>
                        <TableCell className="household-created text-right text-xs tabular-nums text-muted-foreground">
                          {formatDate(row.created_at)}
                        </TableCell>
                        <TableCell className="household-actions">
                          <div className="flex flex-wrap items-center justify-end gap-2 sm:flex-nowrap">
                            {(hasNotes ||
                              canTrack ||
                              showInlineAssign ||
                              (canEdit && !interested) ||
                              canMove) && (
                              <div
                                className={cn(
                                  "household-primary-actions flex items-center gap-1.5",
                                  !canTrack && !hasPrimaryActions && "max-sm:hidden",
                                  canTrack && !hasNotes && !hasPrimaryActions && "sm:hidden",
                                )}
                              >
                                {tags.length > 0 || text ? (
                                  <Popover>
                                    <PopoverTrigger asChild>
                                      <Button
                                        type="button"
                                        variant="ghost"
                                        size="icon"
                                        className="hidden size-8 shrink-0 text-muted-foreground hover:text-foreground sm:inline-flex"
                                        aria-label={`View notes for ${displayName}`}
                                        title="View notes"
                                      >
                                        <StickyNote className="size-4" aria-hidden="true" />
                                      </Button>
                                    </PopoverTrigger>
                                    <PopoverContent
                                      align="start"
                                      className="w-80 space-y-3 text-xs"
                                      aria-label={`Notes for ${displayName}`}
                                    >
                                      <h3 className="text-sm font-semibold">Household notes</h3>
                                      {tags.length > 0 && (
                                        <div className="flex flex-wrap gap-1.5">
                                          {tags.map((tag, i) => (
                                            <span
                                              key={i}
                                              className="inline-flex items-center rounded-md border border-border/60 bg-card px-2 py-0.5 text-[11px] font-medium text-foreground/85"
                                            >
                                              {tag}
                                            </span>
                                          ))}
                                        </div>
                                      )}
                                      {text && (
                                        <p className="whitespace-pre-line leading-relaxed text-foreground/90">
                                          {text}
                                        </p>
                                      )}
                                    </PopoverContent>
                                  </Popover>
                                ) : (
                                  <span
                                    aria-hidden="true"
                                    className="hidden size-8 shrink-0 sm:block"
                                  />
                                )}
                                {showInlineAssign && (
                                  <Button
                                    size="sm"
                                    className="h-8 gap-1.5 px-2.5 text-xs"
                                    onClick={() =>
                                      setAssignTarget({
                                        id: row.id,
                                        address: row.address || row.name,
                                      })
                                    }
                                  >
                                    <UserRoundPlus className="size-3.5" aria-hidden="true" />
                                    <span className="sm:hidden">Assign</span>
                                    <span className="hidden sm:inline">Assign owner</span>
                                  </Button>
                                )}
                                {canEdit && !interested && (
                                  <Button
                                    size="sm"
                                    variant="outline"
                                    className="household-log-contact h-8 shrink-0 px-2 text-xs sm:w-36 sm:px-2.5"
                                    onClick={() => setOutreachTarget(row)}
                                  >
                                    Log contact
                                  </Button>
                                )}
                                {canMove && (
                                  <Button
                                    size="sm"
                                    className="h-8 shrink-0 px-2 text-xs sm:w-36 sm:px-2.5"
                                    onClick={() =>
                                      setMoveTarget({ record: row, direct: !interested })
                                    }
                                  >
                                    Convert to Lead
                                  </Button>
                                )}
                                {canTrack && (
                                  <Button
                                    variant="ghost"
                                    size="sm"
                                    className="household-track sm:hidden"
                                    asChild
                                  >
                                    <Link
                                      to="/inbox"
                                      search={{ view: "properties", record: row.id }}
                                      aria-label={"Start tracking to " + (row.address || row.name)}
                                    >
                                      <MapPin aria-hidden="true" /> Start tracking
                                    </Link>
                                  </Button>
                                )}
                              </div>
                            )}
                            {(showInlineAssign || (canEdit && !interested) || canMove) && (
                              <span
                                className="hidden h-4 w-px bg-border/80 lg:block"
                                aria-hidden="true"
                              />
                            )}
                            <div className="household-secondary-actions ml-auto flex shrink-0 items-center gap-1">
                              <Button
                                type="button"
                                size="sm"
                                variant="ghost"
                                className="hidden h-8 px-2.5 text-xs text-muted-foreground hover:text-foreground sm:inline-flex"
                                onClick={() => setDetailsTarget(row)}
                                aria-label={`Details for ${displayName}`}
                                title="Details"
                              >
                                <span className="hidden sm:inline">Details</span>
                              </Button>
                              {hasMobileMenu && (
                                <DropdownMenu>
                                  <DropdownMenuTrigger asChild>
                                    <Button
                                      type="button"
                                      size="icon"
                                      variant="ghost"
                                      className={cn(
                                        "household-row-more size-8 shrink-0 text-muted-foreground hover:text-foreground",
                                        !hasOverflow && "sm:hidden",
                                      )}
                                      aria-label={`More actions for ${row.name}`}
                                    >
                                      <MoreHorizontal className="size-4" aria-hidden="true" />
                                      <span className="sr-only">More</span>
                                    </Button>
                                  </DropdownMenuTrigger>
                                  <DropdownMenuContent
                                    align="end"
                                    className={cn(
                                      "w-44 max-sm:w-48 max-sm:[&_[role=menuitem]]:min-h-11",
                                      !hasOverflow && "sm:hidden",
                                    )}
                                  >
                                    {hasNotes && (
                                      <DropdownMenuItem
                                        className="sm:hidden"
                                        onSelect={() => {
                                          mobileDetailsTrigger.current = null;
                                          setDetailsTarget(row);
                                        }}
                                      >
                                        <StickyNote className="size-4" aria-hidden="true" />
                                        <span>View details and notes</span>
                                      </DropdownMenuItem>
                                    )}
                                    {canBulk && (
                                      <DropdownMenuItem
                                        className="sm:hidden"
                                        onSelect={() =>
                                          setSelected((ids) =>
                                            ids.includes(row.id)
                                              ? ids.filter((id) => id !== row.id)
                                              : [...ids, row.id],
                                          )
                                        }
                                      >
                                        <CheckSquare className="size-4" aria-hidden="true" />
                                        <span>
                                          {selected.includes(row.id)
                                            ? "Deselect household"
                                            : "Select household"}
                                        </span>
                                      </DropdownMenuItem>
                                    )}
                                    {overflowItems.editStatus && (
                                      <DropdownMenuItem onClick={() => setOutreachTarget(row)}>
                                        <Pencil className="size-4" aria-hidden="true" />
                                        <span>Edit status</span>
                                      </DropdownMenuItem>
                                    )}
                                    {overflowItems.changeOwner && (
                                      <DropdownMenuItem
                                        onClick={() =>
                                          setAssignTarget({
                                            id: row.id,
                                            address: row.address || row.name,
                                          })
                                        }
                                      >
                                        <UserRoundPlus className="size-4" aria-hidden="true" />
                                        <span>
                                          <span className="sm:hidden">
                                            {row.assigned_to
                                              ? "Change assignee"
                                              : "Assign household"}
                                          </span>
                                          <span className="hidden sm:inline">
                                            {row.assigned_to ? "Change owner" : "Assign owner"}
                                          </span>
                                        </span>
                                      </DropdownMenuItem>
                                    )}
                                    {overflowItems.estimate && (
                                      <DropdownMenuItem asChild>
                                        <Link
                                          to="/property-evaluation"
                                          search={{ inquiry: row.id, from: "assigned" }}
                                        >
                                          <Calculator className="size-4" aria-hidden="true" />
                                          <span>
                                            {hasPermission("proposals.create")
                                              ? "Estimate property"
                                              : "Open estimate"}
                                          </span>
                                        </Link>
                                      </DropdownMenuItem>
                                    )}
                                    {overflowItems.remove && (
                                      <DropdownMenuItem
                                        className="text-destructive focus:text-destructive"
                                        onClick={() => {
                                          setArchiveReason("");
                                          setDeleteTarget(row);
                                        }}
                                      >
                                        <Archive className="size-4" aria-hidden="true" />
                                        <span>Archive</span>
                                      </DropdownMenuItem>
                                    )}
                                  </DropdownMenuContent>
                                </DropdownMenu>
                              )}
                            </div>
                          </div>
                        </TableCell>
                      </TableRow>,
                    ];
                  })}
                </TableBody>
              </Table>
            </div>
          )}
          <div
            className={cn(
              "flex items-center justify-between",
              query.data.total <= 25 && "max-sm:hidden",
            )}
          >
            <Button
              variant="outline"
              disabled={page === 1}
              onClick={() => {
                setPage((p) => p - 1);
                setSelected([]);
                const content =
                  householdListTop.current?.closest<HTMLElement>("#workspace-content");
                if (content) content.scrollTop = 0;
              }}
            >
              Previous
            </Button>
            <span className="text-xs tabular-nums text-muted-foreground sm:hidden">
              Page {page} of {Math.max(1, Math.ceil(query.data.total / 25))}
            </span>
            <Button
              variant="outline"
              disabled={page * 25 >= query.data.total}
              onClick={() => {
                setPage((p) => p + 1);
                setSelected([]);
                const content =
                  householdListTop.current?.closest<HTMLElement>("#workspace-content");
                if (content) content.scrollTop = 0;
              }}
            >
              Next
            </Button>
          </div>
        </>
      )}
      {canCreate && (
        <ImportLeadsDialog
          orgId={orgId}
          title="Import Pre-Leads from CSV"
          defaultSource="pre-lead"
          open={importOpen}
          onOpenChange={setImportOpen}
          hideTrigger
        />
      )}
      {assignTarget && (
        <AssignHouseholds
          key={assignTarget.id}
          leadIds={[assignTarget.id]}
          address={assignTarget.address}
          open
          hideTrigger
          onOpenChange={(open) => {
            if (!open) setAssignTarget(null);
          }}
          onDone={() => setAssignTarget(null)}
        />
      )}
      {outreachTarget && (
        <HouseholdOutreachDialog
          key={outreachTarget.id}
          target={outreachTarget}
          onMove={
            hasPermission("inbox.qualify") &&
            rows.find((row) => row.id === outreachTarget.id)?.is_prelead
              ? () => {
                  setMoveTarget({
                    record: { ...outreachTarget, outreach_status: "interested" },
                    direct: false,
                  });
                  setOutreachTarget(null);
                }
              : undefined
          }
          onClose={() => setOutreachTarget(null)}
        />
      )}
      {moveTarget && (
        <MoveHouseholdDialog
          key={moveTarget.record.id}
          target={moveTarget.record}
          direct={moveTarget.direct}
          onClose={() => setMoveTarget(null)}
        />
      )}
      {detailsTarget && (
        <PreLeadDetailsDialog
          key={detailsTarget.id}
          target={detailsTarget}
          assignee={rows.find((row) => row.id === detailsTarget.id)?.owner.name}
          reviewContext={reviewContext}
          trackingId={
            (isAdmin || activeOrg.role === "sales") &&
            detailsTarget.assigned_to === session.userId &&
            detailsTarget.is_prelead &&
            rows.some(
              (row) =>
                row.id === detailsTarget.id &&
                row.property_key &&
                row.outreach_status !== "not_interested",
            )
              ? detailsTarget.id
              : undefined
          }
          onClose={() => setDetailsTarget(null)}
          onReturnFocus={() => {
            mobileDetailsTrigger.current?.focus({ preventScroll: true });
            mobileDetailsTrigger.current = null;
          }}
          onOutreach={
            detailsTarget.is_prelead && hasPermission("leads.edit")
              ? () => {
                  const target = detailsTarget;
                  setDetailsTarget(null);
                  setOutreachTarget(target);
                }
              : undefined
          }
          onMove={
            detailsTarget.is_prelead &&
            hasPermission("inbox.qualify") &&
            (canMoveHouseholdToLeads(detailsTarget.outreach_status) ||
              (isInquiryLead(detailsTarget.source) &&
                Boolean(detailsTarget.email || detailsTarget.phone)))
              ? () => {
                  const target = detailsTarget;
                  const interested = canMoveHouseholdToLeads(target.outreach_status);
                  setDetailsTarget(null);
                  setMoveTarget({ record: target, direct: !interested });
                }
              : undefined
          }
        />
      )}
      <AlertDialog
        open={!!deleteTarget}
        onOpenChange={(open) => {
          if (!open && !deleteMutation.isPending) setDeleteTarget(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Archive {deleteTarget?.name}?</AlertDialogTitle>
            <AlertDialogDescription>
              This pre-lead will move to Archive, where you can select it to restore or permanently
              delete.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <div className="space-y-1.5">
            <Label htmlFor="household-archive-reason">
              Reason for archiving{" "}
              <span className="font-normal text-muted-foreground">(optional)</span>
            </Label>
            <Input
              id="household-archive-reason"
              placeholder="Add a reason…"
              maxLength={500}
              disabled={deleteMutation.isPending}
              value={archiveReason}
              onChange={(event) => setArchiveReason(event.target.value)}
            />
          </div>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleteMutation.isPending}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              disabled={deleteMutation.isPending}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={(e) => {
                e.preventDefault();
                if (deleteTarget) deleteMutation.mutate(deleteTarget.id);
              }}
            >
              <PendingLabel pending={deleteMutation.isPending} label="Archiving…">
                Archive pre-lead
              </PendingLabel>
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

type HouseholdActionRecord = {
  id: string;
  name: string;
  outreach_status?: string | null | undefined;
};

export function HouseholdStatus({
  record,
}: {
  record: { is_prelead: boolean; outreach_status: unknown; lifecycle?: Lifecycle | undefined };
}) {
  const outcome = householdMarker(record);
  const label = householdLabels[outcome];
  const shortLabel =
    outcome === "not_contacted"
      ? "Not contacted"
      : outcome === "follow_up"
        ? "Follow-up"
        : outcome === "not_interested"
          ? "Declined"
          : label;
  return (
    <span
      className="household-status-badge inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[10px] font-medium sm:text-xs"
      aria-label={label}
      title={label}
      style={{ "--household-status": HOUSEHOLD_MAP_STATUS[outcome] } as CSSProperties}
    >
      <StatusIcon status={outcome} />
      <span className="sm:hidden" aria-hidden="true">
        {shortLabel}
      </span>
      <span className="hidden sm:inline" aria-hidden="true">
        {label}
      </span>
    </span>
  );
}

export function HouseholdRecordActions({
  record,
  allowDirectQualify = false,
}: {
  record: HouseholdActionRecord & { is_prelead: boolean };
  allowDirectQualify?: boolean;
}) {
  const { hasPermission } = useWorkspace();
  const [action, setAction] = useState<"outreach" | "move" | null>(null);
  const [savedInterested, setSavedInterested] = useState(false);
  const close = () => {
    setAction(null);
    setSavedInterested(false);
  };
  const interested = canMoveHouseholdToLeads(record.outreach_status);
  const canMove =
    record.is_prelead && hasPermission("inbox.qualify") && (interested || allowDirectQualify);
  return (
    <>
      {record.is_prelead && hasPermission("leads.edit") && (
        <Button
          size="sm"
          variant="outline"
          className="min-h-11 sm:min-h-9"
          onClick={() => setAction("outreach")}
        >
          Log contact
        </Button>
      )}
      {canMove && (
        <Button size="sm" className="min-h-11 sm:min-h-9" onClick={() => setAction("move")}>
          Convert to Lead
        </Button>
      )}
      {record.is_prelead && hasPermission("inbox.qualify") && !canMove && (
        <p className="basis-full self-center text-xs text-muted-foreground">
          Mark as Interested in Log contact to unlock conversion.
        </p>
      )}
      {action === "outreach" && (
        <HouseholdOutreachDialog
          target={record}
          onClose={close}
          onMove={
            record.is_prelead && hasPermission("inbox.qualify")
              ? () => {
                  setSavedInterested(true);
                  setAction("move");
                }
              : undefined
          }
        />
      )}
      {action === "move" && (
        <MoveHouseholdDialog
          target={record}
          direct={!(interested || savedInterested)}
          onClose={close}
        />
      )}
    </>
  );
}

function MoveHouseholdDialog({
  target,
  direct = false,
  onClose,
}: {
  target: HouseholdActionRecord;
  direct?: boolean;
  onClose: () => void;
}) {
  const { activeOrg } = useWorkspace();
  const navigate = useNavigate();
  const orgId = activeOrg.org_id;
  const getPreview = useServerFn(getLeadConversionPreview);
  const qualify = useServerFn(qualifyWebsiteLead);
  const refresh = useRefreshSales();
  const [workflow, setWorkflow] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [note, setNote] = useState("");
  const [formError, setFormError] = useState("");
  const preview = useQuery({
    queryKey: ["lead-conversion-preview", orgId, target.id, "household"],
    queryFn: () => getPreview({ data: { orgId, leadId: target.id, household: true } }),
    retry: false,
  });
  const choices = preview.data?.workflows ?? [];
  const selected =
    workflow || choices.find(({ id }) => id === "general_rebates")?.id || choices[0]?.id || "";
  const move = useMutation({
    mutationFn: (contact?: { email?: string | undefined; phone?: string | undefined }) =>
      qualify({
        data: direct
          ? {
              orgId,
              leadId: target.id,
              workflowType: selected,
              ...(note.trim() ? { notes: note.trim() } : {}),
            }
          : {
              orgId,
              leadId: target.id,
              workflowType: selected,
              household: true,
              ...(contact ? { contact } : {}),
            },
      }),
    onSuccess: () => {
      onClose();
      refresh(orgId, target.id);
      toast.success("Moved to Leads as Qualified.", {
        action: {
          label: "View lead",
          onClick: () => void navigate({ to: "/leads/$leadId", params: { leadId: target.id } }),
        },
      });
    },
    onError: (error) =>
      setFormError(userErrorMessage(error, "Could not move this household. Try again.")),
  });
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !move.isPending) onClose();
      }}
    >
      <DialogContent className="max-sm:inset-x-0 max-sm:top-auto max-sm:bottom-0 max-sm:w-full max-sm:max-w-none max-sm:translate-x-0 max-sm:translate-y-0 max-sm:rounded-b-none max-sm:rounded-t-2xl max-sm:max-h-[92dvh] max-sm:pb-[max(1rem,env(safe-area-inset-bottom))] max-sm:data-[state=open]:slide-in-from-bottom-4 max-sm:data-[state=closed]:slide-out-to-bottom-4 max-sm:data-[state=open]:zoom-in-100 max-sm:data-[state=closed]:zoom-out-100">
        <DialogHeader>
          <DialogTitle>Convert to Lead</DialogTitle>
          <DialogDescription>
            {target.name} will move to Leads as Qualified and start at the first step of this
            workflow.
          </DialogDescription>
        </DialogHeader>
        {preview.isPending ? (
          <PreLeadLoading compact title="Loading workflows…" />
        ) : preview.isError ? (
          <div role="alert" className="space-y-2">
            <p>Could not load workflows for this household.</p>
            <Button type="button" variant="outline" onClick={() => void preview.refetch()}>
              Retry
            </Button>
          </div>
        ) : (
          <form
            className="space-y-4"
            onSubmit={(event) => {
              event.preventDefault();
              if (!selected || move.isPending) return;
              setFormError("");
              if (direct || preview.data.hasContact) {
                move.mutate(undefined);
                return;
              }
              const contact = leadContactFields.safeParse({ email, phone });
              if (!contact.success || (!contact.data.email && !contact.data.phone)) {
                setFormError(
                  contact.success
                    ? "Enter an email or phone number."
                    : (contact.error.issues[0]?.message ?? "Check the contact details."),
                );
                return;
              }
              move.mutate(contact.data);
            }}
          >
            <label className="block text-sm">
              Installation workflow
              <select
                className="field mt-1"
                value={selected}
                disabled={move.isPending}
                onChange={(event) => setWorkflow(event.target.value)}
              >
                {choices.map(({ id, name }) => (
                  <option key={id} value={id}>
                    {name}
                  </option>
                ))}
              </select>
            </label>
            {!selected && (
              <p role="alert" className="text-sm text-muted-foreground">
                No workflow is available. Ask an admin to configure one before converting.
              </p>
            )}
            {direct && (
              <div className="space-y-1.5">
                <Label htmlFor="household-qual-note">Qualification notes (optional)</Label>
                <Textarea
                  id="household-qual-note"
                  rows={3}
                  placeholder="Notes on customer requirements, home thermal profile, or sizing..."
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  disabled={move.isPending}
                />
              </div>
            )}
            {!direct && !preview.data.hasContact && (
              <fieldset className="space-y-2" disabled={move.isPending}>
                <legend className="text-sm font-medium">Add an email or phone</legend>
                <label className="block text-sm">
                  Email{" "}
                  <Input
                    type="email"
                    value={email}
                    onChange={(event) => setEmail(event.target.value)}
                  />
                </label>
                <label className="block text-sm">
                  Phone{" "}
                  <Input
                    type="tel"
                    value={phone}
                    onChange={(event) => setPhone(event.target.value)}
                  />
                </label>
              </fieldset>
            )}
            {formError && (
              <p role="alert" className="text-sm text-destructive">
                {formError}
              </p>
            )}
            <DialogFooter>
              <Button type="button" variant="outline" disabled={move.isPending} onClick={onClose}>
                Cancel
              </Button>
              <Button type="submit" disabled={!selected || move.isPending}>
                <PendingLabel pending={move.isPending} label="Moving to Leads…">
                  Convert to Lead
                </PendingLabel>
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}

const propertyCurrency = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  maximumFractionDigits: 0,
});

function RecentOutreach({ target }: { target: HouseholdActionRecord }) {
  const {
    activeOrg: { org_id: orgId },
    session,
  } = useWorkspace();
  const [showHistory, setShowHistory] = useState(false);
  const loadHistory = useServerFn(recentHouseholdOutreach);
  const history = useQuery({
    queryKey: ["household-outreach", orgId, target.id, session.userId],
    queryFn: () => loadHistory({ data: { orgId, leadId: target.id } }),
    enabled: showHistory,
    retry: false,
  });
  return (
    <details
      className="group/history rounded-xl border bg-card px-4 text-sm open:pb-3"
      onToggle={(event) => setShowHistory(event.currentTarget.open)}
    >
      <summary className="flex min-h-12 cursor-pointer list-none items-center gap-2 font-medium [&::-webkit-details-marker]:hidden">
        <Clock className="size-4 text-muted-foreground" aria-hidden />
        Recent outreach
        <ChevronDown
          className="ml-auto size-4 text-muted-foreground group-open/history:rotate-180"
          aria-hidden
        />
      </summary>
      {showHistory &&
        (history.isPending ? (
          <p role="status" className="py-2">
            Loading history…
          </p>
        ) : history.isError ? (
          <Button variant="ghost" size="sm" onClick={() => void history.refetch()}>
            Retry history
          </Button>
        ) : history.data.length === 0 ? (
          <p className="py-2 text-muted-foreground">No outreach recorded yet.</p>
        ) : (
          <ol className="mt-2 max-h-52 divide-y overflow-y-auto">
            {history.data.map((event) => (
              <li key={event.id} className="space-y-1 py-2 break-words">
                <p className="font-medium">
                  {event.previous &&
                    event.previous !== event.status &&
                    OUTREACH_LABELS[event.previous] + " → "}
                  {event.status ? OUTREACH_LABELS[event.status] : event.description}
                  {event.due && ` · Due ${event.due}`}
                </p>
                {event.note && <p className="whitespace-pre-wrap">{event.note}</p>}
                <p className="text-xs text-muted-foreground">
                  {event.actor} · {formatActivityTime(event.time)}
                </p>
              </li>
            ))}
          </ol>
        ))}
    </details>
  );
}

function PreLeadDetailsDialog({
  assignee,
  trackingId,
  target,
  reviewContext,
  onClose,
  onReturnFocus,
  onOutreach,
  onMove,
}: {
  target: HouseholdActionRecord & {
    is_prelead: boolean;
    source?: string | null | undefined;
    address?: string | null | undefined;
    email?: string | null | undefined;
    phone?: string | null | undefined;
    notes?: string | null | undefined;
    created_at?: string | undefined;
    assigned_to?: string | null | undefined;
  };
  reviewContext?: AssignmentNavigation | undefined;
  assignee?: string | undefined;
  trackingId?: string | undefined;
  onClose: () => void;
  onReturnFocus: () => void;
  onOutreach?: (() => void) | undefined;
  onMove?: (() => void) | undefined;
}) {
  const { activeOrg, isAdmin, session } = useWorkspace();
  const DetailsContent = isAdmin ? SheetContent : DialogContent;
  const [open, setOpen] = useState(true);
  const dismiss = () => {
    if (window.matchMedia("(max-width: 639px)").matches) setOpen(false);
    else onClose();
  };
  const orgId = activeOrg.org_id;
  const loadDetails = useServerFn(getHouseholdPropertyDetails);
  const query = useQuery({
    queryKey: ["household-property-details", orgId, target.id],
    queryFn: () => loadDetails({ data: { orgId, leadId: target.id } }),
    retry: false,
  });
  const lead = query.data?.lead;
  const parcel = query.data?.parcel ?? null;
  const p = parcel?.properties;
  const assessor = useParcelAssessor(orgId, p);
  const fuel = query.data?.fuel;
  const prepared = p?.savedAssessment;
  const { tags, text } = parseInquiryDetails(lead?.notes ?? target.notes ?? null);
  const displayAddress = lead?.address ?? target.address ?? p?.address;
  const contactEmail = lead?.email ?? target.email;
  const contactPhone = lead?.phone ?? target.phone;
  const heatingFuel = prepared?.fuel ?? fuel?.fuel ?? "unknown";
  const heatingSystem =
    prepared?.heatingType ??
    fuel?.heating_type ??
    (prepared?.municipal
      ? assessorHeatingType({ status: "found", record: prepared.municipal })
      : null) ??
    (assessor.data ? assessorHeatingType(assessor.data) : null) ??
    null;
  const lotSizeText =
    p?.lotSize && p.lotSize > 0
      ? `${p.lotSize.toLocaleString("en-US", { maximumFractionDigits: 2 })} ${p.lotUnits?.trim() || "ac"}`
      : null;
  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) dismiss();
      }}
    >
      <DetailsContent
        data-map-sheet="household-list-details"
        mobileDraggable={false}
        overlayClassName="max-sm:bg-black/50"
        onAnimationEnd={finishMobileMapSheetMotion}
        onCloseAutoFocus={(event) => {
          if (open) return;
          event.preventDefault();
          onClose();
          onReturnFocus();
        }}
        className={cn(
          "household-list-details-sheet",
          isAdmin
            ? propertyDrawer
            : "flex max-h-[88dvh] flex-col gap-0 overflow-hidden p-0 sm:max-w-lg max-sm:inset-x-0 max-sm:top-auto max-sm:bottom-0 max-sm:w-full max-sm:max-w-none max-sm:translate-x-0 max-sm:translate-y-0 max-sm:rounded-b-none max-sm:rounded-t-2xl max-sm:max-h-[92dvh] max-sm:pb-[max(1rem,env(safe-area-inset-bottom))] max-sm:data-[state=open]:slide-in-from-bottom-4 max-sm:data-[state=closed]:slide-out-to-bottom-4 max-sm:data-[state=open]:zoom-in-100 max-sm:data-[state=closed]:zoom-out-100",
        )}
      >
        <MobileMapSheetHandle label="Dismiss household details" onDismiss={dismiss} />
        <PropertyHeader
          title={
            <>
              <span className="sm:hidden">{target.address || displayAddress || target.name}</span>
              <span className="hidden sm:inline">
                {p?.owner?.trim() || lead?.name || target.name}
              </span>
            </>
          }
          description={
            <>
              <span className="sm:hidden">
                {p?.town ? [p.town, "MA", p.zip].filter(Boolean).join(", ") : "Household details"}
              </span>
              <span className="hidden sm:inline">
                {p
                  ? [p.address, p.town, "MA", p.zip].filter(Boolean).join(", ")
                  : displayAddress || "Property details"}
              </span>
            </>
          }
        >
          <HouseholdStatus
            record={{
              is_prelead: target.is_prelead,
              outreach_status: target.outreach_status,
              lifecycle: lead?.lifecycle,
            }}
          />
          {(lead?.source ?? target.source) === "website" && (
            <Badge
              variant="outline"
              className="gap-1 border-primary/25 bg-brand-soft py-0 text-[10px] font-medium text-primary"
            >
              <Globe className="size-3" aria-hidden="true" />
              Website Inquiry
            </Badge>
          )}
        </PropertyHeader>
        <div className={drawerBody}>
          <dl className="household-list-details-summary sm:hidden">
            <div>
              <dt>Recorded owner</dt>
              <dd>
                {p?.owner?.trim() ||
                  (query.isPending ? "Checking…" : query.isError ? "Unavailable" : "Not recorded")}
              </dd>
            </div>
            <div>
              <dt>Assigned to</dt>
              <dd>
                {(lead?.assigned_to ?? target.assigned_to) === session.userId
                  ? "You"
                  : (lead?.assigned_to ?? target.assigned_to)
                    ? assignee || "Assigned"
                    : "Unassigned"}
              </dd>
            </div>
            {target.created_at && (
              <div>
                <dt>Added</dt>
                <dd>{formatDate(target.created_at)}</dd>
              </div>
            )}
          </dl>
          {(contactEmail || contactPhone || tags.length > 0 || text) && (
            <div className="grid gap-1.5 rounded-xl border border-border bg-muted/30 p-3">
              {(contactEmail || contactPhone) && (
                <div className="flex flex-wrap gap-x-4 gap-y-1 text-muted-foreground">
                  {contactEmail && (
                    <a
                      href={`mailto:${contactEmail}`}
                      className="inline-flex items-center gap-1.5 hover:text-foreground hover:underline"
                    >
                      <Mail className="size-3.5 shrink-0" aria-hidden="true" />
                      {contactEmail}
                    </a>
                  )}
                  {contactPhone && (
                    <a
                      href={`tel:${contactPhone}`}
                      className="inline-flex items-center gap-1.5 hover:text-foreground hover:underline"
                    >
                      <Phone className="size-3.5 shrink-0" aria-hidden="true" />
                      {contactPhone}
                    </a>
                  )}
                </div>
              )}
              {(tags.length > 0 || text) && (
                <div
                  className={cn(
                    "space-y-1.5",
                    (contactEmail || contactPhone) && "mt-1 border-t border-border/60 pt-2",
                  )}
                >
                  {tags.length > 0 && (
                    <div className="flex flex-wrap gap-1">
                      {tags.map((tag, i) => (
                        <span
                          key={i}
                          className="rounded-md border border-border/60 bg-card px-2 py-0.5 text-[11px] font-medium text-foreground"
                        >
                          {tag}
                        </span>
                      ))}
                    </div>
                  )}
                  {text && <p className="whitespace-pre-line text-foreground/90">{text}</p>}
                </div>
              )}
            </div>
          )}

          {isAdmin && (
            <>
              <section className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-card p-4">
                <div className="min-w-0">
                  <h3 className="text-xs text-muted-foreground">CRM owner</h3>
                  <p className="mt-1 font-semibold">
                    {assignee ||
                      (!lead
                        ? query.isPending
                          ? "Checking…"
                          : "Unavailable"
                        : lead.assigned_to
                          ? "Assigned"
                          : "Unassigned")}
                  </p>
                </div>
                {lead?.is_prelead && lead.status !== "lost" && (
                  <AssignHouseholds
                    className="max-sm:w-full"
                    leadIds={[target.id]}
                    address={displayAddress || target.name}
                    label={lead.assigned_to ? "Reassign household" : "Assign household"}
                    onDone={onClose}
                  />
                )}
              </section>
              {parcel && <SinglePropertyMap parcel={parcel} />}
              <RecentOutreach target={target} />
            </>
          )}
          {query.isPending ? (
            <>
              <SkeletonRegion
                message="Loading property details."
                className="household-details-loading rounded-xl border border-border bg-card p-4 sm:hidden"
              >
                <div className="space-y-4">
                  <Skeleton className="h-4 w-32" />
                  <div className="grid grid-cols-2 gap-4">
                    {Array.from({ length: 4 }, (_, index) => (
                      <div key={index} className="space-y-2">
                        <Skeleton className="h-3 w-14" />
                        <Skeleton className="h-4 w-20 max-w-full" />
                      </div>
                    ))}
                  </div>
                </div>
              </SkeletonRegion>
              <div className="hidden sm:block">
                <PreLeadLoading compact title="Loading property details…" />
              </div>
            </>
          ) : query.isError ? (
            <div>
              <p role="alert" className="text-destructive">
                Could not load property details.
              </p>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="mt-2 sm:hidden"
                onClick={() => void query.refetch()}
              >
                Try again
              </Button>
            </div>
          ) : p ? (
            <PropertySection id={p.propertyId}>
              <PropertyDetailCell
                label="Use"
                value={p.useDescription?.trim() || p.category || null}
              />
              <PropertyDetailCell
                label="Units"
                value={p.units && p.units > 0 ? String(p.units) : null}
              />
              <PropertyDetailCell
                label="Year built"
                value={p.yearBuilt && p.yearBuilt > 0 ? String(p.yearBuilt) : null}
              />
              <PropertyDetailCell
                label="Residential area"
                value={
                  p.residentialArea && p.residentialArea > 0
                    ? `${p.residentialArea.toLocaleString("en-US")} sq ft`
                    : null
                }
              />
              <PropertyDetailCell label="Lot size" value={lotSizeText} />
              <PropertyDetailCell label="Heating system" value={heatingSystem} />
              <PropertyDetailCell
                label="Heating fuel"
                value={
                  heatingFuel === "unknown" ? null : (
                    <span className="inline-flex items-center gap-1.5">
                      <FuelIcon fuel={heatingFuel} className="size-3.5 shrink-0" />
                      <span>{parcelFuelLabel(heatingFuel)}</span>
                    </span>
                  )
                }
              />
              <PropertyDetailCell
                label={`Assessed value${p.fiscalYear ? ` · FY ${p.fiscalYear}` : ""}`}
                value={p.assessedValue == null ? null : propertyCurrency.format(p.assessedValue)}
              />
              <div className="hidden sm:contents">
                <PropertyDetailCell label="Recorded owner" wide value={p.owner?.trim() || null} />
              </div>
              <PropertyDetailCell
                label="Owner mailing address"
                value={p.mailingAddress?.trim() || null}
                wide
              />
            </PropertySection>
          ) : (
            <div className="flex items-center gap-2 rounded-xl border border-dashed border-border bg-card p-4 text-muted-foreground">
              <Minus className="size-3.5 shrink-0 opacity-70" aria-hidden="true" />
              <span>
                {query.data?.parcelError
                  ? "Could not reach the parcel assessor record right now."
                  : "No parcel assessment is linked to this household yet."}
              </span>
            </div>
          )}
        </div>

        <DialogFooter className="shrink-0 flex-row flex-wrap items-center gap-2 border-t bg-card px-4 py-3 sm:space-x-0 sm:px-5 [&_button]:min-h-11">
          <Button
            type="button"
            size="sm"
            variant="ghost"
            className="mr-auto min-h-11"
            onClick={dismiss}
          >
            Close
          </Button>
          {trackingId && (
            <Button size="sm" asChild>
              <Link to="/inbox" search={{ view: "properties", record: trackingId }}>
                <MapPin className="size-4" /> Start tracking
              </Link>
            </Button>
          )}
          {onOutreach && (
            <Button
              type="button"
              size="sm"
              variant={onMove || trackingId ? "outline" : "default"}
              className="min-h-11"
              onClick={onOutreach}
            >
              <Phone className="size-4" aria-hidden />
              Log contact
            </Button>
          )}
          {onMove && (
            <Button type="button" size="sm" className="min-h-11" onClick={onMove}>
              Convert to Lead
            </Button>
          )}
          {!target.is_prelead && (
            <Button asChild type="button" size="sm" variant="outline" className="min-h-11">
              <Link
                to="/leads/$leadId"
                params={{ leadId: target.id }}
                search={reviewContext ? { assignment: reviewContext } : {}}
                onClick={onClose}
              >
                Open lead
              </Link>
            </Button>
          )}
        </DialogFooter>
      </DetailsContent>
    </Dialog>
  );
}

function HouseholdOutreachDialog({
  target,
  onClose,
  onMove,
}: {
  target: HouseholdActionRecord;
  onClose: () => void;
  onMove?: (() => void) | undefined;
}) {
  const { activeOrg, isAdmin } = useWorkspace();
  const orgId = activeOrg.org_id;
  const initialStatus =
    OUTREACH_STATUSES.find((status) => status === target.outreach_status) ?? "not_contacted";
  const [next, setNext] = useState<OutreachStatus>(initialStatus);
  const [note, setNote] = useState("");
  const [date, setDate] = useState("");
  const [activity, setActivity] = useState<ActivityInput["type"] | "status">("status");
  const [outcome, setOutcome] = useState("");
  const effectiveStatus =
    activity === "status"
      ? initialStatus
      : suggestedOutreachStatus(initialStatus, activity, outcome);
  const today = dashboardDay();
  const [rollbackIntent, setRollbackIntent] = useState<boolean | null>(null);
  const update = useServerFn(updateHouseholdOutreach);
  const refresh = useRefreshSales();
  const changeActivity = (type: ActivityInput["type"] | "status", result: string) => {
    setActivity(type);
    setOutcome(result);
    // Changing an unsaved activity should also undo its automatic suggestion.
    const base = next === effectiveStatus ? initialStatus : next;
    setNext(type === "status" ? base : suggestedOutreachStatus(base, type, result));
  };
  const mutation = useMutation({
    mutationFn: async (_moveToSales: boolean = false) => {
      await update({
        data: {
          orgId,
          leadId: target.id,
          expected: initialStatus,
          status: next,
          note,
          ...(activity !== "status" ? { contact: { type: activity, outcome, note: "" } } : {}),
          ...(next === "follow_up" && date ? { followup: `${date}T12:00:00Z` } : {}),
        },
      });
    },
    onSuccess: (_result, moveToSales) => {
      refresh(orgId, target.id);
      toast.success("Outreach saved.");
      if (moveToSales && onMove) onMove();
      else onClose();
    },
    onError: (error) => toast.error(userErrorMessage(error, "Could not save outreach. Try again.")),
  });
  const submitUpdate = (move: boolean) => {
    if (move && next === initialStatus && activity === "status" && !note.trim()) return onMove?.();
    if (isAdmin && outreachRollback(effectiveStatus, next)) setRollbackIntent(move);
    else mutation.mutate(move);
  };
  const locked = mutation.isPending;
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !mutation.isPending) onClose();
      }}
    >
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg max-sm:inset-x-0 max-sm:top-auto max-sm:bottom-0 max-sm:w-full max-sm:max-w-none max-sm:translate-x-0 max-sm:translate-y-0 max-sm:rounded-b-none max-sm:rounded-t-2xl max-sm:max-h-[92dvh] max-sm:pb-[max(1rem,env(safe-area-inset-bottom))] max-sm:data-[state=open]:slide-in-from-bottom-4 max-sm:data-[state=closed]:slide-out-to-bottom-4 max-sm:data-[state=open]:zoom-in-100 max-sm:data-[state=closed]:zoom-out-100">
        <DialogHeader>
          <DialogTitle>Log contact</DialogTitle>
          <DialogDescription>
            {target.name} · Current status: {OUTREACH_LABELS[initialStatus]}
          </DialogDescription>
        </DialogHeader>
        <RecentOutreach target={target} />
        <fieldset disabled={locked} className="space-y-4 disabled:opacity-70">
          <fieldset className="space-y-2">
            <legend className="mb-2 text-sm font-medium">Where does this household stand?</legend>
            <div className="grid grid-cols-2 gap-2">
              {OUTREACH_STATUSES.map((status) => (
                <label
                  key={status}
                  className={`flex cursor-pointer items-center gap-2 rounded-lg border p-3 text-sm max-sm:gap-1.5 max-sm:p-2.5 max-sm:text-xs transition-colors has-[:disabled]:cursor-not-allowed has-[:disabled]:opacity-50 has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring ${next === status ? "border-primary bg-brand-soft font-semibold" : "border-border bg-card hover:bg-muted/50"}`}
                >
                  <input
                    type="radio"
                    className="size-4 shrink-0 accent-primary"
                    name="household-outreach-status"
                    disabled={
                      !isAdmin &&
                      ((status === next && next === effectiveStatus) ||
                        outreachRollback(effectiveStatus, status))
                    }
                    value={status}
                    checked={next === status}
                    onChange={() => setNext(status)}
                    aria-describedby="outreach-status-help"
                  />
                  <span className="flex-1">{OUTREACH_LABELS[status]}</span>
                  {status === initialStatus && (
                    <span className="text-[10px] font-medium">Current</span>
                  )}
                </label>
              ))}
            </div>
            {isAdmin && outreachRollback(effectiveStatus, next) && (
              <div
                role="alert"
                className="flex gap-3 rounded-lg border border-red-300 bg-red-50 p-4 text-sm text-red-900"
              >
                <AlertTriangle className="mt-0.5 size-5 shrink-0 text-red-700" aria-hidden="true" />
                <div className="space-y-1">
                  <p className="font-bold">Moving back resets performance timers</p>
                  <p>
                    The status and conversion timers restart. The current interval will be excluded
                    from performance averages. Activity history is retained.
                  </p>
                </div>
              </div>
            )}
            <p id="outreach-status-help" className="text-xs leading-relaxed text-muted-foreground">
              {OUTREACH_HELP[next]}
            </p>
          </fieldset>
          {next === "follow_up" && (
            <label className="block space-y-1.5 text-sm font-medium">
              <span>Follow-up date</span>
              <Input
                type="date"
                min={today}
                required
                disabled={mutation.isPending}
                value={date}
                onChange={(event) => setDate(event.target.value)}
              />
              {date && date < today && (
                <span role="alert" className="text-destructive">
                  Choose today or later in Massachusetts.
                </span>
              )}
            </label>
          )}
          <label className="block space-y-1.5 text-sm font-medium">
            <span>
              Notes <span className="font-normal text-muted-foreground">(optional)</span>
            </span>
            <Textarea
              value={note}
              maxLength={500}
              placeholder="What should the team know?"
              onChange={(event) => setNote(event.target.value)}
            />
          </label>
          <details className="rounded-lg border px-3 py-2">
            <summary className="cursor-pointer text-sm font-medium">
              Add a call, text or visit{" "}
              <span className="font-normal text-muted-foreground">(optional)</span>
            </summary>
            <div className="mt-3 space-y-3">
              <label className="block space-y-1.5 text-sm font-medium">
                <span>Contact method</span>
                <select
                  className="field"
                  value={activity}
                  disabled={locked}
                  onChange={(event) => changeActivity(event.target.value as typeof activity, "")}
                >
                  <option value="status">No activity to record</option>
                  <option value="call">Phone call</option>
                  <option value="text">Text message</option>
                  <option value="visit">Door knock / visit</option>
                </select>
              </label>
              {activity !== "status" && (
                <label className="block space-y-1.5 text-sm font-medium">
                  <span>Contact result</span>
                  <select
                    className="field"
                    value={outcome}
                    disabled={locked}
                    onChange={(event) => changeActivity(activity, event.target.value)}
                  >
                    <option value="" disabled>
                      Choose a result
                    </option>
                    {ACTIVITY_OUTCOMES[activity].map((result) => (
                      <option key={result} value={result}>
                        {result === "Completed" ? "Spoke in person" : result}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <p className="text-xs text-muted-foreground">
                This adds to contact history. The status selected above is what the team will see.
              </p>
            </div>
          </details>
        </fieldset>

        <DialogFooter className="max-sm:flex-row max-sm:flex-wrap max-sm:[&>button]:min-h-11 max-sm:[&>button]:flex-1">
          <Button variant="outline" disabled={mutation.isPending} onClick={onClose}>
            Close
          </Button>
          {next === "interested" && onMove && (
            <Button
              variant="outline"
              disabled={mutation.isPending || (activity !== "status" && !outcome)}
              onClick={() => submitUpdate(true)}
            >
              Save & continue <ArrowRight className="size-4" />
            </Button>
          )}
          <Button
            disabled={
              mutation.isPending ||
              (activity !== "status" && !outcome) ||
              (next === "follow_up" && (!date || date < today)) ||
              (activity === "status" &&
                next === initialStatus &&
                !note.trim() &&
                next !== "follow_up")
            }
            onClick={() => submitUpdate(false)}
          >
            <PendingLabel pending={mutation.isPending} label="Saving outreach…">
              Save update
            </PendingLabel>
          </Button>
        </DialogFooter>
        <AlertDialog
          open={rollbackIntent !== null}
          onOpenChange={(open) => {
            if (!open) setRollbackIntent(null);
          }}
        >
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Move back to {OUTREACH_LABELS[next]}?</AlertDialogTitle>
              <AlertDialogDescription>
                This restarts the status and conversion timers. The unfinished interval will be
                excluded from performance averages. Completed intervals and activity history are
                retained.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Keep editing</AlertDialogCancel>
              <AlertDialogAction
                onClick={() => {
                  const move = rollbackIntent;
                  setRollbackIntent(null);
                  if (move !== null) mutation.mutate(move);
                }}
              >
                Confirm reset and save
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </DialogContent>
    </Dialog>
  );
}
