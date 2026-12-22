import { expect, it, vi } from "vitest";
import { loadActivityProfiles } from "./activity-actors.server";
import { readSupport, writeSupport } from "./support.functions";

vi.mock("@tanstack/react-start", () => ({
  createServerFn: () => {
    const builder = {
      middleware: () => builder,
      validator: () => builder,
      handler: (handler: (input: unknown) => unknown) => handler,
    };
    return builder;
  },
}));
vi.mock("@/integrations/supabase/auth-middleware", () => ({ requireSupabaseAuth: {} }));
vi.mock("@/integrations/supabase/client.server", () => ({ getSupabaseAdmin: () => ({}) }));
vi.mock("./org.server", () => ({ requireOrgMembership: vi.fn() }));
vi.mock("./activity-actors.server", () => ({
  loadActivityProfiles: vi.fn(async () => new Map()),
}));

type SupportData = Awaited<ReturnType<typeof readSupport>>;
const read = readSupport as unknown as (request: unknown) => Promise<SupportData>;
const thread = {
  id: "thread-id",
  requester_id: "requester-id",
  subject: "Test conversation",
  resolved_at: null,
  delete_after: null,
};
const message = {
  id: 1,
  sender_id: "author-id",
  body: "Test message",
  created_at: "2026-11-28T12:00:00Z",
};

function fixture(conversations = [thread]) {
  const noticeTime = "2026-11-28T12:01:00Z";
  const inbox = {
    select: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    order: vi.fn().mockReturnThis(),
    limit: vi.fn().mockResolvedValue({ data: conversations }),
  };
  const agents = { select: () => ({ eq: async () => ({ data: [] }) }) };
  const notices = {
    select: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    is: vi.fn().mockReturnThis(),
    maybeSingle: vi.fn().mockResolvedValue({ data: { occurred_at: noticeTime } }),
  };
  const messages = {
    select: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    lt: vi.fn().mockReturnThis(),
    order: vi.fn().mockReturnThis(),
    limit: vi.fn().mockResolvedValue({ data: [message] }),
  };
  const tables = {
    support_conversations: inbox,
    support_agents: agents,
    workspace_notifications: notices,
    support_messages: messages,
  };
  const from = vi.fn((table: keyof typeof tables) => tables[table]);
  const context = { userId: "agent-id", supabase: { from } };
  return { inbox, notices, messages, from, context, noticeTime };
}

it("loads and hydrates only the selected conversation and captures unread state before messages", async () => {
  const { inbox, notices, messages, context, noticeTime } = fixture();
  const result = await read({ data: { orgId: "org-id", threadId: thread.id }, context });

  expect(inbox.eq.mock.calls).toEqual([
    ["org_id", "org-id"],
    ["id", thread.id],
  ]);
  expect(inbox.order).not.toHaveBeenCalled();
  expect(inbox.limit).toHaveBeenCalledWith(1);
  expect(notices.maybeSingle.mock.invocationCallOrder[0]).toBeLessThan(
    messages.limit.mock.invocationCallOrder[0]!,
  );
  expect(loadActivityProfiles).toHaveBeenLastCalledWith(expect.any(Object), [
    thread.requester_id,
    message.sender_id,
  ]);
  expect(result).toMatchObject({
    threads: [thread],
    messages: [message],
    unreadThrough: noticeTime,
  });
});

it("skips the message and notification queries for an unavailable conversation", async () => {
  const { from, context } = fixture([]);
  const result = await read({ data: { orgId: "org-id", threadId: thread.id }, context });

  expect(from.mock.calls).toEqual([["support_conversations"], ["support_agents"]]);
  expect(result).toMatchObject({ threads: [], messages: [], unreadThrough: null });
});

it("keeps the existing inbox limit and ordering for requests without a selected conversation", async () => {
  const { inbox, context } = fixture();
  await read({ data: { orgId: "org-id" }, context });

  expect(inbox.eq.mock.calls).toEqual([["org_id", "org-id"]]);
  expect(inbox.order.mock.calls.map(([column]) => column)).toEqual([
    "resolved_at",
    "updated_at",
    "id",
  ]);
  expect(inbox.limit).toHaveBeenCalledWith(100);
});

it("reads text on older installations and never requests image bytes while polling", async () => {
  const { messages, context } = fixture();
  messages.limit.mockResolvedValueOnce({ error: { code: "42703", message: "missing has_image" } });
  const result = await read({ data: { orgId: "org-id", threadId: thread.id }, context });
  expect(result.messages).toEqual([message]);
  expect(messages.select.mock.calls.map(([cols]) => cols)).toEqual([
    "id,sender_id,body,created_at,has_image",
    "id,sender_id,body,created_at",
  ]);
});

it.each(["create", "reply"])("uses one atomic image write for %s", async (action) => {
  const rpc = vi.fn().mockResolvedValue({ data: thread.id });
  const write = writeSupport as unknown as (args: unknown) => Promise<unknown>;
  const image = "/9j/AA==";
  await write({
    data: {
      action,
      orgId: "org-id",
      body: "",
      image,
      ...(action === "create" ? { subject: "Help" } : { threadId: thread.id }),
    },
    context: { supabase: { rpc } },
  });
  expect(rpc).toHaveBeenCalledTimes(1);
  expect(rpc).toHaveBeenCalledWith(
    "write_support_image",
    expect.objectContaining({ p_action: action, p_image: image, p_body: "Image attached" }),
  );
});

it("does not resend a failed attachment as text", async () => {
  const rpc = vi.fn().mockResolvedValue({ error: { code: "PGRST202" } });
  const write = writeSupport as unknown as (args: unknown) => Promise<unknown>;
  await expect(
    write({
      data: {
        action: "reply",
        orgId: "org-id",
        threadId: thread.id,
        body: "Details",
        image: "/9j/AA==",
      },
      context: { supabase: { rpc } },
    }),
  ).rejects.toThrow("0072");
  expect(rpc).toHaveBeenCalledTimes(1);
});
