import { createClient } from "@supabase/supabase-js";
import { expect, it, vi } from "vitest";
import { getSupabaseAdmin } from "@/integrations/supabase/client.server";
import { qualifyWebsiteLead, updateLead } from "./leads.functions";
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

function setup(
  outreach: string,
  {
    source = "property-explorer",
    email = null,
    assignedTo = userId,
    isPrelead = true,
    role = "sales",
  }: {
    source?: string;
    email?: string | null;
    assignedTo?: string;
    isPrelead?: boolean;
    role?: "sales" | "admin";
  } = {},
) {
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
            if (url.searchParams.get("select") !== "email,phone")
              expect(url.searchParams.get("deleted_at")).toBe("is.null");
            if (
              init?.method !== "PATCH" &&
              url.searchParams.get("assigned_to") === `eq.${userId}`
            ) {
              if (assignedTo !== userId) return Response.json([]);
            }
            if (!isPrelead && url.searchParams.get("is_prelead") === "eq.true")
              return Response.json([]);
            if (init?.method === "PATCH" || url.searchParams.get("select") === "id")
              return Response.json([{ id: leadId }]);
            return Response.json([
              {
                source,
                assigned_to: assignedTo,
                is_prelead: isPrelead,
                status: "new",
                outreach_status: outreach,
                email,
                phone: null,
              },
            ]);
          case "organization_members":
            return Response.json([{ user_id: userId }]);
          case "organizations":
            return Response.json([{ theme: {} }]);
          case "lead_saved_estimate_value":
            return Response.json(2400);
          case "find_duplicate_lead":
            return Response.json(null);
          case "crm_qualify_prelead":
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
  vi.mocked(requireOrgMembership)
    .mockClear()
    .mockResolvedValue({
      orgId,
      userId,
      role,
      customRoleId: role,
    } as Awaited<ReturnType<typeof requireOrgMembership>>);
  return {
    queries,
    input: {
      data: { orgId, leadId, household: true, contact: { email: "contact@example.com" } },
      context: { supabase: client, userId },
    },
  };
}

const convert = qualifyWebsiteLead as unknown as (input: {
  data: Omit<ReturnType<typeof setup>["input"]["data"], "contact"> & {
    contact?: { email: string };
  };
  context: ReturnType<typeof setup>["input"]["context"];
}) => ReturnType<typeof qualifyWebsiteLead>;

it.each([true, false])(
  "checks Sales membership once before an edit (assigned: %s)",
  async (own) => {
    const { input, queries } = setup("interested", { assignedTo: own ? userId : "other-user" });
    const run = updateLead as unknown as (args: unknown) => ReturnType<typeof updateLead>;
    const result = run({
      context: input.context,
      data: {
        orgId,
        leadId,
        lead: { name: "Updated name", email: "updated@example.com", service_type: "hvac" },
      },
    });
    if (own) await expect(result).resolves.toEqual({ ok: true });
    else await expect(result).rejects.toThrow("not assigned");
    expect(requireOrgMembership).toHaveBeenCalledExactlyOnceWith(
      input.context.supabase,
      userId,
      orgId,
      "leads.edit",
    );
    expect(queries.some(({ method }) => method === "PATCH")).toBe(own);
  },
);

it("saves contact and qualifies the same household without a generated estimate", async () => {
  const { input, queries } = setup("interested");
  expect(await convert(input)).toMatchObject({ lead: { id: leadId, status: "qualified" } });
  expect(requireOrgMembership).toHaveBeenCalledExactlyOnceWith(
    input.context.supabase,
    userId,
    orgId,
    "inbox.qualify",
  );
  expect(queries.filter(({ path, method }) => path === "leads" && method === "GET")).toHaveLength(
    1,
  );
  const contact = queries.findIndex(({ method }) => method === "PATCH");
  const conversion = queries.findIndex(({ path }) => path === "crm_qualify_prelead");
  expect(contact).toBe(-1);
  expect(queries[conversion]?.body).toMatchObject({
    p_lead_id: leadId,
    p_actor: userId,
    p_owner: userId,
    p_expected_owner: userId,
    p_household: true,
    p_email: "contact@example.com",
    p_value: null,
  });
  expect(queries.some(({ path }) => path === "lead_saved_estimate_value")).toBe(false);
});

it("uses saved contact details from the same scoped read", async () => {
  const { input, queries } = setup("interested", { email: "saved@example.com" });
  await expect(
    convert({ ...input, data: { orgId, leadId, household: true } }),
  ).resolves.toMatchObject({
    lead: { id: leadId, status: "qualified" },
  });
  expect(queries.filter(({ path }) => path === "leads")).toHaveLength(1);
});

it("requires contact details when no contact was supplied or saved", async () => {
  const { input, queries } = setup("interested");
  await expect(convert({ ...input, data: { orgId, leadId, household: true } })).rejects.toThrow(
    "Add an email or phone",
  );
  expect(queries).toHaveLength(1);
});

it("lets an admin qualify a website inquiry with stored contact and estimate details", async () => {
  const { input, queries } = setup("not_contacted", {
    assignedTo: "another-owner",
    email: "saved@example.com",
    role: "admin",
    source: "website",
  });
  await expect(
    convert({ ...input, data: { orgId, leadId, household: false } }),
  ).resolves.toMatchObject({
    lead: { id: leadId, status: "qualified" },
  });
  expect(queries.filter(({ path }) => path === "leads")).toHaveLength(1);
  expect(queries.find(({ path }) => path === "crm_qualify_prelead")?.body).toMatchObject({
    p_lead_id: leadId,
    p_value: 2400,
  });
});

it.each([
  [{ assignedTo: "another-owner" }, "not assigned to you"],
  [{ isPrelead: false }, "already moved or is unavailable"],
] as const)("rejects unavailable conversion %j before writing", async (options, message) => {
  const { input, queries } = setup("interested", options);
  await expect(convert(input)).rejects.toThrow(message);
  expect(queries).toHaveLength(1);
});

it("requires interest before changing contact or qualifying a household", async () => {
  const { input, queries } = setup("follow_up");
  await expect(convert(input)).rejects.toThrow("Mark the household as Interested");
  expect(queries.some(({ method }) => method === "POST" || method === "PATCH")).toBe(false);
});

it("does not let a direct inquiry flag bypass the stored household status", async () => {
  const { input, queries } = setup("visited", { email: "saved@example.com" });
  await expect(convert({ ...input, data: { orgId, leadId, household: false } })).rejects.toThrow(
    "Interested",
  );
  expect(queries).toHaveLength(1);
});
