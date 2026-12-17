import { CRM_ZONE } from "@/lib/crm-time";
import { userErrorMessage } from "@/lib/user-error";
import { LoadingSpinner } from "@/components/ui/loading-spinner";
import { useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  ArrowLeft,
  ArrowRight,
  AtSign,
  Bell,
  BellOff,
  CheckCheck,
  ClipboardCheck,
  Headset,
  UserRoundPlus,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { openSupportConversation } from "@/lib/support-navigation";
import {
  listWorkspaceNotifications,
  markWorkspaceNotificationsRead,
  NOTIFICATION_PAGE_SIZE,
  type WorkspaceNotification,
} from "@/lib/workspace-notifications.functions";
import { cn } from "@/lib/utils";

const notificationTypes = {
  task: { label: "Task", Icon: ClipboardCheck },
  lead: { label: "Assignment", Icon: UserRoundPlus },
  mention: { label: "Chat", Icon: AtSign },
  support: { label: "Support", Icon: Headset },
} satisfies Record<WorkspaceNotification["kind"], { label: string; Icon: typeof Bell }>;

const timestamp = new Intl.DateTimeFormat("en-US", {
  timeZone: CRM_ZONE,
  month: "short",
  day: "numeric",
  hour: "numeric",
  minute: "2-digit",
});

export function WorkspaceNotifications({
  orgId,
  userId,
  canViewLeads,
}: {
  orgId: string;
  userId: string;
  canViewLeads: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [page, setPage] = useState(1);
  const [unreadOnly, setUnreadOnly] = useState(false);
  const list = useServerFn(listWorkspaceNotifications);
  const mark = useServerFn(markWorkspaceNotificationsRead);
  const navigate = useNavigate();
  const client = useQueryClient();
  const key = ["workspace-notifications", orgId, userId];
  const query = useQuery({
    queryKey: [...key, page, unreadOnly],
    queryFn: () => list({ data: { orgId, page, unreadOnly } }),
    placeholderData: (previous, previousQuery) =>
      previousQuery?.queryKey[1] === orgId && previousQuery.queryKey[2] === userId
        ? previous
        : undefined,
    refetchInterval: 30_000,
    retry: false,
  });
  const read = useMutation({
    mutationFn: ({
      through,
      item,
    }: {
      through: string;
      item?: { kind: WorkspaceNotification["kind"]; id: string };
    }) => mark({ data: { orgId, through, ...(item ? { item } : {}) } }),
    onSuccess: (_, input) => {
      if (!input.item && unreadOnly) setPage(1);
      void client.invalidateQueries({ queryKey: key });
      void client.invalidateQueries({ queryKey: ["tasks", orgId] });
      void client.invalidateQueries({ queryKey: ["task-count", orgId] });
      void client.invalidateQueries({ queryKey: ["lead-tasks", orgId] });
    },
  });
  const unread = query.data?.unread ?? 0;
  const data = query.isPlaceholderData ? undefined : query.data;
  const through = data?.through;
  const pageCount = Math.max(1, Math.ceil((data?.total ?? 0) / NOTIFICATION_PAGE_SIZE));
  function openItem(item: WorkspaceNotification) {
    if (!item.read_at)
      read.mutate({
        through: item.occurred_at,
        item: { kind: item.kind, id: item.target_id },
      });
    setOpen(false);
    if (item.kind === "support") openSupportConversation(orgId, item.target_id);
    else if (item.kind === "mention")
      void navigate({
        to: "/chat",
        search: { ...(item.room_id ? { room: item.room_id } : {}), mentions: true },
      });
    else if (item.kind === "task" && (!canViewLeads || !item.lead_id))
      void navigate({ to: "/tasks", hash: `task-${item.target_id}` });
    else if (item.lead_id)
      void navigate({
        to: "/leads/$leadId",
        params: { leadId: item.lead_id },
        ...(item.kind === "task" ? { hash: `task-${item.target_id}` } : {}),
      });
  }
  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) {
          setPage(1);
          if (page === 1) void query.refetch();
        }
      }}
    >
      <PopoverTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          className="relative shrink-0"
          aria-label={unread ? `Notifications, ${unread} unread` : "Notifications"}
        >
          <Bell />
          {unread > 0 && (
            <span
              aria-hidden="true"
              className="absolute -right-0.5 -top-0.5 min-w-4 rounded-full bg-primary px-1 text-[10px] font-semibold text-primary-foreground"
            >
              {unread > 99 ? "99+" : unread}
            </span>
          )}
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="end"
        aria-label="Notifications"
        className="flex w-[min(25rem,calc(100vw-1.5rem))] flex-col overflow-hidden rounded-xl p-0"
      >
        <div className="shrink-0 border-b bg-muted/30 px-4 py-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="font-semibold">Notifications</h2>
              <p className="text-xs text-muted-foreground">
                {data ? (unread ? `${unread} unread` : "All caught up") : "Workspace updates"}
              </p>
            </div>
            <Button
              size="sm"
              variant="ghost"
              disabled={read.isPending || !unread || !through}
              onClick={() => {
                if (through) read.mutate({ through });
              }}
            >
              <CheckCheck aria-hidden="true" />
              {read.isPending && !read.variables?.item ? "Marking…" : "Mark all read"}
            </Button>
          </div>
          <div className="mt-3 flex gap-1" role="group" aria-label="Filter notifications">
            {[
              { label: "All", unread: false },
              { label: "Unread", unread: true },
            ].map((filter) => (
              <Button
                key={filter.label}
                variant={unreadOnly === filter.unread ? "secondary" : "ghost"}
                size="sm"
                aria-pressed={unreadOnly === filter.unread}
                onClick={() => {
                  setUnreadOnly(filter.unread);
                  setPage(1);
                }}
              >
                {filter.label}
              </Button>
            ))}
          </div>
        </div>
        {(query.isPending || query.isPlaceholderData) && (
          <p role="status" className="flex items-center gap-2 p-4 text-sm text-muted-foreground">
            <LoadingSpinner /> Loading notifications…
          </p>
        )}
        {query.isError && (
          <div className="space-y-2 p-4">
            <p role="alert" className="text-sm">
              {userErrorMessage(query.error, "We couldn’t load notifications. Try again.")}
            </p>
            <Button size="sm" variant="outline" onClick={() => void query.refetch()}>
              Retry
            </Button>
          </div>
        )}
        {read.isError && (
          <p role="alert" className="px-4 pt-2 text-sm text-destructive">
            {userErrorMessage(read.error, "We couldn’t mark the notification as read. Try again.")}
          </p>
        )}
        {data?.unavailable && (
          <p className="p-4 text-sm text-muted-foreground">
            Apply migration 0020 to enable the notification inbox.
          </p>
        )}
        {data && !data.unavailable && data.notifications.length === 0 && (
          <div className="grid justify-items-center gap-2 px-4 py-8 text-center text-sm text-muted-foreground">
            <BellOff className="size-5" aria-hidden="true" />
            {page > 1
              ? "No notifications on this page."
              : unreadOnly
                ? "No unread notifications."
                : "No notifications yet."}
          </div>
        )}
        <ul className="min-h-0 max-h-[min(55dvh,28rem)] divide-y overflow-y-auto overscroll-contain">
          {data?.notifications.map((item) => {
            const { label, Icon } = notificationTypes[item.kind];
            return (
              <li key={`${item.kind}:${item.target_id}`}>
                <button
                  type="button"
                  onClick={() => openItem(item)}
                  className={cn(
                    "flex w-full items-start gap-3 px-4 py-3 text-left hover:bg-muted focus-visible:bg-muted",
                    !item.read_at && "bg-brand-soft/35",
                  )}
                >
                  <span className="relative grid size-9 shrink-0 place-items-center rounded-lg border bg-card text-muted-foreground">
                    <Icon className="size-4" aria-hidden="true" />
                    {!item.read_at && (
                      <span
                        aria-hidden="true"
                        className="absolute -top-0.5 -right-0.5 size-2.5 rounded-full bg-primary ring-2 ring-card"
                      />
                    )}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
                      <span>{label}</span>
                      <time dateTime={item.occurred_at}>
                        {timestamp.format(new Date(item.occurred_at))}
                      </time>
                    </span>
                    <span
                      className={cn(
                        "mt-0.5 block text-sm [overflow-wrap:anywhere]",
                        !item.read_at && "font-semibold",
                      )}
                    >
                      {item.title}
                      <span className="sr-only">{item.read_at ? "" : ", unread"}</span>
                    </span>
                    <span className="block text-xs text-muted-foreground [overflow-wrap:anywhere]">
                      {item.detail}
                    </span>
                  </span>
                  <ArrowRight
                    aria-hidden="true"
                    className="mt-1 size-4 shrink-0 text-muted-foreground"
                  />
                </button>
              </li>
            );
          })}
        </ul>
        {(page > 1 || pageCount > 1) && (
          <div className="flex shrink-0 items-center justify-between gap-1 border-t px-3 py-2">
            <Button
              size="sm"
              variant="ghost"
              disabled={page <= 1}
              onClick={() => setPage(page - 1)}
            >
              <ArrowLeft aria-hidden="true" /> Previous
            </Button>
            <span className="text-xs text-muted-foreground">
              {data ? `Page ${page} of ${pageCount}` : `Page ${page}`}
            </span>
            <Button
              size="sm"
              variant="ghost"
              disabled={!data || page >= pageCount}
              onClick={() => setPage(page + 1)}
            >
              Next <ArrowRight aria-hidden="true" />
            </Button>
          </div>
        )}
      </PopoverContent>
    </Popover>
  );
}
