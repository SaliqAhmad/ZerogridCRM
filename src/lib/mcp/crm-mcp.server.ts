import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { seesAllHouseholds } from "@/lib/household-sales";
import { requireOrgMembership } from "@/lib/org.server";
import { requireLeadRecord } from "@/lib/record-access.server";
import {
  filterPersonalTasks,
  filterTasksByAssignee,
  missingTaskAssignees,
  readTaskRows,
  taskAssignees,
  taskAssignmentError,
} from "@/lib/tasks.functions";
import { taskDescriptionSchema } from "@/lib/schemas";
import { crmUuid } from "@/lib/validation";

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const taskAssigneeInput = z
  .array(crmUuid().transform((id) => id.toLowerCase()))
  .min(1)
  .max(50)
  .optional();

function activeTaskMembers(supabase: SupabaseClient, orgId: string) {
  return supabase
    .from("organization_members")
    .select("user_id")
    .eq("org_id", orgId)
    .not("joined_at", "is", null);
}

async function requireActiveTaskAssignees(
  supabase: SupabaseClient,
  orgId: string,
  assigneeIds: string[],
) {
  const { data, error } = await activeTaskMembers(supabase, orgId).in("user_id", assigneeIds);
  if (error) throw new Error("Could not verify the task assignees.");
  const active = new Set(data.map((row) => row.user_id));
  if (assigneeIds.some((id) => !active.has(id)))
    throw new Error("Choose active members of this workspace from list_task_assignees.");
}

function escapeIlike(value: string): string {
  return value.replace(/[\\%_]/g, "\\$&");
}

function textResult(data: unknown, isError = false) {
  return {
    content: [{ type: "text" as const, text: JSON.stringify(data, null, 2) }],
    ...(isError ? { isError: true } : {}),
  };
}

async function listUserWorkspaces(supabase: SupabaseClient, userId: string) {
  const { data, error } = await supabase
    .from("organization_members")
    .select("org_id, role, organizations(name, slug, status)")
    .eq("user_id", userId)
    .order("created_at", { ascending: true });

  if (error) {
    throw new Error("Could not load your CRM workspaces.");
  }

  return (data ?? [])
    .map((row) => {
      const raw = row["organizations"] as unknown;
      const org = (Array.isArray(raw) ? raw[0] : raw) as {
        name?: string;
        slug?: string;
        status?: string;
      } | null;
      if (!org || org.status !== "active") return null;
      return {
        org_id: row["org_id"] as string,
        name: org.name ?? "Workspace",
        slug: org.slug ?? "",
        role: row["role"] as string,
      };
    })
    .filter((item): item is NonNullable<typeof item> => item !== null);
}

async function resolveOrgId(
  supabase: SupabaseClient,
  userId: string,
  requestedOrgId?: string,
): Promise<string> {
  if (requestedOrgId) {
    return requestedOrgId;
  }
  const workspaces = await listUserWorkspaces(supabase, userId);
  const [firstWorkspace] = workspaces;
  if (!firstWorkspace) {
    throw new Error("Your account does not belong to any active CRM workspace.");
  }
  if (workspaces.length === 1) {
    return firstWorkspace.org_id;
  }
  throw new Error(
    `You belong to multiple workspaces (${workspaces.map((w) => `${w.name}: ${w.org_id}`).join(", ")}). Call list_workspaces and pass org_id.`,
  );
}

export function createCrmMcpServer(
  supabase: SupabaseClient,
  userId: string,
  userEmail: string,
): McpServer {
  const server = new McpServer({
    name: "zerogrid-crm",
    version: "1.0.0",
  });

  server.registerTool(
    "list_workspaces",
    {
      title: "List Workspaces",
      description:
        "List active ZeroGrid CRM workspaces (organizations) the signed-in user belongs to. Call this first if the user belongs to more than one workspace.",
      inputSchema: {},
    },
    async () => {
      try {
        const workspaces = await listUserWorkspaces(supabase, userId);
        return textResult({ user: userEmail, workspaces });
      } catch (err) {
        return textResult(
          { error: err instanceof Error ? err.message : "Failed to list workspaces" },
          true,
        );
      }
    },
  );

  server.registerTool(
    "search_contacts",
    {
      title: "Search Contacts",
      description:
        "Search CRM contacts and leads by name, email, phone, or address. Use this to find a contact's lead_id before adding a linked task.",
      inputSchema: {
        query: z
          .string()
          .trim()
          .min(1)
          .max(120)
          .describe("Name, email, phone, or address to search for"),
        org_id: crmUuid()
          .optional()
          .describe("Workspace ID (optional if the user has only one workspace)"),
        limit: z
          .number()
          .int()
          .min(1)
          .max(25)
          .default(10)
          .describe("Maximum contacts to return (default 10)"),
      },
    },
    async ({ query, org_id, limit }) => {
      try {
        const orgId = await resolveOrgId(supabase, userId, org_id);
        const access = await requireOrgMembership(supabase, userId, orgId);
        const term = `%${escapeIlike(query)}%`;

        let q = supabase
          .from("leads")
          .select("id, name, email, phone, address, status, service_type, assigned_to")
          .eq("org_id", orgId)
          .is("deleted_at", null)
          .or(`name.ilike.${term},email.ilike.${term},phone.ilike.${term},address.ilike.${term}`)
          .order("created_at", { ascending: false })
          .limit(limit);

        if (!seesAllHouseholds(access)) {
          q = q.eq("assigned_to", userId);
        }

        const { data, error } = await q;
        if (error) {
          throw new Error("Could not search contacts.");
        }

        return textResult({
          org_id: orgId,
          contacts: (data ?? []).map((row) => ({
            lead_id: row["id"],
            name: row["name"],
            email: row["email"],
            phone: row["phone"],
            address: row["address"],
            status: row["status"],
            service_type: row["service_type"],
          })),
        });
      } catch (err) {
        return textResult({ error: err instanceof Error ? err.message : "Search failed" }, true);
      }
    },
  );

  server.registerTool(
    "list_task_assignees",
    {
      title: "Find Task Assignees",
      description:
        "Find active teammates by name in a workspace. Requires task editing access. Use the returned user_id values in add_task or update_task. If multiple people match, ask the user to choose before writing.",
      inputSchema: {
        search: z
          .string()
          .trim()
          .min(1)
          .max(100)
          .optional()
          .describe("Optional name or partial name"),
        org_id: crmUuid().optional().describe("Workspace ID (optional for a single workspace)"),
        limit: z.number().int().min(1).max(50).default(25),
      },
      annotations: { readOnlyHint: true },
    },
    async ({ search, org_id, limit }) => {
      try {
        const orgId = await resolveOrgId(supabase, userId, org_id);
        await requireOrgMembership(supabase, userId, orgId, "leads.edit");

        const { data: members, error: membershipError } = await activeTaskMembers(supabase, orgId);
        if (membershipError) throw new Error("Could not load active workspace members.");
        if (!members.length) return textResult({ org_id: orgId, assignees: [] });

        let profiles = supabase
          .from("profiles")
          .select("id,full_name,email")
          .in(
            "id",
            members.map((member) => member.user_id),
          )
          .order("full_name")
          .order("id")
          .limit(limit);
        if (search) profiles = profiles.ilike("full_name", `%${escapeIlike(search)}%`);
        const { data, error } = await profiles;
        if (error) throw new Error("Could not load task assignees.");
        return textResult({
          org_id: orgId,
          assignees: data.map(({ id, full_name, email }) => ({ user_id: id, full_name, email })),
        });
      } catch (err) {
        return textResult(
          { error: err instanceof Error ? err.message : "Failed to find assignees" },
          true,
        );
      }
    },
  );

  server.registerTool(
    "list_tasks",
    {
      title: "List Tasks",
      description:
        "List CRM tasks for the signed-in user (or the team if permitted). Sales can also find tasks they created for teammates. Can filter by status, due date, or linked lead.",
      inputSchema: {
        status: z.enum(["open", "done", "all"]).default("open").describe("Filter by task status"),
        scope: z
          .enum(["mine", "team"])
          .default("mine")
          .describe("Whether to list your tasks or team tasks"),
        lead_id: crmUuid().optional().describe("Optional lead/contact ID to filter tasks for"),
        due_before: z
          .string()
          .regex(DATE_RE)
          .optional()
          .describe("Optional YYYY-MM-DD upper bound on due_date"),
        org_id: crmUuid()
          .optional()
          .describe("Workspace ID (optional if the user has only one workspace)"),
        limit: z.number().int().min(1).max(50).default(25).describe("Maximum tasks to return"),
      },
    },
    async ({ status, scope, lead_id, due_before, org_id, limit }) => {
      try {
        const orgId = await resolveOrgId(supabase, userId, org_id);
        const access = await requireOrgMembership(supabase, userId, orgId);
        const canViewTeam = seesAllHouseholds(access);
        const effectiveScope = scope === "team" && canViewTeam ? "team" : "mine";

        const runQuery = (multi: boolean, extra: string) => {
          const cols =
            "id, lead_id, title, due_date, assigned_to, status, completed_at, leads(name)" +
            (multi ? ", assignee_ids" : "");
          let q = supabase
            .from("lead_tasks")
            .select(cols + extra)
            .eq("org_id", orgId)
            .order("due_date", { ascending: true })
            .limit(limit);
          if (status !== "all") q = q.eq("status", status);
          if (effectiveScope === "mine") {
            q = canViewTeam
              ? filterTasksByAssignee(q, multi, userId)
              : filterPersonalTasks(q, multi, userId);
          }
          if (lead_id) q = q.eq("lead_id", lead_id);
          if (due_before) q = q.lte("due_date", due_before);
          return q;
        };

        const result = await readTaskRows(runQuery);
        if (result.error) {
          throw new Error("Could not load tasks.");
        }

        const tasks = ((result.data ?? []) as unknown as Record<string, unknown>[]).map((row) => {
          const rawLead = row["leads"] as unknown;
          const lead = (Array.isArray(rawLead) ? rawLead[0] : rawLead) as { name?: string } | null;
          return {
            task_id: row["id"],
            title: row["title"],
            description: row["description"] ?? null,
            due_date: row["due_date"],
            status: row["status"],
            completed_at: row["completed_at"] ?? null,
            assignee_ids: taskAssignees(row as Parameters<typeof taskAssignees>[0]),
            lead_id: row["lead_id"] ?? null,
            lead_name: lead?.name ?? null,
          };
        });

        return textResult({ org_id: orgId, tasks });
      } catch (err) {
        return textResult(
          { error: err instanceof Error ? err.message : "Failed to list tasks" },
          true,
        );
      }
    },
  );

  server.registerTool(
    "add_task",
    {
      title: "Add Task",
      description:
        "Create a CRM task. Defaults to the signed-in user. Assign it to one or more active teammates using IDs from list_task_assignees. Optionally link it to a lead from search_contacts.",
      inputSchema: {
        title: z
          .string()
          .trim()
          .min(1)
          .max(200)
          .describe("Short task title, e.g. 'Call the Smiths'"),
        description: taskDescriptionSchema.describe(
          "Optional task instructions, up to 4000 characters",
        ),
        due_date: z
          .string()
          .regex(DATE_RE, "due_date must be YYYY-MM-DD")
          .describe("Due date in YYYY-MM-DD format"),
        lead_id: crmUuid().optional().describe("Optional contact/lead ID from search_contacts"),
        assignee_ids: taskAssigneeInput.describe("Optional assignee IDs from list_task_assignees"),
        org_id: crmUuid()
          .optional()
          .describe("Workspace ID (optional if the user has only one workspace)"),
      },
    },
    async ({ title, description, due_date, lead_id, org_id, assignee_ids }) => {
      try {
        const orgId = await resolveOrgId(supabase, userId, org_id);
        await requireOrgMembership(supabase, userId, orgId, "leads.edit");
        const assignees = [...new Set(assignee_ids ?? [userId])];
        if (assignees.some((id) => id !== userId)) {
          await requireActiveTaskAssignees(supabase, orgId, assignees);
        }

        if (lead_id) {
          const target = await supabase.rpc("crm_task_targets", {
            p_org: orgId,
            p_search: "",
            p_lead: lead_id,
          });
          if (target.error?.code === "PGRST202") {
            await requireLeadRecord(supabase, userId, orgId, lead_id);
          } else if (target.error || !target.data?.length) {
            throw new Error("Selected contact/lead is not accessible in this workspace.");
          }
        }

        const insert = (multi: boolean) =>
          supabase
            .from("lead_tasks")
            .insert({
              org_id: orgId,
              lead_id: lead_id ?? null,
              title,
              ...(description ? { description } : {}),
              due_date,
              ...(multi ? { assignee_ids: assignees } : { assigned_to: assignees[0] }),
              created_by: userId,
            })
            .select("id, title, due_date, status, lead_id")
            .single();

        let result = await insert(true);
        if (missingTaskAssignees(result.error)) {
          if (assignees.length > 1)
            throw new Error("Multiple task assignees require migration 0015.");
          result = await insert(false);
        }
        const assignmentError = taskAssignmentError(result.error);
        if (assignmentError) throw new Error(assignmentError);
        if (result.error || !result.data) {
          throw new Error("Could not create the task.");
        }

        return textResult({
          created: true,
          task: {
            task_id: result.data["id"],
            title: result.data["title"],
            due_date: result.data["due_date"],
            status: result.data["status"],
            lead_id: result.data["lead_id"],
            assignee_ids: assignees,
          },
        });
      } catch (err) {
        return textResult(
          { error: err instanceof Error ? err.message : "Failed to create task" },
          true,
        );
      }
    },
  );

  server.registerTool(
    "update_task",
    {
      title: "Update Task",
      description:
        "Complete or reopen a task you created or were assigned. Only the task creator or a workspace admin can edit the title, description, due date, or assignees. Use IDs from list_task_assignees and include everyone who should remain assigned.",
      inputSchema: {
        task_id: crmUuid().describe("The task_id to update (from list_tasks)"),
        status: z
          .enum(["open", "done"])
          .optional()
          .describe("Set to 'done' to complete or 'open' to reopen"),
        title: z.string().trim().min(1).max(200).optional().describe("Updated task title"),
        description: taskDescriptionSchema.describe(
          "Optional task instructions, up to 4000 characters",
        ),
        due_date: z
          .string()
          .regex(DATE_RE, "due_date must be YYYY-MM-DD")
          .optional()
          .describe("Updated due date in YYYY-MM-DD format"),
        assignee_ids: taskAssigneeInput.describe("Optional full replacement list of assignee IDs"),
        org_id: crmUuid()
          .optional()
          .describe("Workspace ID (optional if the user has only one workspace)"),
      },
    },
    async ({ task_id, status, title, description, due_date, org_id, assignee_ids }) => {
      try {
        if (
          status === undefined &&
          title === undefined &&
          description === undefined &&
          due_date === undefined &&
          assignee_ids === undefined
        ) {
          throw new Error(
            "Provide status, title, description, due_date, or assignee_ids to update.",
          );
        }

        const orgId = await resolveOrgId(supabase, userId, org_id);
        const access = await requireOrgMembership(supabase, userId, orgId, "leads.edit");
        const canManageTeam = seesAllHouseholds(access);
        const assignees = assignee_ids && [...new Set(assignee_ids)];
        const updatesDetails =
          title !== undefined ||
          description !== undefined ||
          due_date !== undefined ||
          assignees !== undefined;
        if (assignees) await requireActiveTaskAssignees(supabase, orgId, assignees);

        const updates: Record<string, unknown> = {};
        if (description !== undefined) updates["description"] = description || null;
        if (title !== undefined) updates["title"] = title;
        if (due_date !== undefined) updates["due_date"] = due_date;
        if (status !== undefined) {
          updates["status"] = status;
          updates["completed_at"] = status === "done" ? new Date().toISOString() : null;
        }

        const update = (multi: boolean) => {
          const query = supabase
            .from("lead_tasks")
            .update({
              ...updates,
              ...(assignees &&
                (multi ? { assignee_ids: assignees } : { assigned_to: assignees[0] })),
            })
            .eq("org_id", orgId)
            .eq("id", task_id);
          const scoped = canManageTeam
            ? query
            : updatesDetails
              ? query.eq("created_by", userId)
              : filterPersonalTasks(query, multi, userId);
          return scoped.select("id, title, due_date, status, completed_at, lead_id").maybeSingle();
        };
        let result = await update(true);
        if (missingTaskAssignees(result.error)) {
          if (assignees && assignees.length > 1)
            throw new Error("Multiple task assignees require migration 0015.");
          result = await update(false);
        }
        const { data, error } = result;

        const assignmentError = taskAssignmentError(error);
        if (assignmentError) throw new Error(assignmentError);
        if (error || !data) {
          throw new Error("Could not update the task. Check task_id and your permissions.");
        }

        return textResult({
          updated: true,
          task: {
            task_id: data["id"],
            title: data["title"],
            due_date: data["due_date"],
            status: data["status"],
            completed_at: data["completed_at"],
            lead_id: data["lead_id"],
            ...(assignees && { assignee_ids: assignees }),
          },
        });
      } catch (err) {
        return textResult(
          { error: err instanceof Error ? err.message : "Failed to update task" },
          true,
        );
      }
    },
  );

  return server;
}
