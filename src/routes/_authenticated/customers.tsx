import { createFileRoute, Link } from "@tanstack/react-router";
import { CustomerPortalAccess } from "@/components/app/portal-accounts";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";

import { listLeads } from "@/lib/leads.functions";
import { listCustomerPortalStatuses } from "@/lib/portal-accounts.functions";
import { Badge } from "@/components/ui/badge";
import { LeadOwnerAvatar, useOrgMembers } from "@/components/app/leads-ui";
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
  const { activeOrg, isAdmin } = useWorkspace();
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
      <div className="space-y-4 p-4 md:p-8">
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
          />
        ) : (
          <>
            <div className="overflow-hidden rounded-lg border border-border bg-card">
              <Table mobileLayout="cards">
                <TableHeader>
                  <TableRow>
                    <TableHead>Name</TableHead>
                    <TableHead>Contact</TableHead>
                    <TableHead>Owner</TableHead>
                    <TableHead className="text-right">Est. value</TableHead>
                    <TableHead className="text-right">Won on</TableHead>
                    {isAdmin && <TableHead className="text-right">Portal</TableHead>}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {(data?.leads ?? []).map((lead) => (
                    <TableRow key={lead.id}>
                      <TableCell className="font-medium">
                        <Link
                          to="/leads/$leadId"
                          params={{ leadId: lead.id }}
                          className="hover:underline"
                        >
                          {lead.name}
                        </Link>
                      </TableCell>
                      <TableCell className="text-muted-foreground">
                        {lead.email ?? lead.phone ?? "—"}
                      </TableCell>
                      <TableCell>
                        <LeadOwnerAvatar members={members} ownerId={lead.assigned_to} />
                      </TableCell>
                      <TableCell className="text-right">
                        {lead.estimated_value != null
                          ? formatCurrency(Number(lead.estimated_value))
                          : "—"}
                      </TableCell>
                      <TableCell className="text-right text-muted-foreground">
                        {formatDate(lead.created_at)}
                      </TableCell>
                      {isAdmin && (
                        <TableCell className="text-right">
                          {!isPlaceholderData && (
                            <div className="flex flex-wrap items-center justify-end gap-1">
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
            <div className="flex flex-wrap items-center justify-between gap-3">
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
  );
}
