import { createFileRoute, Link } from "@tanstack/react-router";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { lazy, Suspense, useState } from "react";
import { toast } from "sonner";
import {
  Inbox as InboxIcon,
  CheckCircle2,
  XCircle,
  Clock,
  Mail,
  Phone,
  MapPin,
  ExternalLink,
  Flame,
  Search,
  UserCheck,
  Building,
  Map,
} from "lucide-react";

import { listLeads, qualifyWebsiteLead, rejectWebsiteLead, type Lead } from "@/lib/leads.functions";
import { countLabel } from "@/lib/count-label";
import { LEADS_PAGE_SIZE, LEAD_STATUSES, type LeadStatus } from "@/lib/schemas";
import { useWorkspace, PageHeader, EmptyState, ListSkeleton } from "@/components/app/workspace";
import { useOrgMembers, memberName, StatusBadge, OwnerSelect } from "@/components/app/leads-ui";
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
  component: PreLeadsPage,
});

type InboxTab = "pending" | "qualified" | "archived" | "all";

const PropertyExplorer = lazy(() => import("@/components/app/property-explorer"));

function PreLeadsPage() {
  const { activeOrg, hasPermission } = useWorkspace();
  const [view, setView] = useState<"properties" | "inquiries">("properties");
  if (!hasPermission("inbox.view"))
    return (
      <p className="p-8 text-sm text-muted-foreground">
        You do not have permission to view Pre-Leads.
      </p>
    );
  return (
    <div
      className={view === "properties" ? "flex h-[calc(100dvh-4rem)] min-h-[580px] flex-col" : ""}
    >
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 px-3 py-3 md:px-5">
        <h1 className="text-xl font-semibold tracking-tight">Pre-Leads</h1>
        <div className="flex gap-2" aria-label="Pre-Leads workspace">
          <Button
            variant={view === "properties" ? "default" : "outline"}
            onClick={() => setView("properties")}
          >
            <Map className="mr-2 size-4" />
            Property explorer
          </Button>
          <Button
            variant={view === "inquiries" ? "default" : "outline"}
            onClick={() => setView("inquiries")}
          >
            <InboxIcon className="mr-2 size-4" />
            Incoming inquiries
          </Button>
        </div>
      </div>
      {view === "properties" ? (
        <Suspense
          fallback={
            <div role="status" className="p-8 text-sm text-muted-foreground">
              Loading property explorer…
            </div>
          }
        >
          <PropertyExplorer key={activeOrg.org_id} />
        </Suspense>
      ) : (
        <InboxPage />
      )}
    </div>
  );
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
    } else {
      remainingLines.push(line);
    }
  }

  const text = remainingLines
    .join("\n")
    .replace(/^Client Notes:\s*/, "")
    .trim();
  return { tags, text };
}

function InboxPage() {
  const { activeOrg } = useWorkspace();
  const queryClient = useQueryClient();
  const fetchLeads = useServerFn(listLeads);
  const qualify = useServerFn(qualifyWebsiteLead);
  const reject = useServerFn(rejectWebsiteLead);
  const { data: members } = useOrgMembers(activeOrg.org_id);

  const [tab, setTab] = useState<InboxTab>("pending");
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");

  // Dialog states
  const [qualifyLead, setQualifyLead] = useState<Lead | null>(null);
  const [targetStatus, setTargetStatus] = useState<LeadStatus>("qualified");
  const [assignedTo, setAssignedTo] = useState<string>("");
  const [estimatedValue, setEstimatedValue] = useState<string>("");
  const [qualifyNote, setQualifyNote] = useState<string>("");

  const [rejectLead, setRejectLead] = useState<Lead | null>(null);
  const [rejectReason, setRejectReason] = useState<string>("Spam / Unqualified");

  const { data, isLoading } = useQuery({
    queryKey: ["inbox-leads", activeOrg.org_id, tab, page, search],
    queryFn: () =>
      fetchLeads({
        data: {
          orgId: activeOrg.org_id,
          page,
          mode: "inbox",
          inboxTab: tab,
          ...(search ? { search } : {}),
        },
      }),
    staleTime: 60_000,
    placeholderData: keepPreviousData,
  });

  const qualifyMutation = useMutation({
    mutationFn: () =>
      qualify({
        data: {
          orgId: activeOrg.org_id,
          leadId: qualifyLead!.id,
          status: targetStatus,
          assignedTo: assignedTo || undefined,
          estimatedValue: estimatedValue ? Number(estimatedValue) : undefined,
          notes: qualifyNote.trim() || undefined,
        },
      }),
    onSuccess: () => {
      toast.success("Inquiry qualified and moved to main pipeline!");
      setQualifyLead(null);
      setQualifyNote("");
      setEstimatedValue("");
      queryClient.invalidateQueries();
    },
    onError: (err) => {
      toast.error(`Could not qualify lead: ${err.message}`);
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
      toast.error(`Could not archive inquiry: ${err.message}`);
    },
  });

  const total = data?.total ?? 0;
  const pageCount = Math.max(1, Math.ceil(total / LEADS_PAGE_SIZE));

  return (
    <>
      <PageHeader
        title="Incoming inquiries"
        description="Intake workspace to review, qualify and import incoming inquiries and pre-leads before whole-home project workflows begin."
        action={
          <div className="flex flex-wrap gap-2">
            <ExportLeadsButton
              orgId={activeOrg.org_id}
              buttonLabel="Export Pre-Leads"
              filters={{
                ...(tab === "pending"
                  ? { status: "new" as const }
                  : tab === "archived"
                    ? { status: "lost" as const }
                    : {}),
                ...(search ? { search } : {}),
              }}
            />
            <ImportLeadsDialog
              orgId={activeOrg.org_id}
              buttonLabel="Import Pre-Leads"
              title="Import Pre-Leads from CSV"
              defaultSource="pre-lead"
            />
          </div>
        }
      />

      <div className="space-y-6 p-4 md:p-8 max-w-7xl">
        {/* Navigation Tabs */}
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-border pb-4">
          <div className="flex flex-wrap items-center gap-2">
            {[
              { id: "pending", label: "Needs Review" },
              { id: "qualified", label: "Qualified / Pipeline" },
              { id: "archived", label: "Archived / Unqualified" },
              { id: "all", label: "All Pre-Leads" },
            ].map((t) => {
              const isActive = tab === t.id;
              return (
                <button
                  key={t.id}
                  onClick={() => {
                    setTab(t.id as InboxTab);
                    setPage(1);
                  }}
                  className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-medium transition-colors cursor-pointer ${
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
              placeholder="Search pre-leads…"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              className="h-9 pl-9 text-xs"
            />
          </div>
        </div>

        {/* Content List */}
        {isLoading || !data ? (
          <ListSkeleton rows={4} />
        ) : data.leads.length === 0 ? (
          <div className="py-12 text-center bg-card rounded-2xl border border-border p-8">
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-muted/60 text-muted-foreground mb-4">
              <CheckCircle2 className="h-7 w-7 text-emerald-600" />
            </div>
            <h3 className="font-display font-semibold text-lg text-foreground">
              {tab === "pending" ? "Pre-Leads queue is all caught up!" : "No pre-leads found"}
            </h3>
            <p className="mt-1 text-sm text-muted-foreground max-w-md mx-auto">
              {tab === "pending"
                ? "All incoming website inquiries and imported pre-leads have been reviewed and qualified or archived."
                : "Try adjusting your search query or tab filter."}
            </p>
          </div>
        ) : (
          <div className="space-y-4">
            {data.leads.map((lead) => {
              const { tags, text } = parseInquiryDetails(lead.notes);
              const isPending = lead.status === "new";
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
                          className="text-[10px] py-0 border font-medium bg-muted/40 text-muted-foreground"
                        >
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

                    {/* Actions Panel */}
                    <div className="flex lg:flex-col items-center lg:items-end gap-2 shrink-0 pt-2 lg:pt-0 border-t lg:border-t-0 border-border">
                      {isPending ? (
                        <>
                          <Button
                            size="sm"
                            onClick={() => {
                              setQualifyLead(lead);
                              setTargetStatus("qualified");
                              setAssignedTo(lead.assigned_to || "");
                              setEstimatedValue(
                                lead.estimated_value ? String(lead.estimated_value) : "",
                              );
                            }}
                            className="h-8 gap-1.5 bg-sidebar text-white hover:bg-[#153825] cursor-pointer"
                          >
                            <CheckCircle2 className="h-3.5 w-3.5 text-[#c6f279]" />
                            <span>Qualify & Move</span>
                          </Button>

                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => setRejectLead(lead)}
                            className="h-8 gap-1 text-muted-foreground hover:text-destructive hover:border-destructive/40 cursor-pointer"
                          >
                            <XCircle className="h-3.5 w-3.5" />
                            <span>Reject</span>
                          </Button>
                        </>
                      ) : (
                        <Button size="sm" variant="outline" asChild className="h-8 gap-1">
                          <Link to="/leads/$leadId" params={{ leadId: lead.id }}>
                            <span>View in Pipeline</span>
                            <ExternalLink className="h-3 w-3" />
                          </Link>
                        </Button>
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
              Page {page} of {pageCount} ({total} {countLabel(total, "inquiry")})
            </div>
            <div className="flex gap-2">
              <Button
                variant="outline"
                size="sm"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
              >
                Previous
              </Button>
              <Button
                variant="outline"
                size="sm"
                disabled={page >= pageCount}
                onClick={() => setPage((p) => Math.min(pageCount, p + 1))}
              >
                Next
              </Button>
            </div>
          </div>
        )}
      </div>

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
            {/* Target Status Dropdown with Dynamic Statuses */}
            <div className="space-y-1.5">
              <Label htmlFor="target-status">Initial Pipeline Stage / Status</Label>
              <Select
                value={targetStatus}
                onValueChange={(val) => setTargetStatus(val as LeadStatus)}
              >
                <SelectTrigger id="target-status">
                  <SelectValue placeholder="Select pipeline stage" />
                </SelectTrigger>
                <SelectContent>
                  {data?.config?.leadStatuses && data.config.leadStatuses.length > 0 ? (
                    data.config.leadStatuses
                      .filter((s) => s.isActive && !s.isLost)
                      .map((s) => (
                        <SelectItem key={s.id} value={s.id}>
                          <div className="flex items-center gap-2">
                            <Badge
                              variant="outline"
                              className={cn("text-[10px] py-0 border", s.color)}
                            >
                              {s.name}
                            </Badge>
                            {s.description && (
                              <span className="text-xs text-muted-foreground truncate max-w-[200px]">
                                — {s.description}
                              </span>
                            )}
                          </div>
                        </SelectItem>
                      ))
                  ) : (
                    <>
                      <SelectItem value="qualified">Qualified (Ready for Quote)</SelectItem>
                      <SelectItem value="contacted">Contacted (Outreach in progress)</SelectItem>
                      <SelectItem value="quoted">Quoted (Proposal prepared)</SelectItem>
                      <SelectItem value="new">New (Uncontacted Lead)</SelectItem>
                    </>
                  )}
                </SelectContent>
              </Select>
            </div>

            {/* Owner Assignment */}
            <div className="space-y-1.5">
              <Label htmlFor="assignee">Assign Sales Representative</Label>
              <OwnerSelect
                id="assignee"
                orgId={activeOrg.org_id}
                value={assignedTo}
                onChange={setAssignedTo}
              />
            </div>

            {/* Estimated Value */}
            <div className="space-y-1.5">
              <Label htmlFor="est-value">Estimated Project Value ($)</Label>
              <Input
                id="est-value"
                type="number"
                placeholder="e.g. 18500"
                value={estimatedValue}
                onChange={(e) => setEstimatedValue(e.target.value)}
              />
            </div>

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
              onClick={() => qualifyMutation.mutate()}
              disabled={qualifyMutation.isPending}
              className="bg-sidebar text-white hover:bg-[#153825]"
            >
              {qualifyMutation.isPending ? "Moving…" : "Qualify & Move to Pipeline"}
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
              {rejectMutation.isPending ? "Archiving…" : "Archive Inquiry"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
