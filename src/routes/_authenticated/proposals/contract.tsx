import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useEffect } from "react";
import { z } from "zod";
import { ArrowLeft, Edit3, Printer } from "lucide-react";

import { AgreementDocument } from "@/components/proposals/AgreementDocument";
import { Feedback, WizardBoundary, WizardLoading } from "@/components/proposals/Feedback";
import { loadQuoteIntoStore, useStore } from "@/lib/proposals/store";
import { getProposal, getProposalSettings } from "@/lib/proposals.functions";
import { useWorkspace } from "@/components/app/workspace";
import { Button } from "@/components/ui/button";
import { useBrandedPrint } from "@/hooks/use-branded-print";

const searchSchema = z.object({
  proposalId: z.string().optional(),
});

export const Route = createFileRoute("/_authenticated/proposals/contract")({
  validateSearch: (search) => searchSchema.parse(search),
  head: () => ({
    meta: [
      { title: "Installation Contract — ZeroGrid CRM" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: () => (
    <WizardBoundary>
      <ContractPage />
    </WizardBoundary>
  ),
  pendingComponent: WizardLoading,
});

function ContractPage() {
  const { proposalId } = Route.useSearch();
  const { activeOrg } = useWorkspace();
  const fetchProposal = useServerFn(getProposal);
  const fetchSettings = useServerFn(getProposalSettings);
  const { print, printing } = useBrandedPrint();

  const { data: serverQuote, isLoading: loadingQuote } = useQuery({
    queryKey: ["proposal-contract-quote", activeOrg?.org_id, proposalId],
    queryFn: async () => {
      if (!activeOrg?.org_id || !proposalId) return null;
      return fetchProposal({ data: { orgId: activeOrg.org_id, proposalId } });
    },
    enabled: Boolean(activeOrg?.org_id && proposalId),
  });

  const { data: serverSettings } = useQuery({
    queryKey: ["proposal-contract-settings", activeOrg?.org_id],
    queryFn: async () => {
      if (!activeOrg?.org_id) return null;
      return fetchSettings({ data: { orgId: activeOrg.org_id } });
    },
    enabled: Boolean(activeOrg?.org_id),
  });

  useEffect(() => {
    if (serverQuote) {
      loadQuoteIntoStore(serverQuote, serverSettings ?? undefined);
    }
  }, [serverQuote, serverSettings]);

  const { quote } = useStore();

  if (loadingQuote) return <WizardLoading />;

  return (
    <div className="space-y-6">
      <div className="no-print flex flex-wrap items-center justify-between gap-3 border-b pb-4">
        <Link
          to="/proposals"
          className="flex items-center gap-1.5 text-xs font-semibold text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft className="size-4" />
          Back to Proposals
        </Link>
        <div className="flex items-center gap-2">
          {proposalId && (
            <Button variant="outline" size="sm" asChild>
              <Link to="/proposals/builder" search={{ proposalId }}>
                <Edit3 className="mr-1.5 size-4" />
                Edit in Builder
              </Link>
            </Button>
          )}
          <Button
            size="sm"
            disabled={printing}
            onClick={() => void print("agreement")}
            className="bg-brand text-brand-soft hover:bg-brand/90"
          >
            <Printer className="mr-1.5 size-4" />
            {printing ? "Preparing Print…" : "Save as PDF / Print"}
          </Button>
        </div>
      </div>

      <main className="mx-auto max-w-4xl">
        <AgreementDocument />
      </main>
    </div>
  );
}
