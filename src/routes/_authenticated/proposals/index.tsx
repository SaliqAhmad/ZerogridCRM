import { userErrorMessage } from "@/lib/user-error";
import { ProposalSummary } from "@/components/app/proposal-summary";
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
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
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
  const [pendingDelete, setPendingDelete] = useState<{ id: string; label: string } | null>(null);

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
  });

  const deleteMutation = useMutation({
    mutationFn: async (proposalId: string) => {
      if (!activeOrg?.org_id) return;
      return removeProposal({ data: { orgId: activeOrg.org_id, proposalId } });
    },
    onSuccess: (_, proposalId) => {
      const key = ["org-proposals", activeOrg.org_id];
      queryClient.setQueryData<Quote[]>(key, (previous) =>
        previous?.filter((quote) => quote.id !== proposalId),
      );
      setPendingDelete(null);
      void queryClient.invalidateQueries({ queryKey: key });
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
    if (selectedTier && hasPermission("finances.view")) {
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

      <div className="space-y-4 p-3 sm:p-4 md:space-y-6 md:p-8">
        <ProposalSummary
          count={proposals.length}
          accepted={wonCount}
          financial={hasPermission("finances.view")}
          gross={totalGrossPipeline}
          net={totalNetPipeline}
        />
        {/* Filter and Search Bar */}
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="relative w-full min-w-0 flex-1 sm:max-w-sm">
            <Search
              className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
              aria-hidden="true"
            />
            <Input
              type="search"
              aria-label="Search proposals"
              placeholder="Search proposals"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="min-h-11 bg-card pl-9"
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
          <div className="sm:overflow-hidden sm:rounded-xl sm:border sm:bg-card">
            <Table mobileLayout="cards" className="mobile-record-stack" aria-label="Proposals">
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
                      <TableCell className="mobile-record-title font-medium">
                        <Link
                          to="/proposals/builder"
                          search={{ proposalId: quote.id }}
                          className="inline-flex min-h-11 items-center rounded-sm font-semibold text-brand hover:underline focus-visible:outline-2 focus-visible:outline-ring sm:inline sm:min-h-0"
                        >
                          {quote.number}
                        </Link>
                      </TableCell>
                      <TableCell className="mobile-record-subtitle">
                        <div className="min-w-0">
                          <p className="font-semibold text-foreground">
                            {quote.customer?.name || "Unnamed customer"}
                          </p>
                          <p className="break-words text-xs text-muted-foreground sm:truncate">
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
                      <TableCell className="mobile-record-fact font-medium tabular-nums">
                        {totals ? usd(totals.subtotal, true) : "—"}
                      </TableCell>
                      <TableCell className="mobile-record-fact font-medium text-success tabular-nums">
                        {totals ? usd(totals.net, true) : "—"}
                      </TableCell>
                      <TableCell className="text-xs text-muted-foreground">
                        {quote.date ? formatDate(quote.date) : "—"}
                      </TableCell>
                      <TableCell className="mobile-record-actions text-right">
                        <div className="flex flex-wrap items-center gap-1.5 sm:justify-end">
                          <Button variant="ghost" size="sm" asChild title="Open Proposal Builder">
                            <Link to="/proposals/builder" search={{ proposalId: quote.id }}>
                              <ExternalLink className="size-3.5" />
                              <span className="text-xs">Edit</span>
                            </Link>
                          </Button>
                          <Button variant="ghost" size="sm" asChild title="View Agreement Contract">
                            <Link to="/proposals/contract" search={{ proposalId: quote.id }}>
                              <Printer className="size-3.5" />
                              <span className="text-xs">Contract</span>
                            </Link>
                          </Button>
                          {canCreate && quote.id && (
                            <Button
                              variant="ghost"
                              size="icon"
                              className="ml-auto size-11 text-muted-foreground hover:bg-destructive/10 hover:text-destructive sm:ml-0 sm:size-8"
                              aria-label={`Delete proposal ${quote.number || ""}`.trim()}
                              onClick={() => {
                                if (!quote.id) return;
                                deleteMutation.reset();
                                setPendingDelete({
                                  id: quote.id,
                                  label: quote.number || "this proposal",
                                });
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
      <AlertDialog
        open={Boolean(pendingDelete)}
        onOpenChange={(open) => {
          if (!open && !deleteMutation.isPending) setPendingDelete(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete proposal?</AlertDialogTitle>
            <AlertDialogDescription>
              {pendingDelete?.label} will be permanently removed. The linked Lead will remain.
            </AlertDialogDescription>
          </AlertDialogHeader>
          {deleteMutation.isError && (
            <p role="alert" className="text-sm text-destructive">
              {userErrorMessage(
                deleteMutation.error,
                "We couldn’t remove the proposal. Try again.",
              )}
            </p>
          )}
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleteMutation.isPending}>Cancel</AlertDialogCancel>
            <Button
              variant="destructive"
              disabled={deleteMutation.isPending}
              onClick={() => {
                if (pendingDelete) deleteMutation.mutate(pendingDelete.id);
              }}
            >
              {deleteMutation.isPending ? "Deleting…" : "Delete proposal"}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
