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
const request = (body: object = {}, headers: Record<string, string> = {}) =>
  new Request("https://crm.example/api/public/v1/leads", {
    method: "POST",
    headers: { "x-api-key": "test-key", ...headers },
    body: JSON.stringify(body),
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

function intakeFixture(
  result = { body: { id: "lead-id", duplicate: false, created_at: "now" }, status: 201 },
  priorResponse?: object,
) {
  const { admin, rpc } = fixture();
  const keyQuery = admin.from();
  admin.from.mockClear();
  const replay = {
    select: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    maybeSingle: vi
      .fn()
      .mockResolvedValue({ data: priorResponse ? { response: priorResponse } : null }),
  };
  admin.from.mockImplementation((table?: string) => {
    if (table === "organization_api_keys") return keyQuery;
    if (table === "api_idempotency_keys") return replay as unknown as typeof keyQuery;
    throw new Error(`Unexpected table: ${table}`);
  });
  rpc.mockImplementation(async (name) =>
    name === "check_rate_limit" ? { data: true, error: null } : { data: result, error: null },
  );
  return { admin, rpc };
}

it.each([undefined, "Google Ads", "manual"])(
  "sends source %s through atomic website intake",
  async (source) => {
    const { rpc } = intakeFixture();
    const response = await post({
      request: request(
        {
          name: "Homeowner",
          email: "owner@example.test",
          service_type: "hvac",
          source,
          status: "won",
          is_prelead: false,
          assigned_to: "ignored",
        },
        { "x-idempotency-key": "submission-123" },
      ),
    });
    expect(response.status).toBe(201);
    expect(await response.json()).toMatchObject({ id: "lead-id", duplicate: false });
    expect(rpc).toHaveBeenCalledWith("save_website_inquiry", {
      p_org: "org",
      p_api_key: "key",
      p_lead: { name: "Homeowner", email: "owner@example.test", service_type: "hvac", source },
      p_campaign: source ? source.toLowerCase().replace(" ", "-") : null,
      p_idempotency_key: "submission-123",
    });
  },
);

it("returns the existing ID when the database finds a duplicate", async () => {
  const { admin, rpc } = intakeFixture({
    body: { id: "existing-id", duplicate: true, created_at: "" },
    status: 200,
  });
  const response = await post({
    request: request({ name: "Homeowner", email: "owner@example.test" }),
  });
  expect(response.status).toBe(200);
  expect(await response.json()).toMatchObject({ id: "existing-id", duplicate: true });
  expect(admin.from).toHaveBeenCalledExactlyOnceWith("organization_api_keys");
  expect(rpc).toHaveBeenCalledWith(
    "save_website_inquiry",
    expect.objectContaining({ p_idempotency_key: null }),
  );
});

it("replays retries and rejects missing contact details without calling the write RPC", async () => {
  const prior = { id: "prior-id", duplicate: false };
  const { rpc } = intakeFixture(undefined, prior);
  const replayed = await post({ request: request({}, { "x-idempotency-key": "submission-123" }) });
  expect(replayed.headers.get("Idempotent-Replayed")).toBe("true");
  expect(await replayed.json()).toEqual(prior);
  expect((await post({ request: request({ name: "No contact" }) })).status).toBe(400);
  expect(rpc).not.toHaveBeenCalledWith("save_website_inquiry", expect.anything());
});

it("marks a replay that arrived during the database transaction", async () => {
  const { rpc } = intakeFixture();
  const body = { id: "lead-id", duplicate: false, created_at: "now" };
  rpc.mockResolvedValueOnce({ data: true, error: null }).mockResolvedValueOnce({
    data: { body, status: 200, replayed: true },
    error: null,
  });
  const response = await post({
    request: request(
      { name: "Homeowner", email: "owner@example.test" },
      { "idempotency-key": "submission-123" },
    ),
  });
  expect(response.status).toBe(200);
  expect(response.headers.get("Idempotent-Replayed")).toBe("true");
  expect(await response.json()).toEqual(body);
});

it("returns 503 while the atomic migration is unavailable", async () => {
  const { rpc } = intakeFixture();
  rpc.mockResolvedValueOnce({ data: true, error: null }).mockResolvedValueOnce({
    data: null,
    error: { code: "PGRST202" },
  });
  const response = await post({
    request: request({ name: "Homeowner", email: "owner@example.test" }),
  });
  expect(response.status).toBe(503);
});
