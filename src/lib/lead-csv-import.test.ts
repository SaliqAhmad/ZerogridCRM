import { createClient } from "@supabase/supabase-js";
import { expect, it, vi } from "vitest";
import { getSupabaseAdmin } from "@/integrations/supabase/client.server";
import { importLeads, previewCsvImport } from "./leads.functions";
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
const userId = "22345678-1234-4234-8234-123456789abc";
const otherId = "32345678-1234-4234-8234-123456789abc";

function setup(rows: string[], { failFirstInsert = false } = {}) {
  const attempts: Record<string, unknown>[] = [];
  const client = createClient("https://crm.example", "test-key", {
    auth: { persistSession: false },
    global: {
      fetch: async (input, init) => {
        const path = new URL(String(input)).pathname;
        if (path.endsWith("/organization_members")) return Response.json([{ user_id: otherId }]);
        if (path.endsWith("/profiles"))
          return Response.json([{ id: otherId, email: "other@example.com" }]);
        if (path.endsWith("/rpc/find_duplicate_lead")) {
          const { p_org, p_email } = JSON.parse(String(init?.body));
          expect(p_org).toBe(orgId);
          return Response.json(p_email === "existing@example.com" ? otherId : null);
        }
        if (path.endsWith("/leads") && init?.method === "POST") {
          attempts.push(JSON.parse(String(init.body)));
          if (failFirstInsert && attempts.length === 1)
            return Response.json({ code: "42501", message: "permission denied" }, { status: 403 });
          return new Response(null, { status: 201 });
        }
        expect(path).toBe("/rest/v1/lead_activities");
        return new Response(null, { status: 201 });
      },
    },
  });
  vi.mocked(getSupabaseAdmin).mockReturnValue(client);
  vi.mocked(requireOrgMembership).mockResolvedValue({
    orgId,
    userId,
    role: "sales",
  } as Awaited<ReturnType<typeof requireOrgMembership>>);
  return {
    attempts,
    input: {
      data: { orgId, csv: ["Name,Email,Owner Email", ...rows].join("\n") },
      context: { supabase: client, userId },
    },
  };
}

type HandlerInput = ReturnType<typeof setup>["input"];
const preview = previewCsvImport as unknown as (
  input: HandlerInput,
) => ReturnType<typeof previewCsvImport>;
const save = importLeads as unknown as (input: HandlerInput) => ReturnType<typeof importLeads>;

it("checks ownership and duplicates in preview and import", async () => {
  const { input, attempts } = setup([
    "Valid,valid@example.com,",
    "Repeat,VALID@example.com,",
    "Existing,existing@example.com,",
    "Other owner,sales@example.com,OTHER@example.com",
    "Unknown owner,unknown@example.com,missing@example.com",
    "Bad email,not-an-email,",
  ]);
  const result = await preview(input);
  expect(result).toMatchObject({ validCount: 1, invalidCount: 3, duplicateCount: 2 });
  expect(attempts).toHaveLength(0);

  const imported = await save(input);
  expect(imported.imported).toBe(1);
  expect(imported.skipped.map(({ row }) => row)).toEqual([3, 4, 5, 6, 7]);
  expect(imported.skipped.map(({ reason }) => reason)).toEqual(
    result.previewRows.filter(({ isValid }) => !isValid).map(({ error }) => error),
  );
  expect(attempts).toEqual([expect.objectContaining({ assigned_to: userId, org_id: orgId })]);
});

it("allows a later matching row when the earlier row fails to save", async () => {
  const { input, attempts } = setup(["First,retry@example.com,", "Second,retry@example.com,"], {
    failFirstInsert: true,
  });
  const result = await save(input);
  expect(attempts.map(({ name }) => name)).toEqual(["First", "Second"]);
  expect(result.imported).toBe(1);
  expect(result.skipped).toEqual([
    { row: 2, reason: "Your workspace permissions did not allow this row to be saved." },
  ]);
});
