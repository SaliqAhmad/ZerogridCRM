import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import {
  FileText,
  Plus,
  Search,
  Sliders,
  Printer,
  Trash2,
  ExternalLink,
  DollarSign,
  TrendingUp,
  FileCheck2,
  RotateCcw,
} from "lucide-react";

import { listProposals, deleteProposal } from "@/lib/proposals.functions";
import { useWorkspace, PageHeader, EmptyState, ListSkeleton } from "@/components/app/workspace";
import { formatCurrency, formatDate } from "@/lib/active-org";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { tierTotals, usd } from "@/lib/proposals/pricing";
import { defaultSettings as defaultProposalSettings } from "@/lib/proposals/store";
import type { Quote } from "@/lib/proposals/types";

export const Route = createFileRoute("/_authenticated/proposals/")({
  head: () => ({
    meta: [
      { title: "Proposals & Pricing — ZeroGrid CRM" },
      {
        name: "description",
        content:
          "Build and manage guided HVAC proposals, Mass Save rebates and Massachusetts contracts.",
      },
      { property: "og:title", content: "Proposals & Pricing — ZeroGrid CRM" },
      {
        property: "og:description",
        content: "Guided HVAC proposals and Mass Save contracts.",
      },
      { property: "og:type", content: "website" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: ProposalsPage,
});

function ProposalsPage() {
  const { activeOrg, hasPermission } = useWorkspace();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const fetchProposals = useServerFn(listProposals);
  const removeProposal = useServerFn(deleteProposal);

  const [search, setSearch] = useState("");

  const canCreate = hasPermission("proposals.create");
  const canManageCatalog = hasPermission("proposals.manage_catalog");

  const {
    data: proposals = [],
    isLoading,
    isError,
    error: proposalsErr,
  } = useQuery({
    queryKey: ["org-proposals", activeOrg?.org_id],
    queryFn: async () => {
      if (!activeOrg?.org_id) return [];
      return fetchProposals({ data: { orgId: activeOrg.org_id } });
    },
    enabled: Boolean(activeOrg?.org_id),
    staleTime: 60_000,
    placeholderData: (prev) => prev,
  });

  const deleteMutation = useMutation({
    mutationFn: async (proposalId: string) => {
      if (!activeOrg?.org_id) return;
      return removeProposal({ data: { orgId: activeOrg.org_id, proposalId } });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["org-proposals", activeOrg?.org_id] });
    },
  });

  const filteredProposals = proposals.filter((p) => {
    if (!search.trim()) return true;
    const q = search.toLowerCase();
    return (
      p.number?.toLowerCase().includes(q) ||
      p.customer?.name?.toLowerCase().includes(q) ||
      p.customer?.address?.toLowerCase().includes(q) ||
      p.customer?.city?.toLowerCase().includes(q) ||
      p.customer?.email?.toLowerCase().includes(q)
    );
  });

  // Calculate metrics
  const defaultSettings = defaultProposalSettings();
  let totalGrossPipeline = 0;
  let totalNetPipeline = 0;
  let wonCount = 0;

  for (const p of proposals) {
    const selectedTier =
      p.tiers.find((t) => t.id === p.selectedTierId) ??
      (p.mode === "single" ? p.tiers[0] : p.tiers[0]);
    if (selectedTier) {
      const totals = tierTotals(selectedTier, defaultSettings);
      totalGrossPipeline += totals.subtotal;
      totalNetPipeline += totals.net;
    }
    if (p.status === "accepted") wonCount++;
  }

  return (
    <>
      <PageHeader
        title="Proposals & Pricing"
        description="Heat pump, mini-split & hybrid HVAC proposals with Mass Save rebates and Massachusetts contracts."
        action={
          <div className="flex flex-wrap items-center gap-2">
            {canManageCatalog && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => navigate({ to: "/proposals/catalog" })}
                className="gap-1.5"
              >
                <Sliders className="size-3.5" />
                Equipment & Margins
              </Button>
            )}
            {canCreate && (
              <Button
                size="sm"
                onClick={() => navigate({ to: "/leads" })}
                className="bg-brand text-brand-soft hover:bg-brand/90 gap-1.5"
              >
                <Plus className="size-4" />
                Choose lead for proposal
              </Button>
            )}
          </div>
        }
      />

      <div className="p-4 md:p-8 space-y-6">
        {/* Metrics Row */}
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-xl border bg-card p-4 shadow-xs">
            <div className="flex items-center justify-between text-muted-foreground">
              <span className="text-xs font-medium uppercase tracking-wider">Total Proposals</span>
              <FileText className="size-4 text-brand" />
            </div>
            <p className="mt-2 text-2xl font-bold">{proposals.length}</p>
            <p className="mt-0.5 text-xs text-muted-foreground">Active and saved proposals</p>
          </div>

          <div className="rounded-xl border bg-card p-4 shadow-xs">
            <div className="flex items-center justify-between text-muted-foreground">
              <span className="text-xs font-medium uppercase tracking-wider">Gross Pipeline</span>
              <DollarSign className="size-4 text-brand" />
            </div>
            <p className="mt-2 text-2xl font-bold font-mono">
              {formatCurrency(totalGrossPipeline)}
            </p>
            <p className="mt-0.5 text-xs text-muted-foreground">Total contract price</p>
          </div>

          <div className="rounded-xl border bg-card p-4 shadow-xs">
            <div className="flex items-center justify-between text-muted-foreground">
              <span className="text-xs font-medium uppercase tracking-wider">
                Net After Incentives
              </span>
              <TrendingUp className="size-4 text-success" />
            </div>
            <p className="mt-2 text-2xl font-bold font-mono text-success">
              {formatCurrency(totalNetPipeline)}
            </p>
            <p className="mt-0.5 text-xs text-muted-foreground">Estimated customer net cost</p>
          </div>

          <div className="rounded-xl border bg-card p-4 shadow-xs">
            <div className="flex items-center justify-between text-muted-foreground">
              <span className="text-xs font-medium uppercase tracking-wider">
                Accepted / Signed
              </span>
              <FileCheck2 className="size-4 text-brand" />
            </div>
            <p className="mt-2 text-2xl font-bold">{wonCount}</p>
            <p className="mt-0.5 text-xs text-muted-foreground">
              {proposals.length
                ? `${Math.round((wonCount / proposals.length) * 100)}% close rate`
                : "0% close rate"}
            </p>
          </div>
        </div>

        {/* Filter and Search Bar */}
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="relative min-w-64 flex-1 max-w-sm">
            <Search className="absolute left-3 top-2.5 size-4 text-muted-foreground" />
            <Input
              placeholder="Search by customer, address, proposal #…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="pl-9 bg-card"
            />
          </div>
        </div>

        {/* Main Content */}
        {isLoading && !proposals.length ? (
          <ListSkeleton message="Loading proposals..." />
        ) : isError ? (
          <EmptyState
            title="Could not load proposals"
            description={
              proposalsErr?.message || "Please check your network and permissions, then try again."
            }
            action={
              <Button
                variant="outline"
                onClick={() =>
                  queryClient.invalidateQueries({ queryKey: ["org-proposals", activeOrg?.org_id] })
                }
                className="gap-2"
              >
                <RotateCcw className="size-4" />
                Retry Loading
              </Button>
            }
          />
        ) : filteredProposals.length === 0 ? (
          <EmptyState
            title={search ? "No matching proposals" : "No proposals generated yet"}
            description={
              search
                ? "Try adjusting your search criteria."
                : "Choose a lead at its configured proposal creation stage to build a proposal and installation agreement."
            }
            action={
              canCreate && !search ? (
                <Button
                  onClick={() => navigate({ to: "/leads" })}
                  className="bg-brand text-brand-soft hover:bg-brand/90 gap-1.5"
                >
                  <Plus className="size-4" />
                  Choose lead for proposal
                </Button>
              ) : undefined
            }
          />
        ) : (
          <div className="rounded-xl border bg-card shadow-xs overflow-hidden">
            <Table>
              <TableHeader>
                <TableRow className="bg-secondary/40">
                  <TableHead>Proposal #</TableHead>
                  <TableHead>Customer</TableHead>
                  <TableHead>Mode / Options</TableHead>
                  <TableHead>Contract Price</TableHead>
                  <TableHead>Net Investment</TableHead>
                  <TableHead>Date</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filteredProposals.map((quote) => {
                  const selectedTier =
                    quote.tiers.find((t) => t.id === quote.selectedTierId) ??
                    (quote.mode === "single" ? quote.tiers[0] : quote.tiers[0]);
                  const totals = selectedTier ? tierTotals(selectedTier, defaultSettings) : null;

                  return (
                    <TableRow key={quote.id || quote.number} className="hover:bg-muted/30">
                      <TableCell className="font-mono font-medium">
                        <Link
                          to="/proposals/builder"
                          search={{ proposalId: quote.id }}
                          className="text-brand hover:underline font-semibold"
                        >
                          {quote.number}
                        </Link>
                      </TableCell>
                      <TableCell>
                        <div className="min-w-0">
                          <p className="font-semibold text-foreground">
                            {quote.customer?.name || "Unnamed customer"}
                          </p>
                          <p className="text-xs text-muted-foreground truncate">
                            {quote.customer?.address
                              ? `${quote.customer.address}, ${quote.customer.city || ""}`
                              : quote.customer?.email || "No address"}
                          </p>
                        </div>
                      </TableCell>
                      <TableCell>
                        <Badge variant="outline" className="text-xs capitalize font-normal">
                          {quote.mode === "gbb" ? "Good / Better / Best" : "Single Quote"}
                        </Badge>
                        {selectedTier && (
                          <p className="text-xs text-muted-foreground mt-1">
                            {selectedTier.name} (
                            {selectedTier.items.filter((i) => i.kind === "equipment").length} units)
                          </p>
                        )}
                      </TableCell>
                      <TableCell className="font-mono font-medium">
                        {totals ? usd(totals.subtotal, true) : "—"}
                      </TableCell>
                      <TableCell className="font-mono font-medium text-success">
                        {totals ? usd(totals.net, true) : "—"}
                      </TableCell>
                      <TableCell className="text-xs text-muted-foreground">
                        {quote.date ? formatDate(quote.date) : "—"}
                      </TableCell>
                      <TableCell className="text-right">
                        <div className="flex items-center justify-end gap-1.5">
                          <Button variant="ghost" size="sm" asChild title="Open Proposal Builder">
                            <Link to="/proposals/builder" search={{ proposalId: quote.id }}>
                              <ExternalLink className="size-3.5" />
                              <span className="sr-only sm:not-sr-only sm:ml-1 text-xs">Edit</span>
                            </Link>
                          </Button>
                          <Button variant="ghost" size="sm" asChild title="View Agreement Contract">
                            <Link to="/proposals/contract" search={{ proposalId: quote.id }}>
                              <Printer className="size-3.5" />
                              <span className="sr-only sm:not-sr-only sm:ml-1 text-xs">
                                Contract
                              </span>
                            </Link>
                          </Button>
                          {canCreate && quote.id && (
                            <Button
                              variant="ghost"
                              size="icon"
                              className="size-8 text-muted-foreground hover:text-destructive hover:bg-destructive/10"
                              title="Delete Proposal"
                              onClick={() => {
                                if (confirm(`Delete proposal ${quote.number}?`)) {
                                  deleteMutation.mutate(quote.id!);
                                }
                              }}
                            >
                              <Trash2 className="size-3.5" />
                            </Button>
                          )}
                        </div>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
        )}
      </div>
    </>
  );
}
