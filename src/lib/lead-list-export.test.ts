import { createClient } from "@supabase/supabase-js";
import { expect, it, vi } from "vitest";
import { getSupabaseAdmin } from "@/integrations/supabase/client.server";
import { exportLeads, listLeads } from "./leads.functions";
import { requireOrgMembership } from "./org.server";

vi.mock("@tanstack/react-start", () => ({
  createServerFn: () => ({
    middleware: () => ({
      validator: (validate: (value: unknown) => unknown) => ({
        handler:
          (handler: (input: { data: unknown; context: unknown }) => unknown) =>
          ({ data, context }: { data: unknown; context: unknown }) =>
            handler({ data: validate(data), context }),
      }),
    }),
  }),
}));
vi.mock("@/integrations/supabase/auth-middleware", () => ({ requireSupabaseAuth: {} }));
vi.mock("@/integrations/supabase/client.server", () => ({ getSupabaseAdmin: vi.fn() }));
vi.mock("./org.server", () => ({ requireOrgMembership: vi.fn() }));

const orgId = "12345678-1234-4234-8234-123456789abc";
const matchingId = "22345678-1234-4234-8234-123456789abc";
const otherId = "32345678-1234-4234-8234-123456789abc";

function setup({ legacy = false } = {}) {
  const requests: URL[] = [];
  const workflows = {
    [matchingId]: { workflow_type: "turnkey", installation_stage: "assessment" },
    [otherId]: { workflow_type: "turnkey", installation_stage: "manual_j" },
  };
  const rows = [
    { id: matchingId, name: "Assessment lead", status: "qualified", created_at: "2026-12-01" },
    { id: otherId, name: "Manual J lead", status: "qualified", created_at: "2026-12-01" },
  ];
  const client = createClient("https://crm.example", "test-key", {
    auth: { persistSession: false },
    global: {
      fetch: async (input) => {
        const url = new URL(String(input));
        requests.push(url);
        if (url.pathname.endsWith("/organizations")) {
          return Response.json([{ theme: { lead_workflows: workflows } }]);
        }
        if (url.pathname.endsWith("/organization_members")) return Response.json([]);
        expect(url.pathname).toBe("/rest/v1/leads");
        if (
          legacy &&
          url.searchParams.getAll("or").some((filter) => filter.includes("is_prelead"))
        ) {
          return Response.json(
            { code: "42703", message: "column leads.is_prelead does not exist" },
            { status: 400 },
          );
        }
        const idFilter = url.searchParams.get("id");
        const selected = idFilter ? rows.filter((row) => idFilter.includes(row.id)) : rows;
        return Response.json(selected, {
          headers: { "content-range": `0-${selected.length - 1}/${selected.length}` },
        });
      },
    },
  });
  vi.mocked(getSupabaseAdmin).mockReturnValue(client);
  vi.mocked(requireOrgMembership).mockClear();
  return { requests, context: { supabase: client, userId: "caller" } };
}

type HandlerInput = { data: unknown; context: ReturnType<typeof setup>["context"] };
const runList = listLeads as unknown as (
  input: HandlerInput,
) => Promise<Awaited<ReturnType<typeof listLeads>>>;
const runExport = exportLeads as unknown as (
  input: HandlerInput,
) => Promise<Awaited<ReturnType<typeof exportLeads>>>;

it("exports the same selected installation stage as the Leads list", async () => {
  const { requests, context } = setup();
  const data = {
    orgId,
    installationStage: "turnkey:assessment",
    search: "Smith",
    owner: "unassigned",
  };
  const list = await runList({ data, context });
  const exported = await runExport({ data, context });
  expect(list.leads.map((lead) => lead.id)).toEqual([matchingId]);
  expect(exported.count).toBe(list.total);
  expect(exported.csv).toContain("Assessment lead");
  expect(exported.csv).not.toContain("Manual J lead");
  expect(requests.filter((url) => url.pathname.endsWith("/organizations"))).toHaveLength(2);
  const queries = requests.filter((url) => url.pathname.endsWith("/leads"));
  expect(queries).toHaveLength(2);
  for (const query of queries) {
    expect(query.searchParams.get("org_id")).toBe(`eq.${orgId}`);
    expect(query.searchParams.get("assigned_to")).toBe("is.null");
    expect(query.searchParams.get("deleted_at")).toBe("is.null");
    expect(query.searchParams.getAll("or").join(",")).toContain("name.ilike.%Smith%");
  }
});

it("exports only headers without querying leads when no workflow matches", async () => {
  const { requests, context } = setup();
  const result = await runExport({
    data: { orgId, installationStage: "turnkey:missing" },
    context,
  });
  expect(result.count).toBe(0);
  expect(result.csv).toContain("deadline_status");
  expect(requests.some((url) => url.pathname.endsWith("/leads"))).toBe(false);
});

it("retains stage filters and inbox permissions on the legacy placement retry", async () => {
  const { requests, context } = setup({ legacy: true });
  const data = {
    orgId,
    mode: "inbox",
    inboxTab: "pending",
    installationStage: "turnkey:assessment",
  };

  expect((await runList({ data, context })).total).toBe(1);
  expect((await runExport({ data, context })).count).toBe(1);
  expect(requireOrgMembership).toHaveBeenCalledTimes(2);
  expect(requireOrgMembership).toHaveBeenCalledWith(
    context.supabase,
    "caller",
    orgId,
    "inbox.view",
  );

  const queries = requests.filter((url) => url.pathname.endsWith("/leads"));
  expect(queries).toHaveLength(4);
  for (const query of queries) expect(query.searchParams.get("id")).toBe(`in.(${matchingId})`);
  for (const retry of [queries[1], queries[3]]) {
    expect(retry?.searchParams.get("or")).toContain("source.in.");
    expect(retry?.searchParams.get("or")).toContain("status.eq.new");
  }
  expect(requests.filter((url) => url.pathname.endsWith("/organizations"))).toHaveLength(2);
});
