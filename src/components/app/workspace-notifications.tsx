import { LoadingSpinner } from "@/components/ui/loading-spinner";
import { useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Bell } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { openSupportConversation } from "@/lib/support-navigation";
import {
  listWorkspaceNotifications,
  markWorkspaceNotificationsRead,
  type WorkspaceNotification,
} from "@/lib/workspace-notifications.functions";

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
  const list = useServerFn(listWorkspaceNotifications);
  const mark = useServerFn(markWorkspaceNotificationsRead);
  const navigate = useNavigate();
  const client = useQueryClient();
  const key = ["workspace-notifications", orgId, userId];
  const query = useQuery({
    queryKey: [...key, page],
    queryFn: () => list({ data: { orgId, page } }),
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
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: key });
      void client.invalidateQueries({ queryKey: ["tasks", orgId] });
      void client.invalidateQueries({ queryKey: ["task-count", orgId] });
      void client.invalidateQueries({ queryKey: ["lead-tasks", orgId] });
    },
  });
  const unread = query.data?.unread ?? 0;
  const through = query.data?.through;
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
    else if (item.kind === "task" && !canViewLeads)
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
      <PopoverContent align="end" className="w-[min(24rem,calc(100vw-1.5rem))] p-0">
        <div className="flex items-center justify-between gap-2 border-b px-4 py-3">
          <h2 className="text-sm font-semibold">Notifications</h2>
          {unread > 0 && through && (
            <Button
              size="sm"
              variant="ghost"
              disabled={read.isPending}
              onClick={() => read.mutate({ through })}
            >
              Mark all read
            </Button>
          )}
        </div>
        {query.isPending && (
          <p role="status" className="flex items-center gap-2 p-4 text-sm text-muted-foreground">
            <LoadingSpinner /> Loading notifications…
          </p>
        )}
        {query.isError && (
          <div className="space-y-2 p-4">
            <p role="alert" className="text-sm">
              {query.error.message}
            </p>
            <Button size="sm" variant="outline" onClick={() => void query.refetch()}>
              Retry
            </Button>
          </div>
        )}
        {read.isError && (
          <p role="alert" className="px-4 pt-2 text-sm text-destructive">
            {read.error.message}
          </p>
        )}
        {query.data?.unavailable && (
          <p className="p-4 text-sm text-muted-foreground">
            Apply migration 0020 to enable the notification inbox.
          </p>
        )}
        {query.data && !query.data.unavailable && query.data.notifications.length === 0 && (
          <p className="p-4 text-sm text-muted-foreground">No notifications yet.</p>
        )}
        <ul className="max-h-[min(60dvh,28rem)] divide-y overflow-y-auto">
          {query.data?.notifications.map((item) => (
            <li key={`${item.kind}:${item.target_id}`}>
              <button
                type="button"
                onClick={() => openItem(item)}
                className="flex w-full items-start gap-2 px-4 py-3 text-left hover:bg-muted focus-visible:bg-muted"
              >
                <span
                  aria-hidden="true"
                  className={`mt-1.5 size-2 shrink-0 rounded-full ${item.read_at ? "" : "bg-primary"}`}
                />
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-medium">
                    {item.title}
                    <span className="sr-only">{item.read_at ? "" : ", unread"}</span>
                  </span>
                  <span className="block truncate text-xs text-muted-foreground">
                    {item.detail}
                  </span>
                </span>
                <time
                  className="shrink-0 text-xs text-muted-foreground"
                  dateTime={item.occurred_at}
                >
                  {new Date(item.occurred_at).toLocaleDateString()}
                </time>
              </button>
            </li>
          ))}
        </ul>
        {(page > 1 || (query.data?.total ?? 0) > 30) && (
          <div className="flex justify-between border-t px-3 py-2">
            <Button
              size="sm"
              variant="ghost"
              disabled={page <= 1}
              onClick={() => setPage(page - 1)}
            >
              Previous
            </Button>
            <Button
              size="sm"
              variant="ghost"
              disabled={page * 30 >= (query.data?.total ?? 0)}
              onClick={() => setPage(page + 1)}
            >
              Next
            </Button>
          </div>
        )}
      </PopoverContent>
    </Popover>
  );
}
