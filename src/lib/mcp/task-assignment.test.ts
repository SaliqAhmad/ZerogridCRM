import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { createClient } from "@supabase/supabase-js";
import { expect, it, vi } from "vitest";
import { requireOrgMembership } from "@/lib/org.server";
import { createCrmMcpServer } from "./crm-mcp.server";

vi.mock("@/lib/org.server", () => ({ requireOrgMembership: vi.fn() }));

const orgId = "11111111-1111-4111-8111-111111111111";
const userId = "22222222-2222-4222-8222-222222222222";
const teammate = "33333333-3333-4333-8333-333333333333";
const another = "44444444-4444-4444-8444-444444444444";
const taskId = "55555555-5555-4555-8555-555555555555";

function fixture(role: "admin" | "sales", active = [teammate, another], legacy = false) {
  vi.mocked(requireOrgMembership).mockResolvedValue({
    role,
  } as Awaited<ReturnType<typeof requireOrgMembership>>);
  const requests: { table: string | undefined; url: URL; body: Record<string, unknown> }[] = [];
  const supabase = createClient("https://mcp.example.test", "test-key", {
    auth: { persistSession: false },
    global: {
      fetch: async (input, init) => {
        const url = new URL(String(input));
        const table = url.pathname.split("/").at(-1);
        const body = init?.body ? JSON.parse(String(init.body)) : {};
        requests.push({ table, url, body });
        if (table === "organization_members") {
          return Response.json(active.map((user_id) => ({ user_id })));
        }
        if (table === "profiles") {
          return Response.json(
            active.map((id) => ({ id, full_name: "Alex Smith", email: `${id[0]}@example.test` })),
          );
        }
        if (
          legacy &&
          (body.assignee_ids || url.searchParams.get("select")?.includes("assignee_ids"))
        )
          return Response.json(
            { code: "42703", message: "column lead_tasks.assignee_ids does not exist" },
            { status: 400 },
          );
        const row = { id: taskId, assigned_to: userId, ...body };
        return Response.json(
          new Headers(init?.headers).get("accept")?.includes("object") ? row : [row],
        );
      },
    },
  });
  async function call(name: string, args: Record<string, unknown>) {
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    const server = createCrmMcpServer(supabase, userId, "user@example.test");
    const client = new Client({ name: "test", version: "1.0.0" });
    await server.connect(serverTransport);
    try {
      await client.connect(clientTransport);
      return await client.callTool({ name, arguments: { org_id: orgId, ...args } });
    } finally {
      await client.close();
      await server.close();
    }
  }
  return { call, requests };
}

it("lists distinct matches for teammates with the same name", async () => {
  const { call, requests } = fixture("admin");
  const result = await call("list_task_assignees", { search: "Alex Smith" });
  expect(result.isError).toBeFalsy();
  expect(result.content).toEqual([
    expect.objectContaining({ text: expect.stringContaining(teammate) }),
  ]);
  expect(result.content).toEqual([
    expect.objectContaining({ text: expect.stringContaining(another) }),
  ]);
  expect(requests[0]?.url.searchParams.get("org_id")).toBe(`eq.${orgId}`);
  expect(requests[0]?.url.searchParams.get("joined_at")).toBe("not.is.null");
  expect(requests[1]?.url.searchParams.get("id")).toBe(`in.(${teammate},${another})`);
});

it("creates and reassigns tasks using the exact teammates selected by an admin", async () => {
  const { call, requests } = fixture("admin");
  const created = await call("add_task", {
    title: "Call the Smiths",
    due_date: "2026-12-11",
    assignee_ids: [teammate, another, teammate],
  });
  const updated = await call("update_task", { task_id: taskId, assignee_ids: [another] });
  expect(created.isError).toBeFalsy();
  expect(updated.isError).toBeFalsy();
  const writes = requests.filter(({ table }) => table === "lead_tasks");
  expect(writes[0]?.body).toMatchObject({
    assignee_ids: [teammate, another],
    created_by: userId,
    org_id: orgId,
  });
  expect(writes[1]?.body).toEqual({ assignee_ids: [another] });
  expect(writes[1]?.url.searchParams.get("org_id")).toBe(`eq.${orgId}`);
  expect(writes[1]?.url.searchParams.get("id")).toBe(`eq.${taskId}`);
});

it("prevents Sales from looking up teammates or changing assignments and keeps self-creation", async () => {
  const { call, requests } = fixture("sales");
  expect((await call("list_task_assignees", { search: "Alex" })).isError).toBe(true);
  expect(
    (await call("add_task", { title: "Call", due_date: "2026-12-11", assignee_ids: [teammate] }))
      .isError,
  ).toBe(true);
  expect((await call("update_task", { task_id: taskId, assignee_ids: [userId] })).isError).toBe(
    true,
  );
  expect(requests).toHaveLength(0);
  expect((await call("add_task", { title: "Call", due_date: "2026-12-11" })).isError).toBeFalsy();
  expect(requests[0]?.body["assignee_ids"]).toEqual([userId]);
});

it("rejects a user who is not an active member of the selected workspace", async () => {
  const { call, requests } = fixture("admin", []);
  expect((await call("update_task", { task_id: taskId, assignee_ids: [teammate] })).isError).toBe(
    true,
  );
  expect(requests.map(({ table }) => table)).toEqual(["organization_members"]);
});

it("continues to scope an ordinary Sales task update to tasks assigned to that user", async () => {
  const { call, requests } = fixture("sales");
  const result = await call("update_task", { task_id: taskId, title: "Follow up" });
  expect(result.isError).toBeFalsy();
  expect(requests[0]?.url.searchParams.get("assignee_ids")).toBe(`cs.{${userId}}`);
  expect(requests[0]?.body).toEqual({ title: "Follow up" });
});

it("includes current assignees when listing tasks on the legacy schema", async () => {
  const { call } = fixture("admin", [teammate], true);
  const result = await call("list_tasks", { scope: "team" });
  expect(result.isError).toBeFalsy();
  expect(result.content).toEqual([
    expect.objectContaining({
      text: expect.stringContaining(`"assignee_ids": [\n        "${userId}"`),
    }),
  ]);
});

it("keeps a single assignee on older schemas and refuses to drop additional assignees", async () => {
  const { call, requests } = fixture("admin", [teammate, another], true);
  expect(
    (await call("update_task", { task_id: taskId, assignee_ids: [teammate] })).isError,
  ).toBeFalsy();
  expect(requests.at(-1)?.body).toEqual({ assigned_to: teammate });
  expect(
    (await call("update_task", { task_id: taskId, assignee_ids: [teammate, another] })).isError,
  ).toBe(true);
  expect(requests.at(-1)?.body).toEqual({ assignee_ids: [teammate, another] });
});
