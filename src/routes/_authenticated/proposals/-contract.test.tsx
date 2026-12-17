import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { defaultQuote, defaultSettings } from "@/lib/proposals/store";
import { Route } from "./contract";

const fixture = vi.hoisted(() => ({
  orgId: "workspace-a",
  proposalId: "proposal-a" as string | undefined,
  queries: new Map<string, unknown>(),
}));

vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (options: object) => ({
    options,
    useSearch: () => ({ proposalId: fixture.proposalId }),
  }),
  Link: ({ children }: { children: React.ReactNode }) => <a>{children}</a>,
}));
vi.mock("@tanstack/react-start", () => ({ useServerFn: (fn: unknown) => fn }));
vi.mock("@tanstack/react-query", () => ({
  useQuery: ({ queryKey }: { queryKey: unknown[] }) => ({
    isSuccess: false,
    refetch: vi.fn(),
    ...(fixture.queries.get(JSON.stringify(queryKey)) ?? {}),
  }),
}));
vi.mock("@/components/app/workspace", () => ({
  useWorkspace: () => ({ activeOrg: { org_id: fixture.orgId } }),
}));
vi.mock("@/lib/proposals.functions", () => ({
  getProposal: vi.fn(),
  getProposalSettings: vi.fn(),
}));

function renderContract() {
  const Page = Route.options.component!;
  return renderToStaticMarkup(<Page />);
}

it("hides the agreement and print controls when switching to a failed proposal or workspace", () => {
  const quote = { ...defaultQuote(), id: "proposal-a", mode: "single" as const };
  quote.customer.name = "First customer";
  fixture.queries.set(JSON.stringify(["proposal-contract-quote", "workspace-a", "proposal-a"]), {
    data: quote,
    isSuccess: true,
  });
  fixture.queries.set(JSON.stringify(["proposal-contract-settings", "workspace-a"]), {
    data: defaultSettings(),
    isSuccess: true,
  });
  const loaded = renderContract();
  expect(loaded).toContain("Save as PDF / Print");

  fixture.orgId = "workspace-b";
  fixture.proposalId = "proposal-b";
  fixture.queries.set(JSON.stringify(["proposal-contract-quote", "workspace-b", "proposal-b"]), {
    data: quote,
    isError: true,
  });
  const failed = renderContract();
  expect(failed).toContain("Couldn’t load this agreement");
  expect(failed).not.toContain("First customer");
  expect(failed).not.toContain("Save as PDF / Print");
  expect(loaded).toContain("First customer");

  fixture.queries.set(JSON.stringify(["proposal-contract-quote", "workspace-b", "proposal-b"]), {
    data: quote,
    isSuccess: true,
  });
  expect(renderContract()).not.toContain("Save as PDF / Print");

  fixture.proposalId = undefined;
  expect(renderContract()).not.toContain("Save as PDF / Print");
});
