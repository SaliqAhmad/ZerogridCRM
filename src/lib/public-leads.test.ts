import { beforeEach, expect, it, vi } from "vitest";
import { Route } from "@/routes/api/public/v1/leads";
import { getSupabaseAdmin } from "@/integrations/supabase/client.server";

vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (options: unknown) => ({ options }),
}));
vi.mock("@/integrations/supabase/client.server", () => ({ getSupabaseAdmin: vi.fn() }));
const post = (
  Route as unknown as {
    options: {
      server: {
        handlers: {
          POST: (args: { request: Request }) => Promise<Response>;
        };
      };
    };
  }
).options.server.handlers.POST;

function fixture() {
  const rpc = vi.fn().mockResolvedValue({ data: true, error: null });
  const query = {
    update: vi.fn(),
    eq: vi.fn(),
    is: vi.fn(),
    select: vi.fn(),
    maybeSingle: vi.fn().mockResolvedValue({ data: { id: "key", org_id: "org" }, error: null }),
  };
  for (const fn of [query.update, query.eq, query.is, query.select]) fn.mockReturnValue(query);
  const admin = { from: vi.fn().mockReturnValue(query), rpc };
  vi.mocked(getSupabaseAdmin).mockReturnValue(
    admin as unknown as ReturnType<typeof getSupabaseAdmin>,
  );
  return { admin, rpc };
}
const request = () =>
  new Request("https://crm.example/api/public/v1/leads", {
    method: "POST",
    headers: { "x-api-key": "test-key" },
    body: "{}",
  });
beforeEach(() => vi.clearAllMocks());

it.each([
  { data: null, error: { message: "RPC unavailable" } },
  { data: null, error: null },
  { data: "true", error: null },
])("fails closed when throttling cannot be verified", async (outcome) => {
  const f = fixture();
  f.rpc.mockResolvedValue(outcome);
  const response = await post({ request: request() });
  expect(response.status).toBe(503);
  expect(f.admin.from).toHaveBeenCalledExactlyOnceWith("organization_api_keys");
});
it("still returns 429 with retry guidance when the valid RPC denies a request", async () => {
  const f = fixture();
  f.rpc.mockResolvedValue({ data: false, error: null });
  const response = await post({ request: request() });
  expect(response.status).toBe(429);
  expect(response.headers.get("Retry-After")).toBe("60");
});
