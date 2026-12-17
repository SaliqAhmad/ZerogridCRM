import { crmUuid } from "@/lib/validation";
import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { ChatWorkspace } from "@/components/app/chat";
import { useWorkspace } from "@/components/app/workspace";

export const Route = createFileRoute("/_authenticated/chat")({
  validateSearch: z.object({
    room: crmUuid().optional().catch(undefined),
    mentions: z.boolean().optional().catch(undefined),
  }),
  head: () => ({
    meta: [{ title: "Chat — ZeroGrid CRM" }, { name: "robots", content: "noindex" }],
  }),
  component: ChatPage,
});

function ChatPage() {
  const { activeOrg, session, isAdmin } = useWorkspace();
  const { room, mentions } = Route.useSearch();
  return (
    <ChatWorkspace
      key={`${activeOrg.org_id}:${room ?? "general"}:${mentions ?? false}`}
      orgId={activeOrg.org_id}
      userId={session.userId}
      initialRoom={room ?? null}
      initialMentionsOnly={mentions ?? false}
      canManageRooms={isAdmin}
    />
  );
}
