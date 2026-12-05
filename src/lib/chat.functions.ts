import { crmUuid } from "@/lib/validation";
import { createServerFn } from "@tanstack/react-start";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { activityActorProfile, loadActivityProfiles } from "@/lib/activity-actors.server";

const workspaceInput = z.object({ orgId: crmUuid() });
const roomInput = workspaceInput.extend({ roomId: crmUuid().nullable() });
const historyInput = roomInput.extend({
  before: z.number().int().positive().max(2_147_483_647).nullable(),
  mentionsOnly: z.boolean(),
});
const sendInput = roomInput.extend({
  body: z.string().trim().min(1).max(4000),
  mentionedUserIds: z.array(crmUuid()).max(20),
  requestId: crmUuid(),
});
const messageInput = roomInput.extend({
  messageId: z.number().int().positive().max(2_147_483_647),
});
const editInput = messageInput.extend({
  ...sendInput.pick({ body: true, mentionedUserIds: true }).shape,
  expectedEditedAt: z.string().datetime({ offset: true }).nullable(),
});
const roomName = z
  .string()
  .trim()
  .min(1)
  .max(60)
  .refine(
    (name) => !["general", "support"].includes(name.toLowerCase()),
    "This channel name is reserved.",
  );
const pageSize = 40;

export const manageChatRoom = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(workspaceInput.extend({ roomId: crmUuid(), name: roomName.nullable() }))
  .handler(async ({ data, context }) => {
    const { error } = await context.supabase.rpc("manage_workspace_chat_room", {
      p_org: data.orgId,
      p_room: data.roomId,
      p_name: data.name,
    });
    if (error)
      throw new Error(
        error.code === "PGRST202"
          ? "Apply migration 0033 to manage chat channels."
          : error.code === "42501"
            ? "Only Admins can manage chat channels."
            : error.code === "23505"
              ? "A channel with that name already exists."
              : "The channel could not be updated.",
      );
    return { ok: true };
  });

export type ChatRoom = { id: string; name: string; membersOnly: boolean };
export type ChatPerson = { id: string; name: string; avatarPath: string | null };
export type ChatMessage = {
  id: number;
  authorId: string | null;
  authorName: string;
  authorAvatarPath: string | null;
  body: string | null;
  createdAt: string;
  editedAt: string | null;
  deletedAt: string | null;
  mentions: ChatPerson[];
};

type ChatMessageRow = {
  id: number;
  author_id: string | null;
  body: string | null;
  created_at: string;
  mentioned_user_ids: string[];
  edited_at?: string | null;
  deleted_at?: string | null;
};

const isMissing = (error: { code: string }) =>
  ["PGRST202", "PGRST205", "42P01", "42883"].includes(error.code);

async function canUseChat(supabase: SupabaseClient, orgId: string) {
  const { data, error } = await supabase.rpc("can_use_workspace_chat", { p_org_id: orgId });
  if (error) {
    if (isMissing(error)) return false;
    throw new Error("Could not check workspace chat access.");
  }
  if (!data) throw new Error("Only active members of this workspace can use chat.");
  return true;
}

export const loadChatWorkspace = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator(workspaceInput)
  .handler(
    async ({
      data,
      context,
    }): Promise<{
      unavailable: boolean;
      channelManagementAvailable: boolean;
      canManageChannels: boolean;
      rooms: ChatRoom[];
      people: ChatPerson[];
    }> => {
      const { supabase } = context;
      const empty = {
        unavailable: true,
        channelManagementAvailable: false,
        canManageChannels: false,
        rooms: [],
        people: [],
      };
      if (!(await canUseChat(supabase, data.orgId))) return empty;
      const [rooms, members, permission] = await Promise.all([
        supabase
          .from("chat_rooms")
          .select("id, name, members_only")
          .eq("org_id", data.orgId)
          .order("name"),
        supabase
          .from("organization_members")
          .select("user_id")
          .eq("org_id", data.orgId)
          .not("joined_at", "is", null),
        supabase.rpc("can_manage_chat_channels", { p_org: data.orgId }),
      ]);
      if (rooms.error && isMissing(rooms.error)) return empty;
      const legacyRooms =
        rooms.error && ["42703", "PGRST204"].includes(rooms.error.code)
          ? await supabase
              .from("chat_rooms")
              .select("id, name")
              .eq("org_id", data.orgId)
              .order("name")
          : null;
      const roomList = legacyRooms
        ? legacyRooms.data?.map((room) => ({ ...room, membersOnly: false }))
        : rooms.data?.map(({ id, name, members_only }) => ({
            id,
            name,
            membersOnly: members_only,
          }));
      if (!roomList || members.error || (permission.error && !isMissing(permission.error)))
        throw new Error("Could not load chat channels and members.");
      const ids = members.data.map((member) => member.user_id as string);
      const profiles = await loadActivityProfiles(supabase, ids);
      const people = ids.map((id) => ({
        id,
        ...activityActorProfile(profiles, id, "Workspace member"),
      }));
      people.sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
      return {
        unavailable: false,
        channelManagementAvailable: !legacyRooms && !permission.error,
        canManageChannels: permission.data === true,
        rooms: roomList,
        people,
      };
    },
  );

export const listChatMessages = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator(historyInput)
  .handler(
    async ({
      data,
      context,
    }): Promise<{
      messages: ChatMessage[];
      nextBefore: number | null;
      unavailable: boolean;
      canManageMessages: boolean;
    }> => {
      const { supabase, userId } = context;
      const empty = { messages: [], nextBefore: null, unavailable: true, canManageMessages: false };
      if (!(await canUseChat(supabase, data.orgId))) return empty;
      const baseColumns = "id, author_id, body, created_at, mentioned_user_ids";
      function loadPage(columns: string) {
        let query = supabase
          .from("chat_messages")
          .select(columns)
          .eq("org_id", data.orgId)
          .order("id", { ascending: false })
          .limit(pageSize + 1);
        query = data.roomId === null ? query.is("room_id", null) : query.eq("room_id", data.roomId);
        if (data.before !== null) query = query.lt("id", data.before);
        if (data.mentionsOnly) query = query.contains("mentioned_user_ids", [userId]);
        return query.overrideTypes<ChatMessageRow[], { merge: false }>();
      }
      let canManageMessages = true;
      let result = await loadPage(baseColumns + ", edited_at, deleted_at");
      if (result.error?.code === "42703" || result.error?.code === "PGRST204") {
        canManageMessages = false;
        result = await loadPage(baseColumns);
      }
      const { data: rows, error } = result;
      if (error) {
        if (isMissing(error)) return empty;
        throw new Error("Could not load messages.");
      }
      if (!rows) throw new Error("Could not load messages.");
      const page = rows.slice(0, pageSize);
      const profiles = await loadActivityProfiles(
        supabase,
        page.flatMap((row) => [row.author_id, ...row.mentioned_user_ids]),
      );
      return {
        unavailable: false,
        canManageMessages,
        nextBefore: rows.length > pageSize ? page.at(-1)!.id : null,
        messages: page.map((row) => {
          const author = activityActorProfile(profiles, row.author_id, "Former member");
          return {
            id: row.id,
            authorId: row.author_id,
            authorName: author.name,
            authorAvatarPath: author.avatarPath,
            body: row.body,
            createdAt: row.created_at,
            editedAt: row.edited_at ?? null,
            deletedAt: row.deleted_at ?? null,
            mentions: row.mentioned_user_ids.map((id) => ({
              id,
              ...activityActorProfile(profiles, id),
            })),
          };
        }),
      };
    },
  );

export const editChatMessage = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(editInput)
  .handler(async ({ data, context }) => {
    const { data: updated, error } = await context.supabase.rpc("edit_workspace_chat_message", {
      p_org_id: data.orgId,
      p_room_id: data.roomId,
      p_message_id: data.messageId,
      p_expected_edited_at: data.expectedEditedAt,
      p_body: data.body,
      p_mentioned_user_ids: data.mentionedUserIds,
    });
    if (error?.code === "40001")
      throw new Error(
        "This message was edited in another tab. Cancel and reopen the editor to use the latest version.",
      );
    if (error?.code === "23514")
      throw new Error("Remove mentions of team members who no longer have access.");
    if (error && isMissing(error)) throw new Error("Message editing requires migration 0013.");
    if (error || !updated)
      throw new Error(
        "This message could not be edited. It may have been deleted or you may have lost access.",
      );
    return { ok: true };
  });

export const deleteChatMessage = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(messageInput)
  .handler(async ({ data, context }) => {
    const { data: deleted, error } = await context.supabase.rpc("delete_workspace_chat_message", {
      p_org_id: data.orgId,
      p_room_id: data.roomId,
      p_message_id: data.messageId,
    });
    if (error && isMissing(error)) throw new Error("Message deletion requires migration 0013.");
    if (error || !deleted)
      throw new Error("This message could not be deleted. Refresh the conversation and try again.");
    return { ok: true };
  });

export const createChatRoom = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(
    workspaceInput.extend({
      name: roomName,
      membersOnly: z.boolean(),
      memberIds: z.array(crmUuid()).max(500),
    }),
  )
  .handler(async ({ data, context }): Promise<ChatRoom> => {
    const { data: id, error } = await context.supabase.rpc("create_chat_channel", {
      p_org: data.orgId,
      p_name: data.name,
      p_members_only: data.membersOnly,
      p_members: data.memberIds,
    });
    if (error?.code === "23505") throw new Error("A channel with that name already exists.");
    if (error?.code === "22023") throw new Error("Choose a channel name and select its members.");
    checkChannelMembersError(error, "Could not create the channel.");
    return { id, name: data.name, membersOnly: data.membersOnly };
  });

function checkChannelMembersError(error: { code: string } | null, fallback: string) {
  if (!error) return;
  if (isMissing(error)) throw new Error("Apply migration 0054 to manage chat channels.");
  if (error.code === "42501") throw new Error("Only admins and super-admins can manage channels.");
  if (error.code === "23514") throw new Error("Choose active members of this workspace.");
  throw new Error(fallback);
}

const channelInput = workspaceInput.extend({ roomId: crmUuid() });

export const listChatRoomMemberIds = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator(channelInput)
  .handler(async ({ data, context }): Promise<string[]> => {
    const { data: members, error } = await context.supabase
      .from("chat_room_members")
      .select("user_id")
      .eq("org_id", data.orgId)
      .eq("room_id", data.roomId);
    if (error) throw new Error("Could not load channel members.");
    return members.map((member) => member.user_id);
  });

export const addChatRoomMembers = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(channelInput.extend({ memberIds: z.array(crmUuid()).min(1).max(500) }))
  .handler(async ({ data, context }) => {
    const { error } = await context.supabase.rpc("add_chat_channel_members", {
      p_org: data.orgId,
      p_room: data.roomId,
      p_members: data.memberIds,
    });
    checkChannelMembersError(error, "Could not add members to this channel.");
    return { ok: true };
  });

export const sendChatMessage = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(sendInput)
  .handler(async ({ data, context }): Promise<{ id: number }> => {
    const { supabase, userId } = context;
    const mentions = [...new Set(data.mentionedUserIds)].sort();
    const { data: saved, error } = await supabase
      .from("chat_messages")
      .insert({
        org_id: data.orgId,
        room_id: data.roomId,
        author_id: userId,
        request_id: data.requestId,
        body: data.body,
        mentioned_user_ids: mentions,
      })
      .select("id")
      .single();
    if (!error) return saved;
    if (error.code === "23505") {
      const { data: existing } = await supabase
        .from("chat_messages")
        .select("id, room_id, body, mentioned_user_ids")
        .eq("org_id", data.orgId)
        .eq("author_id", userId)
        .eq("request_id", data.requestId)
        .maybeSingle();
      if (
        existing &&
        existing.room_id === data.roomId &&
        existing.body === data.body &&
        JSON.stringify(existing.mentioned_user_ids) === JSON.stringify(mentions)
      ) {
        return { id: existing.id };
      }
    }
    if (error.code === "23514") {
      throw new Error("Remove mentions of people who no longer have access to this channel.");
    }
    throw new Error("Could not send your message. Please try again.");
  });
