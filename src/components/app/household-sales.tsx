import { preLeadEstimateGenerationEnabled } from "@/lib/prelead-estimates";
import { userErrorMessage } from "@/lib/user-error";
import { PendingLabel, PreLeadLoading } from "./prelead-feedback";
import { useRefreshSales } from "./use-sales-refresh";
import { SalesTeamPicker } from "./sales-team-picker";
import { AssignStreet } from "./assign-street";
import { householdAssignmentEligibility, unitKey } from "@/lib/properties/household";
import { ArchivedLeads } from "./archived-leads";
import { BulkActions } from "./bulk-actions";
import { useId, useRef, useState, type ReactNode } from "react";
import {
  ArrowRight,
  Calculator,
  CheckCircle2,
  Eye,
  GraduationCap,
  UserRoundPlus,
} from "lucide-react";
import { countLabel } from "@/lib/count-label";
import { Link, useNavigate } from "@tanstack/react-router";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import type { AssignmentNavigation } from "@/lib/assignment-navigation";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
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
import { useOrgMembers } from "./leads-ui";
import { ProfileAvatar } from "./profile-avatar";
import { AssigneeAvatars } from "./assignee-avatars";
import {
  getPropertyAssignments,
  listSalesHouseholds,
  listAssignmentNavigation,
  assignSalesHouseholds,
  updateHouseholdOutreach,
  getSalesPerformance,
} from "@/lib/household-sales.functions";
import { getLeadConversionPreview, logLeadActivity, qualifyWebsiteLead } from "@/lib/leads.functions";
import {
  canMoveHouseholdToLeads,
  householdOutcome,
  HOUSEHOLD_MAP_STATUS,
  OUTREACH_STATUSES,
  OUTREACH_LABELS,
  type OutreachStatus,
} from "@/lib/household-sales";
import { leadContactFields } from "@/lib/schemas";
import { ACTIVITY_TYPES, ACTIVITY_OUTCOMES, type ActivityInput } from "@/lib/lead-activity";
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
}: {
  leadIds?: string[];
  properties?: { objectId: number; key: string; unit?: string }[];
  onDone?: () => void;
  label?: string;
  address?: string;
  primary?: boolean;
  reviewSelection?: AssignmentSelection[];
}) {
  const { activeOrg, isAdmin } = useWorkspace();
  const orgId = activeOrg.org_id;
  const count = leadIds.length + (reviewSelection?.length ?? properties.length);
  const [open, setOpen] = useState(false),
    [owners, setOwners] = useState<string[]>([]);
  const [review, setReview] = useState<AssignmentSelection[]>([]);
  const reviewHeading = useRef<HTMLHeadingElement>(null);
  const unitInput = useRef<HTMLInputElement>(null);
  const unitId = useId();
  const singleRequiredUnit = reviewSelection?.length === 1 && reviewSelection[0]?.requiresUnit;
  const missingUnit = review.some((item) => item.requiresUnit && !item.unit?.trim());
  const assign = useServerFn(assignSalesHouseholds);
  const refresh = useRefreshSales();
  const mutation = useMutation({
    mutationFn: () =>
      assign({
        data: {
          orgId,
          owners,
          leadIds,
          properties: reviewSelection
            ? review.map(({ objectId, key, unit }) => ({ objectId, key, unit: unit?.trim() }))
            : properties,
        },
      }),
    onSuccess: () => {
      refresh();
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
      <DialogTrigger asChild>
        <Button
          size="sm"
          variant={primary ? "default" : "outline"}
          disabled={!count}
          className="min-h-11"
        >
          <UserRoundPlus className="size-4" aria-hidden="true" />
          {label ?? (count > 1 ? `Assign ${count} households` : "Assign owner")}
        </Button>
      </DialogTrigger>
      <DialogContent
        className="max-h-[calc(100dvh-2rem)] overflow-y-auto overscroll-contain"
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
  basket,
  setBasket,
  saveAction,
  activeAssignment,
}: {
  property: ParcelProperties;
  basket: AssignmentSelection[];
  setBasket: import("react").Dispatch<import("react").SetStateAction<AssignmentSelection[]>>;
  saveAction?: ReactNode;
  activeAssignment?: string | null;
}) {
  const { isAdmin, activeOrg, hasPermission } = useWorkspace();
  const headingId = useId();
  const [batchUnit, setBatchUnit] = useState("");
  const fetchAssignments = useServerFn(getPropertyAssignments);
  const assignments = useQuery({
    queryKey: ["property-assignments", activeOrg.org_id, property.key],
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
  const unitLabel = multifamily ? batchUnit.trim() : "";
  const batchSelection = { ...selection, unit: unitLabel };
  const canEstimate =
    preLeadEstimateGenerationEnabled &&
    hasPermission("inbox.qualify") &&
    hasPermission("proposals.view") &&
    hasPermission("proposals.create");
  const rows = assignments.data ?? [];
  const matchingHousehold = rows.find((row) => row.property_unit === unitKey("single", ""));
  const visibleHouseholds = multifamily || !eligibility
    ? rows
    : rows.filter((row) => row.property_unit === unitKey("single", ""));
  const estimateInquiry =
    matchingHousehold?.is_prelead && matchingHousehold.status !== "lost"
      ? matchingHousehold.id
      : null;
  const hasOwner = visibleHouseholds.some((row) => row.assigned_to);
  const alreadySelected = basket.some(
    (item) => item.key === selection.key && item.unit === unitLabel,
  );
  return (
    <section aria-labelledby={headingId} className="space-y-2.5">
      <div className="space-y-2">
        <h3 id={headingId} className="text-sm font-semibold">
          CRM status and owner
        </h3>
        <div aria-live="polite" className="mt-1 space-y-1 text-xs text-muted-foreground">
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
            visibleHouseholds.map((row) => (
              <div key={row.id} className={`flex flex-wrap items-center gap-2 rounded-md p-2 ${row.id === activeAssignment ? "bg-accent" : ""}`}>
                <span className="rounded-full border bg-card px-2 py-1 font-medium text-foreground">
                  {row.is_prelead ? "Pre-Lead" : "Lead"}
                  {row.property_unit?.startsWith("unit:") &&
                    ` · Unit ${row.property_unit.slice(5)}`}
                </span>
                {row.assigned_to ? (
                  <AssigneeAvatars label="Owner" people={[{ ...row.owner, id: row.assigned_to }]} />
                ) : (
                  <span>Unassigned</span>
                )}
                <HouseholdStatus record={row} />
                {!activeAssignment && row.assigned_to && row.status !== "lost" && (
                  <HouseholdRecordActions record={row} />
                )}
              </div>
            ))
          ) : (
            <p>No visible CRM record for this property.</p>
          )}
        </div>
      </div>
      {hasOwner && canEstimate && (
        <p className="text-xs text-muted-foreground">
          The owner can find this household in My households. You can also prepare its estimate
          here.
        </p>
      )}
      <div className="flex flex-wrap items-center gap-2">
        {eligibility && <AssignHouseholds
          {...(multifamily ? { reviewSelection: [selection] } : { properties: [selection] })}
          address={property.address}
          label={hasOwner && !multifamily ? "Change owner" : "Assign owner"}
          primary={isAdmin}
        />}
        {saveAction}
        {canEstimate && eligibility && (
          <Button
            size="sm"
            variant={!isAdmin || hasOwner ? "default" : "outline"}
            className="min-h-11"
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
              <Calculator className="size-4" aria-hidden="true" />
              {multifamily && !estimateInquiry ? "Estimate building" : "Estimate property"}
            </Link>
          </Button>
        )}
      </div>
      {isAdmin && !eligibility && (
        <p className="text-xs text-muted-foreground">Assignment requires recorded residential use.</p>
      )}
      {isAdmin && eligibility && (
        <details className="border-t">
          <summary className="min-h-11 cursor-pointer py-3 text-xs font-medium">
            More actions{basket.length > 0 && ` · ${basket.length} in batch`}
          </summary>
          <div className="space-y-2 pb-2">
            {multifamily && (
              <label className="block text-xs font-medium">
                Unit to add to batch
                <Input
                  className="mt-1"
                  value={batchUnit}
                  maxLength={80}
                  onChange={(event) => setBatchUnit(event.target.value)}
                  placeholder="Enter unit"
                />
              </label>
            )}
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              {property.street?.trim() && property.town?.trim() && property.townId && (
                <AssignStreet objectId={property.objectId} expectedFootprint={property.footprint} residentialOnly />
              )}
              <Button
                size="sm"
                variant="ghost"
                className="min-h-11"
                disabled={(multifamily && !unitLabel) || alreadySelected || basket.length >= 100}
                onClick={() => setBasket((items) => [...items, batchSelection])}
              >
                {alreadySelected ? "Added to batch" : "Add to assignment batch"}
              </Button>
              {rows.some((row) => row.assigned_to) && (
                <Link
                  to="/inbox"
                  search={{ view: "assigned" }}
                  className="inline-flex min-h-11 items-center gap-1.5 text-xs font-medium underline-offset-4 hover:underline"
                >
                  View households <ArrowRight className="size-3.5" aria-hidden="true" />
                </Link>
              )}
            </div>
            {!!basket.length && (
              <details className="rounded-lg border bg-card px-3">
                <summary className="min-h-11 cursor-pointer py-3 text-xs font-medium">
                  Assignment batch · {basket.length} {countLabel(basket.length, "household")}
                </summary>
                <div className="space-y-2 pb-3">
                  <ul className="space-y-1 text-xs">
                    {basket.map((item, index) => (
                      <li
                        key={`${item.key}:${item.unit}`}
                        className="flex items-center justify-between gap-2"
                      >
                        <span className="min-w-0 break-words">
                          {item.address} {item.unit}
                        </span>
                        <Button
                          size="sm"
                          variant="ghost"
                          className="min-h-11"
                          aria-label={`Remove ${item.address}${item.unit ? ` ${item.unit}` : ""} from assignment batch`}
                          onClick={() =>
                            setBasket((items) => items.filter((_, position) => index !== position))
                          }
                        >
                          Remove
                        </Button>
                      </li>
                    ))}
                  </ul>
                  <AssignHouseholds
                    properties={basket}
                    label={`Assign batch (${basket.length})`}
                    onDone={() => setBasket([])}
                  />
                </div>
              </details>
            )}
          </div>
        </details>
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

export function SalesPerformance({ full = false }: { full?: boolean }) {
  const [page, setPage] = useState(1),
    [search, setSearch] = useState(""),
    [inspectMember, setInspectMember] = useState<InspectableTrainingMember | null>(null);
  const { activeOrg } = useWorkspace();
  const fetch = useServerFn(getSalesPerformance);
  const report = useQuery({
    queryKey: ["sales-performance", activeOrg.org_id, page, full, search],
    queryFn: () => fetch({ data: { orgId: activeOrg.org_id, page, size: full ? 25 : 5, search } }),
    refetchInterval: 30_000,
    retry: false,
  });
  if (report.isPending || (report.isFetching && report.isError))
    return (
      <PreLeadLoading title="Loading sales performance…" paused={report.fetchStatus === "paused"} />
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
  const trainingUnavailable = report.data.trainingUnavailable;
  return (
    <div className="space-y-5">
      <section className="min-w-0 space-y-2.5 rounded-xl border bg-card p-3 sm:space-y-3 sm:p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-semibold sm:text-lg">Household outreach</h2>
          {!full && (
            <Button
              variant="outline"
              size="sm"
              className="h-8 px-2.5 text-xs sm:h-9 sm:px-3 sm:text-sm"
              asChild
            >
              <Link to="/inbox" search={{ view: "performance" }}>
                View all performance
              </Link>
            </Button>
          )}
        </div>
        {full && (
          <input
            className="field max-w-sm"
            aria-label="Search salespeople"
            placeholder="Search salesperson"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
          />
        )}
        <p className="text-xs text-muted-foreground">
          {report.data.total} salesperson(s) · Current assignments and recorded outreach.
          <span className="hidden sm:inline">
            {" "}
            Counts reflect logged activity; conversion credit starts at rollout.
          </span>
        </p>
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
            ] as const;
            return (
              <div
                key={r.user_id}
                className="rounded-xl border border-border/80 bg-muted/15 p-2.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <Link
                    to="/inbox"
                    search={{ view: "assigned", owner: r.user_id }}
                    className="flex min-w-0 items-center gap-2 text-sm font-semibold underline-offset-4 hover:underline"
                  >
                    <ProfileAvatar
                      name={r.profile.name}
                      path={r.profile.avatarPath}
                      className="size-7 shrink-0"
                    />
                    <span className="truncate">{r.profile.name}</span>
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
                      className="inline-flex shrink-0 items-center rounded-full focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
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
                <div className="mt-2 grid grid-cols-4 gap-1.5">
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
              </div>
            );
          })}
        </div>
        <div className="hidden max-h-[30rem] overflow-auto md:block">
          <table className="w-full text-left text-sm">
            <thead className="sticky top-0 bg-card">
              <tr>
                {[
                  "Salesperson",
                  "Assigned",
                  "Contacted",
                  "Visited",
                  "Reached",
                  "Follow-ups",
                  "Interested",
                  "Converted",
                  "Training",
                ].map((x) => (
                  <th key={x} className="whitespace-nowrap border-b p-2 font-medium">
                    {x}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {report.data.rows.map((r) => {
                const trainingBadge = compactTrainingLabel(r.training);
                return (
                  <tr key={r.user_id}>
                    <td data-label="Salesperson" className="p-2">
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
                    {[
                      r.assigned,
                      r.contacted,
                      r.visited,
                      r.hits,
                      r.followups,
                      r.interested,
                      r.converted,
                    ].map((v, i) => (
                      <td
                        key={i}
                        data-label={
                          [
                            "Assigned",
                            "Contacted",
                            "Visited",
                            "Reached",
                            "Follow-ups",
                            "Interested",
                            "Converted",
                          ][i]
                        }
                        className="p-2 tabular-nums"
                      >
                        {v}
                      </td>
                    ))}
                    <td data-label="Training" className="p-2">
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
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {full && (
          <div className="flex items-center justify-between gap-2">
            <Button variant="outline" disabled={page === 1} onClick={() => setPage((p) => p - 1)}>
              Previous
            </Button>
            <span className="text-xs">Page {page}</span>
            <Button
              variant="outline"
              disabled={page * 25 >= report.data.total}
              onClick={() => setPage((p) => p + 1)}
            >
              Next
            </Button>
          </div>
        )}
        {!report.data.rows.length && (
          <p className="text-sm text-muted-foreground">No joined salespersons to report yet.</p>
        )}
      </section>

      {full && (
        <section className="min-w-0 space-y-3 rounded-xl border bg-card p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <GraduationCap className="size-5 text-primary" aria-hidden="true" />
              <h2 className="text-lg font-semibold">Sales training &amp; certifications</h2>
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
                Live module completion and quiz results per salesperson across Mass Save courses.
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
                  No joined salespersons to report yet.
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
export function AssignedHouseholds({
  initialOwner,
  initialSearch = "",
  initialStatus = "",
}: {
  initialOwner?: string | undefined;
  initialSearch?: string | undefined;
  initialStatus?: OutreachStatus | "converted" | "" | undefined;
}) {
  const { activeOrg, isAdmin, hasPermission, session } = useWorkspace();
  const orgId = activeOrg.org_id;
  const [archived, setArchived] = useState(false);
  const broad = isAdmin || activeOrg.custom_role === "manager"; // Server always enforces the effective scope.
  const navigate = useNavigate();
  const client = useQueryClient();
  const loadNavigation = useServerFn(listAssignmentNavigation);
  const [page, setPage] = useState(1),
    [search, setSearch] = useState(initialSearch),
    [owner, setOwner] = useState(initialOwner ?? ""),
    [status, setStatus] = useState<OutreachStatus | "converted" | "">(initialStatus);
  const [selected, setSelected] = useState<string[]>([]);
  const fetch = useServerFn(listSalesHouseholds);
  const reviewContext: AssignmentNavigation | undefined =
    !broad || owner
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
  const { data: members } = useOrgMembers(orgId);
  const query = useQuery({
    queryKey: ["sales-households", orgId, session.userId, page, search, owner, status],
    queryFn: () =>
      fetch({
        data: { orgId, page, search, ...(owner ? { owner } : {}), ...(status ? { status } : {}) },
      }),
    enabled: !archived,
    retry: false,
    refetchInterval: 30_000,
  });
  if (archived)
    return (
      <div className="space-y-3 p-4">
        <Button variant="outline" onClick={() => setArchived(false)}>
          Back to active households
        </Button>
        <ArchivedLeads orgId={orgId} preleads />
      </div>
    );
  return (
    <div className="space-y-4 p-4 pb-20 md:p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold">
            {broad ? "Household assignments" : "My households"}
          </h2>
          <p className="text-sm text-muted-foreground">
            {broad
              ? "Review ownership and outreach across your team."
              : "Open an assigned household to record outreach or work on its estimate."}
          </p>
        </div>
        {!broad && (
          <Button variant="outline" className="min-h-11 md:hidden" asChild>
            <Link to="/tasks">My tasks</Link>
          </Button>
        )}
        {reviewContext && (
          <Button
            size="sm"
            variant="outline"
            disabled={startReview.isPending}
            onClick={() => startReview.mutate(reviewContext)}
          >
            <PendingLabel pending={startReview.isPending} label="Opening assignments…">
              Start review
            </PendingLabel>
          </Button>
        )}
        {hasPermission("leads.delete") && (
          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              setArchived(true);
              setSelected([]);
            }}
          >
            Archived households
          </Button>
        )}
        {selected.length > 0 && (
          <AssignHouseholds leadIds={selected} onDone={() => setSelected([])} />
        )}
        {hasPermission("leads.delete") && (
          <BulkActions
            orgId={orgId}
            targets={selected.map((id) => ({ kind: "lead", id }))}
            actions={["archive"]}
            onDone={() => setSelected([])}
          />
        )}
      </div>
      <div className="grid gap-2 sm:flex sm:flex-wrap">
        <input
          className="field w-full sm:max-w-sm"
          aria-label="Search households"
          placeholder="Search household name or address"
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            setPage(1);
            setSelected([]);
          }}
        />
        <select
          className="field w-full sm:max-w-xs"
          aria-label="Outreach status"
          value={status}
          onChange={(e) => {
            setStatus(e.target.value as OutreachStatus | "converted" | "");
            setPage(1);
            setSelected([]);
          }}
        >
          <option value="">All outreach statuses</option>
          <option value="converted">Converted</option>
          {OUTREACH_STATUSES.map((x) => (
            <option key={x} value={x}>
              {OUTREACH_LABELS[x]}
            </option>
          ))}
        </select>
        {broad && (
          <select
            className="field w-full sm:max-w-xs"
            aria-label="Assigned owner"
            value={owner}
            onChange={(e) => {
              setOwner(e.target.value);
              setPage(1);
              setSelected([]);
            }}
          >
            <option value="">All owners</option>
            {members
              ?.filter((m) => m.status === "active")
              .map((m) => (
                <option key={m.user_id} value={m.user_id}>
                  {m.full_name || m.email}
                </option>
              ))}
          </select>
        )}
      </div>
      {query.isPending || (query.isFetching && query.isError) ? (
        <PreLeadLoading title="Loading households…" paused={query.fetchStatus === "paused"} />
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
          <p className="text-xs text-muted-foreground">
            {query.data.total} household(s) · Page {page}
          </p>
          {!query.data.rows.length && (
            <p className="rounded-xl border border-dashed bg-card p-8 text-center text-sm text-muted-foreground">
              No households match this view. An Admin can assign incoming inquiries or properties
              from Explorer.
            </p>
          )}
          {(isAdmin || hasPermission("leads.delete")) && !!query.data.rows.length && (
            <label className="flex min-h-11 cursor-pointer items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={query.data.rows.every((r) => selected.includes(r.id))}
                onChange={(e) =>
                  setSelected(e.target.checked ? query.data.rows.map((r) => r.id) : [])
                }
              />
              Select this page
            </label>
          )}
          <div className="space-y-2">
            {query.data.rows.map((row) => (
              <article
                key={row.id}
                className="flex flex-col gap-3 rounded-xl border bg-card p-4 md:flex-row md:flex-wrap md:items-center md:justify-between"
              >
                <div className="flex min-w-0 flex-1 items-start gap-3">
                  {(isAdmin || hasPermission("leads.delete")) && (
                    <input
                      type="checkbox"
                      aria-label={`Select ${row.name}`}
                      className="mt-1 size-4 shrink-0 accent-primary"
                      checked={selected.includes(row.id)}
                      onChange={(e) =>
                        setSelected((ids) =>
                          e.target.checked ? [...ids, row.id] : ids.filter((id) => id !== row.id),
                        )
                      }
                    />
                  )}
                  <div className="min-w-0">
                    <h3 className="flex flex-wrap items-baseline gap-x-2 gap-y-1 break-words font-semibold">
                      <span className="min-w-0">{row.name}</span>
                      {row.property_unit?.startsWith("unit:") && row.property_unit.slice(5) && (
                        <span className="rounded-full bg-muted px-2 py-0.5 text-xs font-medium">
                          Unit {row.property_unit.slice(5)}
                        </span>
                      )}
                    </h3>
                    <p className="break-words text-sm text-muted-foreground">{row.address}</p>
                    <p className="break-all text-xs text-muted-foreground">
                      {[row.email, row.phone].filter(Boolean).join(" · ")}
                    </p>
                    <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
                      {row.assigned_to ? (
                        <AssigneeAvatars
                          label="Owner"
                          people={[{ ...row.owner, id: row.assigned_to }]}
                        />
                      ) : (
                        <span>Unassigned</span>
                      )}
                      <HouseholdStatus record={row} />
                    </div>
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-2 border-t pt-3 md:flex md:flex-wrap md:border-0 md:pt-0">
                  {row.status !== "lost" && <HouseholdRecordActions record={row} />}
                  <Button
                    size="sm"
                    variant="ghost"
                    className="whitespace-normal max-md:min-h-11"
                    asChild
                  >
                    <Link
                      to="/leads/$leadId"
                      params={{ leadId: row.id }}
                      search={reviewContext ? { assignment: reviewContext } : {}}
                    >
                      Details & history
                    </Link>
                  </Button>
                  {preLeadEstimateGenerationEnabled &&
                    row.is_prelead &&
                    hasPermission("proposals.view") && (
                      <Button
                        size="sm"
                        variant={hasPermission("proposals.create") ? "default" : "outline"}
                        className="whitespace-normal max-md:min-h-11"
                        asChild
                      >
                        <Link
                          to="/property-evaluation"
                          search={{ inquiry: row.id, from: "assigned" }}
                        >
                          <Calculator className="size-4" aria-hidden="true" />
                          {hasPermission("proposals.create")
                            ? "Estimate property"
                            : "Open estimate"}
                        </Link>
                      </Button>
                    )}
                </div>
              </article>
            ))}
          </div>
          <div className="flex justify-between">
            <Button
              variant="outline"
              disabled={page === 1}
              onClick={() => {
                setPage((p) => p - 1);
                setSelected([]);
              }}
            >
              Previous
            </Button>
            <Button
              variant="outline"
              disabled={page * 25 >= query.data.total}
              onClick={() => {
                setPage((p) => p + 1);
                setSelected([]);
              }}
            >
              Next
            </Button>
          </div>
        </>
      )}
    </div>
  );
}

type HouseholdActionRecord = {
  id: string;
  name: string;
  outreach_status?: string | null | undefined;
};

export function HouseholdStatus({ record }: {
  record: { is_prelead: boolean; outreach_status: unknown };
}) {
  const outcome = householdOutcome(record);
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full border bg-card px-2 py-1 text-xs text-foreground">
      <span aria-hidden="true" className="size-2 rounded-full" style={{ background: HOUSEHOLD_MAP_STATUS[outcome] }} />
      {outcome === "converted" ? "Converted" : OUTREACH_LABELS[outcome]}
    </span>
  );
}

export function HouseholdRecordActions({ record }: {
  record: HouseholdActionRecord & { is_prelead: boolean };
}) {
  const { hasPermission } = useWorkspace();
  const [action, setAction] = useState<"outreach" | "move" | null>(null);
  const close = () => setAction(null);
  return (
    <>
      {hasPermission("leads.edit") && (
        <Button size="sm" variant="outline" className="min-h-11" onClick={() => setAction("outreach")}>
          Record outreach
        </Button>
      )}
      {record.is_prelead && hasPermission("inbox.qualify") && canMoveHouseholdToLeads(record.outreach_status) && (
        <Button size="sm" className="min-h-11" onClick={() => setAction("move")}>
          Move to Leads
        </Button>
      )}
      {record.is_prelead && hasPermission("inbox.qualify") && !canMoveHouseholdToLeads(record.outreach_status) && (
        <p className="basis-full self-center text-xs text-muted-foreground">Mark Interested to move to Leads.</p>
      )}
      {action === "outreach" && <HouseholdOutreachDialog target={record} onClose={close} />}
      {action === "move" && <MoveHouseholdDialog target={record} onClose={close} />}
    </>
  );
}

function MoveHouseholdDialog({ target, onClose }: { target: HouseholdActionRecord; onClose: () => void }) {
  const { activeOrg } = useWorkspace();
  const navigate = useNavigate();
  const orgId = activeOrg.org_id;
  const getPreview = useServerFn(getLeadConversionPreview);
  const qualify = useServerFn(qualifyWebsiteLead);
  const refresh = useRefreshSales();
  const [workflow, setWorkflow] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [formError, setFormError] = useState("");
  const preview = useQuery({
    queryKey: ["lead-conversion-preview", orgId, target.id, "household"],
    queryFn: () => getPreview({ data: { orgId, leadId: target.id, household: true } }),
    retry: false,
  });
  const choices = preview.data?.workflows ?? [];
  const selected = workflow || choices.find(({ id }) => id === "general_rebates")?.id || choices[0]?.id || "";
  const move = useMutation({
    mutationFn: (contact?: { email?: string | undefined; phone?: string | undefined }) =>
      qualify({ data: {
        orgId, leadId: target.id, workflowType: selected, household: true,
        ...(contact ? { contact } : {}),
      } }),
    onSuccess: () => {
      onClose();
      refresh(orgId, target.id);
      toast.success("Household moved to Leads.", {
        action: { label: "View lead", onClick: () => void navigate({ to: "/leads/$leadId", params: { leadId: target.id } }) },
      });
    },
    onError: (error) => setFormError(userErrorMessage(error, "Could not move this household. Try again.")),
  });
  return (
    <Dialog open onOpenChange={(open) => { if (!open && !move.isPending) onClose(); }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Move to Leads</DialogTitle>
          <DialogDescription>{target.name} will enter the selected workflow as Qualified.</DialogDescription>
        </DialogHeader>
        {preview.isPending ? <PreLeadLoading compact title="Loading workflows…" /> : preview.isError ? (
          <div role="alert" className="space-y-2">
            <p>Could not load workflows for this household.</p>
            <Button type="button" variant="outline" onClick={() => void preview.refetch()}>Retry</Button>
          </div>
        ) : (
          <form className="space-y-4" onSubmit={(event) => {
            event.preventDefault();
            if (!selected || move.isPending) return;
            setFormError("");
            if (preview.data.hasContact) { move.mutate(undefined); return; }
            const contact = leadContactFields.safeParse({ email, phone });
            if (!contact.success || (!contact.data.email && !contact.data.phone)) {
              setFormError(contact.success ? "Enter an email or phone number." : contact.error.issues[0]?.message ?? "Check the contact details.");
              return;
            }
            move.mutate(contact.data);
          }}>
            <label className="block text-sm">Installation workflow
              <select className="field mt-1" value={selected} disabled={move.isPending} onChange={(event) => setWorkflow(event.target.value)}>
                {choices.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
              </select>
            </label>
            {!preview.data.hasContact && (
              <fieldset className="space-y-2" disabled={move.isPending}>
                <legend className="text-sm font-medium">Add an email or phone</legend>
                <label className="block text-sm">Email <Input type="email" value={email} onChange={(event) => setEmail(event.target.value)} /></label>
                <label className="block text-sm">Phone <Input type="tel" value={phone} onChange={(event) => setPhone(event.target.value)} /></label>
              </fieldset>
            )}
            {formError && <p role="alert" className="text-sm text-destructive">{formError}</p>}
            <DialogFooter>
              <Button type="button" variant="outline" disabled={move.isPending} onClick={onClose}>Cancel</Button>
              <Button type="submit" disabled={!selected || move.isPending}>
                <PendingLabel pending={move.isPending} label="Moving to Leads…">Move to Leads</PendingLabel>
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}

function HouseholdOutreachDialog({
  target,
  onClose,
}: {
  target: HouseholdActionRecord;
  onClose: () => void;
}) {
  const { activeOrg } = useWorkspace();
  const orgId = activeOrg.org_id;
  const [next, setNext] = useState<OutreachStatus>(OUTREACH_STATUSES.find((status) => status === target.outreach_status) ?? "not_contacted"),
    [note, setNote] = useState(""),
    [date, setDate] = useState("");
  const [activity, setActivity] = useState<ActivityInput["type"]>("call"),
    [outcome, setOutcome] = useState("Answered");
  const update = useServerFn(updateHouseholdOutreach);
  const log = useServerFn(logLeadActivity);
  const refresh = useRefreshSales();
  const mutation = useMutation({
    mutationFn: () =>
      update({
        data: {
          orgId,
          leadId: target.id,
          status: next,
          note,
          ...(date ? { followup: `${date}T12:00:00Z` } : {}),
        },
      }),
    onSuccess: () => {
      onClose();
      refresh(orgId, target.id);
      toast.success("Outreach updated.");
    },
    onError: (e) =>
      toast.error(userErrorMessage(e, "We couldn’t save the household change. Try again.")),
  });
  const contact = useMutation({
    mutationFn: () =>
      log({ data: { orgId, leadId: target.id, activity: { type: activity, outcome, note } } }),
    onSuccess: () => {
      refresh(orgId, target.id);
      toast.success("Activity recorded.");
    },
    onError: (e) =>
      toast.error(userErrorMessage(e, "We couldn’t save the household change. Try again.")),
  });
  return (
      <Dialog
        open
        onOpenChange={(open) => {
          if (!open && !mutation.isPending && !contact.isPending) onClose();
        }}
      >
        <DialogContent className="max-h-[90dvh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Outreach · {target?.name}</DialogTitle>
            <DialogDescription>
              Log successful contact separately from the current outreach status. Activity history
              preserves who performed each action.
            </DialogDescription>
          </DialogHeader>
          <label className="text-sm">
            Notes
            <textarea
              className="field mt-1"
              value={note}
              maxLength={500}
              onChange={(e) => setNote(e.target.value)}
            />
          </label>
          <fieldset className="space-y-2 rounded-lg border p-3">
            <legend className="px-1 text-sm font-medium">Log a contact attempt or visit</legend>
            <div className="flex gap-2">
              <select
                aria-label="Activity type"
                className="field"
                value={activity}
                onChange={(e) => {
                  const t = e.target.value as ActivityInput["type"];
                  setActivity(t);
                  setOutcome(ACTIVITY_OUTCOMES[t][0]);
                }}
              >
                {ACTIVITY_TYPES.map((x) => (
                  <option key={x}>{x}</option>
                ))}
              </select>
              <select
                aria-label="Activity outcome"
                className="field"
                value={outcome}
                onChange={(e) => setOutcome(e.target.value)}
              >
                {ACTIVITY_OUTCOMES[activity].map((x) => (
                  <option key={x}>{x}</option>
                ))}
              </select>
            </div>
            <Button variant="outline" disabled={contact.isPending} onClick={() => contact.mutate()}>
              <PendingLabel pending={contact.isPending} label="Saving activity…">
                Save activity
              </PendingLabel>
            </Button>
          </fieldset>
          <label className="text-sm">
            Current status
            <select
              className="field mt-1"
              value={next}
              onChange={(e) => setNext(e.target.value as OutreachStatus)}
            >
              {OUTREACH_STATUSES.map((x) => (
                <option key={x} value={x}>
                  {OUTREACH_LABELS[x]}
                </option>
              ))}
            </select>
          </label>
          <label className="text-sm">
            Next follow-up (required for Follow-Up Required)
            <input
              type="date"
              className="field mt-1"
              value={date}
              onChange={(e) => setDate(e.target.value)}
            />
          </label>
          <Button
            disabled={mutation.isPending || (next === "follow_up" && !date)}
            onClick={() => mutation.mutate()}
          >
            <PendingLabel pending={mutation.isPending} label="Saving status…">
              Save status
            </PendingLabel>
          </Button>
        </DialogContent>
      </Dialog>
  );
}
