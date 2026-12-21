import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { crmUuid } from "./validation";
import { loadActivityProfiles } from "./activity-actors.server";
import { getSupabaseAdmin } from "@/integrations/supabase/client.server";
import { requireOrgMembership } from "./org.server";

const workspace = z.object({ orgId: crmUuid() });
const conversationColumns = "id,requester_id,subject,resolved_at,delete_after";
export type SupportThread = {
  id: string;
  requester_id: string;
  subject: string;
  resolved_at: string | null;
  delete_after: string | null;
};
export type SupportMessage = {
  id: number;
  sender_id: string | null;
  body: string;
  has_image?: boolean;
  created_at: string;
};
type SupportPerson = { name: string; avatarPath: string | null };

export const readSupport = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator(
    workspace.extend({
      threadId: crmUuid().optional(),
      before: z.number().int().positive().optional(),
    }),
  )
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    await requireOrgMembership(supabase, userId, data.orgId);
    const conversationsQuery = supabase
      .from("support_conversations")
      .select(conversationColumns)
      .eq("org_id", data.orgId);
    const [threads, agents] = await Promise.all([
      data.threadId
        ? conversationsQuery.eq("id", data.threadId).limit(1)
        : conversationsQuery
            .order("resolved_at", { ascending: false, nullsFirst: true })
            .order("updated_at", { ascending: false })
            .order("id")
            .limit(100),
      supabase.from("support_agents").select("user_id").eq("org_id", data.orgId),
    ]);
    if (
      [threads.error, agents.error].some((error) =>
        ["42P01", "PGRST205"].includes(error?.code ?? ""),
      )
    )
      return {
        unavailable: true,
        threads: [] as SupportThread[],
        agentIds: [] as string[],
        messages: [] as SupportMessage[],
        unreadThrough: null,
        hasOlder: false,
        people: {} as Record<string, SupportPerson>,
      };
    if (threads.error || agents.error) throw new Error("Could not load support conversations.");
    const conversations = threads.data as SupportThread[];
    let messages: SupportMessage[] = [];
    let hasOlder = false;
    let unreadThrough: string | null = null;
    if (data.threadId && conversations.length) {
      if (!data.before) {
        // Capture the unread update before loading messages so a later reply stays unread.
        const { data: notice } = await supabase
          .from("workspace_notifications")
          .select("occurred_at")
          .eq("org_id", data.orgId)
          .eq("user_id", userId)
          .eq("kind", "support")
          .eq("target_id", data.threadId)
          .is("read_at", null)
          .maybeSingle();
        unreadThrough = notice?.occurred_at ?? null;
      }
      const load = (images: boolean) => {
        let query = supabase
          .from("support_messages")
          .select(
            images ? "id,sender_id,body,created_at,has_image" : "id,sender_id,body,created_at",
          )
          .eq("conversation_id", data.threadId);
        if (data.before) query = query.lt("id", data.before);
        return query.order("id", { ascending: false }).limit(51);
      };
      let result = await load(true);
      if (result.error?.code === "42703" && result.error.message.includes("has_image"))
        result = await load(false);
      if (result.error) throw new Error("Could not load support messages.");
      hasOlder = result.data.length > 50;
      messages = (result.data as unknown as SupportMessage[]).slice(0, 50).reverse();
    }
    const profiles = await loadActivityProfiles(getSupabaseAdmin(), [
      ...conversations.map(({ requester_id }) => requester_id),
      ...messages.map(({ sender_id }) => sender_id),
    ]);
    return {
      unavailable: false,
      threads: conversations,
      agentIds: agents.data.map(({ user_id }) => user_id as string),
      messages,
      unreadThrough,
      hasOlder,
      people: Object.fromEntries(profiles),
    };
  });

const attachment = z
  .string()
  .min(8)
  .max(900000)
  .regex(/^\/9j\/[a-zA-Z0-9+/]+={0,2}$/)
  .optional();

export const writeSupport = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(
    workspace.and(
      z.discriminatedUnion("action", [
        z.object({
          action: z.literal("create"),
          subject: z.string().trim().min(1).max(120),
          body: z.string().trim().max(4000),
          image: attachment,
        }),
        z.object({
          action: z.literal("reply"),
          threadId: crmUuid(),
          body: z.string().trim().max(4000),
          image: attachment,
        }),
        z.object({ action: z.enum(["resolve", "reopen"]), threadId: crmUuid() }),
      ]),
    ),
  )
  .handler(async ({ data, context }) => {
    const image = "image" in data ? data.image : undefined;
    if ("body" in data && !data.body && !image)
      throw new Error("Enter a message or attach an image.");
    const { data: id, error } = await context.supabase.rpc(
      image ? "write_support_image" : "write_support_conversation",
      {
        ...(image ? { p_image: image } : {}),
        p_org: data.orgId,
        p_id: "threadId" in data ? data.threadId : null,
        p_action: data.action,
        p_subject: "subject" in data ? data.subject : null,
        p_body: "body" in data ? data.body || "Image attached" : null,
      },
    );
    if (error || typeof id !== "string")
      throw new Error(
        error?.code === "PGRST202"
          ? image
            ? "Apply migration 0072 to send images. Remove the image to send text only."
            : "Apply migration 0033 to enable Support."
          : error?.code === "42501"
            ? "This conversation is unavailable."
            : "The support update could not be saved. Check the conversation and try again.",
      );
    return { id };
  });

export const changeSupportAgent = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(workspace.extend({ userId: crmUuid(), enabled: z.boolean() }))
  .handler(async ({ data, context }) => {
    const { error } = await context.supabase.rpc("set_support_agent", {
      p_org: data.orgId,
      p_user: data.userId,
      p_enabled: data.enabled,
    });
    if (error)
      throw new Error(
        error.code === "42501"
          ? "Only Super Admins can manage Support Agents."
          : "Could not update Support Agent access.",
      );
    return { ok: true };
  });
