import { createFileRoute, Link } from "@tanstack/react-router";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";

import { listLeads } from "@/lib/leads.functions";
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
  const { activeOrg } = useWorkspace();
  const fetchLeads = useServerFn(listLeads);
  const [page, setPage] = useState(1);

  const { data, isLoading } = useQuery({
    queryKey: ["customers", activeOrg.org_id, page],
    queryFn: () => fetchLeads({ data: { orgId: activeOrg.org_id, page, wonOnly: true } }),
    staleTime: 60_000,
    placeholderData: keepPreviousData,
  });

  const total = data?.total ?? 0;
  const pageCount = Math.max(1, Math.ceil(total / LEADS_PAGE_SIZE));

  return (
    <>
      <PageHeader title="Customers" description={`${total} won ${countLabel(total, "deal")}`} />
      <div className="space-y-4 p-8">
        {isLoading && !data ? (
          <ListSkeleton message="Loading customer records..." />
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
                    <TableHead>Service</TableHead>
                    <TableHead className="text-right">Value</TableHead>
                    <TableHead className="text-right">Won on</TableHead>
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
                      <TableCell className="capitalize">{lead.service_type}</TableCell>
                      <TableCell className="text-right">
                        {lead.estimated_value ? formatCurrency(Number(lead.estimated_value)) : "—"}
                      </TableCell>
                      <TableCell className="text-right text-muted-foreground">
                        {formatDate(lead.created_at)}
                      </TableCell>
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
