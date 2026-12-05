import { createFileRoute, Link } from "@tanstack/react-router";
import { CustomerPortalAccess } from "@/components/app/portal-accounts";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { ChevronRight } from "lucide-react";

import { listLeads } from "@/lib/leads.functions";
import { listCustomerPortalStatuses } from "@/lib/portal-accounts.functions";
import { Badge } from "@/components/ui/badge";
import { LeadOwnerAvatar, memberName, useOrgMembers } from "@/components/app/leads-ui";
import { countLabel } from "@/lib/count-label";
import { LEADS_PAGE_SIZE } from "@/lib/schemas";
import { useWorkspace, PageHeader, EmptyState, ListSkeleton } from "@/components/app/workspace";
import { formatCurrency, formatDate } from "@/lib/active-org";
import { Button } from "@/components/ui/button";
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
      { title: "Customers — Servn CRM" },
      { name: "description", content: "Every won lead, now a customer of your organization." },
      { property: "og:title", content: "Customers — Servn CRM" },
      { property: "og:description", content: "Every won lead in one place." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: CustomersPage,
});

function CustomersPage() {
  const { activeOrg, isAdmin, hasPermission } = useWorkspace();
  const fetchLeads = useServerFn(listLeads);
  const [page, setPage] = useState(1);

  const { data, isLoading, isError, isPlaceholderData, refetch } = useQuery({
    queryKey: ["customers", activeOrg.org_id, page],
    queryFn: () => fetchLeads({ data: { orgId: activeOrg.org_id, page, wonOnly: true } }),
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

  return (
    <>
      <PageHeader
        title="Customers"
        description={data ? `${total} won ${countLabel(total, "deal")}` : ""}
      />
      <div className="space-y-4 px-3 py-4 sm:px-4 md:p-8">
        {isLoading && !data ? (
          <ListSkeleton message="Loading customer records..." />
        ) : isError && !data ? (
          <EmptyState
            title="Could not load customers"
            description="Try loading the customer list again."
            action={<Button onClick={() => void refetch()}>Try again</Button>}
          />
        ) : total === 0 ? (
          <EmptyState
            title="No customers yet"
            description="Leads appear here as soon as you mark them as won."
            action={hasPermission("leads.view") ? (
              <Button asChild variant="outline" className="min-h-11">
                <Link to="/leads">View leads</Link>
              </Button>
            ) : undefined}
          />
        ) : (
          <>
            <div className="sm:overflow-hidden sm:rounded-lg sm:border sm:border-border sm:bg-card">
              <Table mobileLayout="cards" className="mobile-record-stack" aria-label="Customers">
                <TableHeader>
                  <TableRow>
                    <TableHead>Name</TableHead>
                    <TableHead>Contact</TableHead>
                    <TableHead>Owner</TableHead>
                    <TableHead className="text-right">Est. value</TableHead>
                    <TableHead className="text-right">Lead created</TableHead>
                    {isAdmin && <TableHead className="text-right">Portal</TableHead>}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {(data?.leads ?? []).map((lead) => (
                    <TableRow key={lead.id}>
                      <TableCell className="mobile-record-title font-medium">
                        <Link
                          to="/leads/$leadId"
                          params={{ leadId: lead.id }}
                          className="flex min-h-11 items-center justify-between gap-2 rounded-sm text-base font-semibold focus-visible:outline-2 focus-visible:outline-ring sm:inline sm:text-sm sm:font-medium sm:hover:underline"
                        >
                          <span className="min-w-0 break-words">{lead.name}</span>
                          <ChevronRight className="size-4 shrink-0 text-muted-foreground sm:hidden" aria-hidden="true" />
                        </Link>
                      </TableCell>
                      <TableCell className="mobile-record-subtitle text-muted-foreground">
                        <span className="hidden sm:inline">{lead.email ?? lead.phone ?? "—"}</span>
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs sm:hidden">
                          {lead.address && <span>{lead.address}</span>}
                          {(lead.email || lead.phone) && <span>{lead.email || lead.phone}</span>}
                        </div>
                      </TableCell>
                      <TableCell className="mobile-record-owner">
                        <span className="sm:hidden">
                          {lead.assigned_to ? (members && memberName(members, lead.assigned_to)) ?? "Team member" : "Unassigned"}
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
                            <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 sm:justify-end">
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
            <div className="flex flex-wrap items-center justify-between gap-3" aria-label="Customer pages" role="group">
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
          </>
        )}
      </div>
    </>
  );
}
