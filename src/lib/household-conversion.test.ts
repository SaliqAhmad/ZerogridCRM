import { createClient } from "@supabase/supabase-js";
import { expect, it, vi } from "vitest";
import { getSupabaseAdmin } from "@/integrations/supabase/client.server";
import { qualifyWebsiteLead } from "./leads.functions";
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
const leadId = "22345678-1234-4234-8234-123456789abc";
const userId = "32345678-1234-4234-8234-123456789abc";

function setup(outreach: string) {
  const queries: { path: string; method?: string | undefined; body: unknown }[] = [];
  const client = createClient("https://crm.example", "test-key", {
    auth: { persistSession: false },
    global: {
      fetch: async (input, init) => {
        const url = new URL(String(input));
        const path = url.pathname.split("/").at(-1)!;
        queries.push({
          path,
          method: init?.method,
          body: init?.body ? JSON.parse(String(init.body)) : null,
        });
        switch (path) {
          case "leads":
            expect(url.searchParams.get("org_id")).toBe(`eq.${orgId}`);
            expect(url.searchParams.get("id")).toBe(`eq.${leadId}`);
            if (init?.method === "PATCH" || url.searchParams.get("select") === "id")
              return Response.json([{ id: leadId }]);
            return Response.json([
              { assigned_to: userId, status: "new", outreach_status: outreach },
            ]);
          case "organization_members":
            return Response.json([{ user_id: userId }]);
          case "organizations":
            return Response.json([{ theme: {} }]);
          case "convert_prelead_workflow":
            return Response.json(true);
          case "lead_activities":
            return new Response(null, { status: 201 });
          default:
            throw new Error(`Unexpected request: ${path}`);
        }
      },
    },
  });
  vi.mocked(getSupabaseAdmin).mockReturnValue(client);
  vi.mocked(requireOrgMembership).mockResolvedValue({
    orgId,
    userId,
    role: "sales",
    customRoleId: "sales",
  } as Awaited<ReturnType<typeof requireOrgMembership>>);
  return {
    queries,
    input: {
      data: { orgId, leadId, household: true, contact: { email: "contact@example.com" } },
      context: { supabase: client, userId },
    },
  };
}

const convert = qualifyWebsiteLead as unknown as (
  input: ReturnType<typeof setup>["input"],
) => ReturnType<typeof qualifyWebsiteLead>;

it("saves contact and qualifies the same household without a generated estimate", async () => {
  const { input, queries } = setup("interested");
  expect(await convert(input)).toMatchObject({ lead: { id: leadId, status: "qualified" } });
  const contact = queries.findIndex(({ method }) => method === "PATCH");
  const conversion = queries.findIndex(({ path }) => path === "convert_prelead_workflow");
  expect(contact).toBeGreaterThanOrEqual(0);
  expect(conversion).toBeGreaterThan(contact);
  expect(queries[contact]?.body).toEqual({ email: "contact@example.com" });
  expect(queries[conversion]?.body).toMatchObject({
    p_lead_id: leadId,
    p_owner: userId,
    p_status: "qualified",
    p_value: null,
  });
  expect(queries.some(({ path }) => path === "lead_saved_estimate_value")).toBe(false);
});

it("requires interest before changing contact or qualifying a household", async () => {
  const { input, queries } = setup("follow_up");
  await expect(convert(input)).rejects.toThrow("Mark the household as Interested");
  expect(queries.some(({ method }) => method === "POST" || method === "PATCH")).toBe(false);
});
