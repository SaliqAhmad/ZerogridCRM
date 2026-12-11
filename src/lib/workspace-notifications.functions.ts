import { crmUuid } from "@/lib/validation";
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { estimateSchemaUnavailable } from "./household-estimates.server";
import { getUserRoleAndPermissions } from "./roles.server";

const org = z.object({ orgId: crmUuid() });
const kinds = ["task", "lead", "mention", "support"] as const;
export const NOTIFICATION_PAGE_SIZE = 30;
export type WorkspaceNotification = {
  kind: (typeof kinds)[number];
  target_id: string;
  occurred_at: string;
  read_at: string | null;
  title: string;
  detail: string;
  lead_id: string | null;
  room_id: string | null;
};

export const getSupportUnread = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator(org)
  .handler(async ({ data: { orgId }, context: { supabase, userId } }) => {
    await getUserRoleAndPermissions(supabase, orgId, userId, true);
    const { count, error } = await supabase
      .from("workspace_notifications")
      .select("target_id", { count: "exact", head: true })
      .eq("org_id", orgId)
      .eq("user_id", userId)
      .eq("kind", "support")
      .is("read_at", null);
    if (estimateSchemaUnavailable(error)) return { unread: 0 };
    if (error) throw new Error("Could not count unread support updates.");
    return { unread: count ?? 0 };
  });

export const listWorkspaceNotifications = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((raw: unknown) =>
    org
      .extend({
        page: z.number().int().min(1).max(10_000).default(1),
        unreadOnly: z.boolean().default(false),
      })
      .parse(raw),
  )
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    const { orgId, page } = data;
    const { permissions } = await getUserRoleAndPermissions(supabase, orgId, userId, true);
    const visible = permissions.includes("leads.view") ? kinds : ["task", "mention", "support"];
    const through = new Date().toISOString();
    const feedQuery = supabase
      .from("workspace_notification_feed")
      .select("kind,target_id,occurred_at,read_at,title,detail,lead_id,room_id", {
        count: "exact",
      })
      .eq("org_id", orgId)
      .eq("user_id", userId)
      .in("kind", visible)
      .lte("occurred_at", through);
    if (data.unreadOnly) feedQuery.is("read_at", null);
    const [feed, count] = await Promise.all([
      feedQuery
        .order("occurred_at", { ascending: false })
        .order("kind")
        .order("target_id")
        .range((page - 1) * NOTIFICATION_PAGE_SIZE, page * NOTIFICATION_PAGE_SIZE - 1),
      data.unreadOnly
        ? null
        : supabase
            .from("workspace_notification_feed")
            .select("target_id", { count: "exact", head: true })
            .eq("org_id", orgId)
            .eq("user_id", userId)
            .in("kind", visible)
            .lte("occurred_at", through)
            .is("read_at", null),
    ]);
    if (estimateSchemaUnavailable(feed.error))
      return {
        notifications: [] as WorkspaceNotification[],
        unread: 0,
        total: 0,
        through,
        unavailable: true,
      };
    if (feed.error || count?.error) throw new Error("Could not load notifications.");
    return {
      notifications: (feed.data ?? []) as WorkspaceNotification[],
      unread: (count ?? feed).count ?? 0,
      total: feed.count ?? 0,
      through,
      unavailable: false,
    };
  });

export const markWorkspaceNotificationsRead = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((raw: unknown) =>
    org
      .extend({
        through: z.string().datetime({ offset: true }),
        item: z.object({ kind: z.enum(kinds), id: z.string().min(1).max(40) }).optional(),
      })
      .parse(raw),
  )
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    const { orgId, item, through } = data;
    const { permissions } = await getUserRoleAndPermissions(supabase, orgId, userId, true);
    const canReadLeads = permissions.includes("leads.view");
    const readAt = new Date().toISOString();
    let task = supabase
      .from("task_assignment_notifications")
      .update({ read_at: readAt })
      .eq("org_id", orgId)
      .eq("user_id", userId)
      .is("read_at", null)
      .lte("assigned_at", through);
    let other = supabase
      .from("workspace_notifications")
      .update({ read_at: readAt })
      .eq("org_id", orgId)
      .eq("user_id", userId)
      .is("read_at", null)
      .lte("occurred_at", through);
    if (!canReadLeads) other = other.in("kind", ["mention", "support"]);
    if (item?.kind === "task") task = task.eq("task_id", item.id);
    if (item && item.kind !== "task") other = other.eq("kind", item.kind).eq("target_id", item.id);
    const results = await Promise.all([
      !item || item.kind === "task" ? task : null,
      item?.kind !== "task" ? other : null,
    ]);
    if (results.some((result) => result?.error))
      throw new Error("Could not mark notifications as read.");
    return { ok: true };
  });
