import { createFileRoute, Link } from "@tanstack/react-router";
import { CustomerPortalAccess } from "@/components/app/portal-accounts";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useId, useRef, useState } from "react";
import { ChevronRight, Search, X } from "lucide-react";

import { listLeads } from "@/lib/leads.functions";
import { listCustomerPortalStatuses } from "@/lib/portal-accounts.functions";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { SectionSelect } from "@/components/ui/section-select";
import { memberName, useOrgMembers } from "@/components/app/use-org-members";
import { LeadOwnerAvatar } from "@/components/app/leads-ui";
import { countLabel } from "@/lib/count-label";
import { LEADS_PAGE_SIZE } from "@/lib/schemas";
import {
  useWorkspace,
  StickyPageHeader,
  EmptyState,
  ListSkeleton,
} from "@/components/app/workspace";
import { formatCurrency, formatDate } from "@/lib/active-org";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

export const Route = createFileRoute("/_authenticated/customers")({
  head: () => ({
    meta: [
      { title: "Customers — ZeroGrid CRM" },
      { name: "description", content: "Every won lead, now a customer of your organization." },
      { property: "og:title", content: "Customers — ZeroGrid CRM" },
      { property: "og:description", content: "Every won lead in one place." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: CustomersPage,
});

function CustomersPage() {
  const { activeOrg, isAdmin, session, hasPermission } = useWorkspace();
  const fetchLeads = useServerFn(listLeads);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const [ownerScope, setOwnerScope] = useState<"all" | "mine">("all");
  const searchId = useId();
  const searchInput = useRef<HTMLInputElement>(null);
  const searchTrigger = useRef<HTMLButtonElement>(null);

  const canFilterOwner = isAdmin;
  const trimmedSearch = search.trim();
  const showSearch = searchOpen || Boolean(trimmedSearch);

  const { data, isLoading, isError, isPlaceholderData, refetch } = useQuery({
    queryKey: ["customers", activeOrg.org_id, page, trimmedSearch, ownerScope],
    queryFn: () =>
      fetchLeads({
        data: {
          orgId: activeOrg.org_id,
          page,
          wonOnly: true,
          ...(trimmedSearch ? { search: trimmedSearch } : {}),
          ...(canFilterOwner && ownerScope === "mine" ? { owner: session.userId } : {}),
        },
      }),
    staleTime: 60_000,
    placeholderData: keepPreviousData,
  });
  const { data: members } = useOrgMembers(activeOrg.org_id);
  const loadPortalStatuses = useServerFn(listCustomerPortalStatuses);
  const leadIds = data?.leads.map((lead) => lead.id) ?? [];
  const portalStatuses = useQuery({
    queryKey: ["portal-accounts", "customer-statuses", activeOrg.org_id, leadIds],
    queryFn: () => loadPortalStatuses({ data: { orgId: activeOrg.org_id, leadIds } }),
    enabled: isAdmin && !isPlaceholderData && leadIds.length > 0,
  });
  const statusByLead = new Map<string, string>();
  for (const row of portalStatuses.data ?? []) {
    const status =
      row.status === "active"
        ? "Active"
        : row.status === "disabled"
          ? "Disabled"
          : row.status === "invited"
            ? "Invited"
            : "Sign-in pending";
    const previous = statusByLead.get(row.leadId);
    if (!previous || previous === "Disabled" || status === "Active")
      statusByLead.set(row.leadId, status);
  }

  const total = data?.total ?? 0;
  const pageCount = Math.max(1, Math.ceil(total / LEADS_PAGE_SIZE));
  const hasFilters = Boolean(trimmedSearch) || (canFilterOwner && ownerScope === "mine");

  function toggleSearch() {
    if (showSearch) {
      setSearch("");
      setPage(1);
      setSearchOpen(false);
      searchTrigger.current?.focus();
    } else {
      setSearchOpen(true);
      requestAnimationFrame(() => searchInput.current?.focus());
    }
  }

  function clearFilters() {
    setSearch("");
    setOwnerScope("all");
    setPage(1);
    setSearchOpen(false);
  }

  return (
    <>
      <StickyPageHeader className="border-b border-border">
        <div className="mx-auto max-w-7xl px-4 py-2 md:px-6 md:py-3 lg:px-8">
          <div className="flex flex-wrap items-center gap-2 sm:flex-nowrap lg:gap-3">
            <div className="mr-auto flex min-w-0 items-baseline gap-2.5">
              <h1 className="sr-only font-display text-2xl font-semibold tracking-tight md:not-sr-only lg:text-3xl">
                Customers
              </h1>
              {data && (
                <span className="shrink-0 text-sm font-medium tabular-nums text-muted-foreground">
                  {total} {countLabel(total, "won deal")}
                </span>
              )}
            </div>
            {canFilterOwner && (
              <SectionSelect
                label="Customer scope"
                value={ownerScope}
                onChange={(value) => {
                  setOwnerScope(value === "mine" ? "mine" : "all");
                  setPage(1);
                }}
                className="shrink-0"
                selectClassName="rounded-md border-transparent bg-muted/45 pr-8 pl-2 text-sm font-medium hover:bg-muted"
              >
                <option value="all">All customers</option>
                <option value="mine">My customers</option>
              </SectionSelect>
            )}
            <Button
              ref={searchTrigger}
              type="button"
              variant="ghost"
              size="icon"
              className="size-11 sm:hidden"
              aria-label={showSearch ? "Close customer search" : "Search customers"}
              aria-expanded={showSearch}
              aria-controls={searchId}
              onClick={toggleSearch}
            >
              {showSearch ? <X aria-hidden="true" /> : <Search aria-hidden="true" />}
            </Button>
            <div
              id={searchId}
              className={cn(
                "relative order-last w-full sm:order-none sm:block sm:min-w-36 sm:flex-1 sm:max-w-60 lg:max-w-72",
                !showSearch && "hidden",
              )}
            >
              <Search
                aria-hidden="true"
                className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
              />
              <Input
                ref={searchInput}
                type="search"
                aria-label="Find a customer"
                placeholder="Find a customer"
                className="min-h-11 bg-background pl-9 shadow-none"
                value={search}
                onChange={(event) => {
                  setSearch(event.target.value);
                  setPage(1);
                }}
              />
            </div>
          </div>
        </div>
      </StickyPageHeader>

      <div className="mx-auto max-w-7xl space-y-4 px-3 py-4 sm:px-4 md:px-6 md:py-6 lg:px-8">
        {isLoading && !data ? (
          <ListSkeleton layout="people" message="Loading customers…" />
        ) : isError && !data ? (
          <EmptyState
            title="Could not load customers"
            description="Try loading the customer list again."
            action={
              <Button className="min-h-11" onClick={() => void refetch()}>
                Try again
              </Button>
            }
          />
        ) : total === 0 && hasFilters ? (
          <EmptyState
            title="No matching customers"
            description="Try a different name, email, or phone number."
            action={
              <Button variant="outline" className="min-h-11" onClick={clearFilters}>
                Clear filters
              </Button>
            }
          />
        ) : total === 0 ? (
          <EmptyState
            title="No customers yet"
            description="Leads appear here as soon as you mark them as won."
            action={
              hasPermission("leads.view") ? (
                <Button asChild variant="outline" className="min-h-11">
                  <Link to="/leads">View leads</Link>
                </Button>
              ) : undefined
            }
          />
        ) : (
          <>
            <div className="sm:overflow-hidden sm:rounded-lg sm:border sm:border-border sm:bg-card">
              <Table mobileLayout="cards" className="mobile-record-stack" aria-label="Customers">
                <TableHeader>
                  <TableRow>
                    <TableHead>Customer</TableHead>
                    <TableHead>Contact</TableHead>
                    <TableHead>Owner</TableHead>
                    <TableHead className="text-right">Est. value</TableHead>
                    <TableHead className="text-right">Created</TableHead>
                    {isAdmin && <TableHead className="text-right">Portal</TableHead>}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {(data?.leads ?? []).map((lead) => (
                    <TableRow key={lead.id} className="sm:hover:bg-muted/35">
                      <TableCell className="mobile-record-title font-medium">
                        <Link
                          to="/leads/$leadId"
                          params={{ leadId: lead.id }}
                          className="flex min-h-11 items-center justify-between gap-2 rounded-sm text-base font-semibold focus-visible:outline-2 focus-visible:outline-ring sm:block sm:min-h-0 sm:text-sm sm:font-medium sm:hover:underline"
                        >
                          <span className="min-w-0 break-words">{lead.name}</span>
                          <ChevronRight
                            className="size-4 shrink-0 text-muted-foreground sm:hidden"
                            aria-hidden="true"
                          />
                        </Link>
                        {lead.address && (
                          <p className="hidden truncate text-xs font-normal text-muted-foreground sm:mt-0.5 sm:block sm:max-w-xs">
                            {lead.address}
                          </p>
                        )}
                      </TableCell>
                      <TableCell className="mobile-record-subtitle text-muted-foreground">
                        <div className="hidden space-y-0.5 text-sm sm:block">
                          {lead.email && <p className="truncate sm:max-w-52">{lead.email}</p>}
                          {lead.phone && (
                            <p className="text-xs tabular-nums text-muted-foreground">
                              {lead.phone}
                            </p>
                          )}
                          {!lead.email && !lead.phone && <span>—</span>}
                        </div>
                        <div className="space-y-0.5 text-xs sm:hidden">
                          {lead.address && <p className="break-words">{lead.address}</p>}
                          {(lead.email || lead.phone) && (
                            <p className="break-all text-muted-foreground/90">
                              {[lead.email, lead.phone].filter(Boolean).join(" · ")}
                            </p>
                          )}
                        </div>
                      </TableCell>
                      <TableCell className="mobile-record-owner">
                        <span className="sm:hidden">
                          {lead.assigned_to
                            ? ((members && memberName(members, lead.assigned_to)) ?? "Team member")
                            : "Unassigned"}
                        </span>
                        <div className="hidden sm:block">
                          <LeadOwnerAvatar members={members} ownerId={lead.assigned_to} />
                        </div>
                      </TableCell>
                      <TableCell className="mobile-record-fact text-right tabular-nums">
                        {lead.estimated_value != null
                          ? formatCurrency(Number(lead.estimated_value))
                          : "—"}
                      </TableCell>
                      <TableCell className="mobile-record-fact text-right text-muted-foreground">
                        {formatDate(lead.created_at)}
                      </TableCell>
                      {isAdmin && (
                        <TableCell className="mobile-record-actions text-right">
                          {!isPlaceholderData && (
                            <div className="flex flex-wrap items-center justify-between gap-2 sm:justify-end">
                              <div className="flex items-center gap-1.5">
                                <span className="text-xs font-medium text-muted-foreground sm:hidden">
                                  Portal
                                </span>
                                <Badge
                                  variant={
                                    statusByLead.get(lead.id) === "Active" ? "default" : "secondary"
                                  }
                                >
                                  {portalStatuses.isError
                                    ? "Unavailable"
                                    : portalStatuses.isPending
                                      ? "Checking…"
                                      : (statusByLead.get(lead.id) ?? "No account")}
                                </Badge>
                              </div>
                              <CustomerPortalAccess orgId={activeOrg.org_id} customer={lead} />
                            </div>
                          )}
                        </TableCell>
                      )}
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
            {pageCount > 1 && (
              <div
                className="flex flex-wrap items-center justify-between gap-3"
                aria-label="Customer pages"
                role="group"
              >
                <p className="text-sm text-muted-foreground">
                  Page {page} of {pageCount}
                </p>
                <div className="flex gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    className="min-h-11 sm:min-h-9"
                    disabled={page <= 1 || isPlaceholderData}
                    onClick={() => setPage((p) => p - 1)}
                  >
                    Previous
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    className="min-h-11 sm:min-h-9"
                    disabled={page >= pageCount || isPlaceholderData}
                    onClick={() => setPage((p) => p + 1)}
                  >
                    Next
                  </Button>
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </>
  );
}
