import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { ArrowLeft, Edit3 } from "lucide-react";

import { AgreementDocument } from "@/components/proposals/AgreementDocument";
import { Feedback, WizardBoundary, WizardLoading } from "@/components/proposals/Feedback";
import { getProposal, getProposalSettings } from "@/lib/proposals.functions";
import { useWorkspace } from "@/components/app/workspace";
import { Button } from "@/components/ui/button";

const searchSchema = z.object({
  proposalId: z.string().optional().catch(undefined),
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
  const orgId = activeOrg?.org_id;
  const canLoad = Boolean(orgId && proposalId);

  const proposal = useQuery({
    queryKey: ["proposal-contract-quote", orgId, proposalId],
    queryFn: ({ signal }) =>
      fetchProposal({ data: { orgId: orgId!, proposalId: proposalId! }, signal }),
    enabled: canLoad,
  });

  const settings = useQuery({
    queryKey: ["proposal-contract-settings", orgId],
    queryFn: ({ signal }) => fetchSettings({ data: { orgId: orgId! }, signal }),
    enabled: canLoad,
  });

  const quote = proposal.isSuccess && proposal.data?.id === proposalId ? proposal.data : null;
  const failed = proposal.isError || settings.isError;
  const loading =
    canLoad && !failed && (proposal.isPending || (Boolean(quote) && settings.isPending));
  const ready = canLoad && quote && settings.isSuccess && !failed;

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
        {ready && (
          <Button variant="outline" size="sm" asChild>
            <Link to="/proposals/builder" search={{ proposalId }}>
              <Edit3 className="mr-1.5 size-4" />
              Edit in Builder
            </Link>
          </Button>
        )}
      </div>

      <main className="mx-auto max-w-4xl">
        {loading ? (
          <WizardLoading />
        ) : ready ? (
          <AgreementDocument
            key={JSON.stringify([orgId, proposalId])}
            quote={quote}
            settings={settings.data}
          />
        ) : failed ? (
          <Feedback
            kind="error"
            title="Couldn’t load this agreement"
            action="Try again"
            onAction={() => {
              if (proposal.isError) void proposal.refetch();
              if (settings.isError) void settings.refetch();
            }}
          >
            The agreement could not be opened. Try again or return to Proposals.
          </Feedback>
        ) : (
          <Feedback title="Agreement unavailable">
            Open a saved proposal from the Proposals list.
          </Feedback>
        )}
      </main>
    </div>
  );
}
