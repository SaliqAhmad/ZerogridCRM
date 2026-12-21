import { CRM_ZONE } from "@/lib/crm-time";
import { userErrorMessage } from "@/lib/user-error";
import { LoadingSpinner } from "@/components/ui/loading-spinner";
import { useState, useSyncExternalStore } from "react";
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
  ChevronRight,
  ClipboardCheck,
  Headset,
  UserRoundPlus,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Popover, PopoverClose, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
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

const phoneQuery = "(width < 40rem)";
function subscribeToPhone(callback: () => void) {
  const media = window.matchMedia(phoneQuery);
  media.addEventListener("change", callback);
  return () => media.removeEventListener("change", callback);
}
const isPhone = () => window.matchMedia(phoneQuery).matches;
const serverIsPhone = () => false;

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
  const phone = useSyncExternalStore(subscribeToPhone, isPhone, serverIsPhone);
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
  const markingAll = read.isPending && !read.variables?.item;
  const markAll = () => {
    if (through) read.mutate({ through });
  };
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
        {...(phone ? { collisionPadding: 12, sideOffset: 8 } : {})}
        aria-label="Notifications"
        className="flex w-[min(25rem,calc(100vw-1.5rem))] flex-col overflow-hidden rounded-xl p-0 max-sm:w-[calc(100vw-1.5rem)] max-sm:max-h-[min(76dvh,var(--radix-popover-content-available-height))] max-sm:rounded-2xl max-sm:motion-reduce:animate-none"
      >
        <div className="shrink-0 border-b bg-muted/30 px-4 py-3 max-sm:bg-popover max-sm:px-3 max-sm:pt-2 max-sm:pb-2.5">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="font-semibold max-sm:text-lg max-sm:tracking-tight">Notifications</h2>
              <p className="text-xs text-muted-foreground">
                {data ? (unread ? `${unread} unread` : "All caught up") : "Workspace updates"}
              </p>
            </div>
            <Button
              size="sm"
              variant="ghost"
              disabled={read.isPending || !unread || !through}
              className="max-sm:hidden"
              onClick={markAll}
            >
              <CheckCheck aria-hidden="true" />
              {read.isPending && !read.variables?.item ? "Marking…" : "Mark all read"}
            </Button>
            <PopoverClose asChild>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label="Close notifications"
                className="size-11 shrink-0 text-muted-foreground sm:hidden"
              >
                <X aria-hidden="true" />
              </Button>
            </PopoverClose>
          </div>
          <div className="contents max-sm:mt-2.5 max-sm:flex max-sm:flex-wrap max-sm:items-center max-sm:justify-between max-sm:gap-1">
            <div
              className="mt-3 flex gap-1 max-sm:mt-0 max-sm:gap-0.5 max-sm:rounded-xl max-sm:bg-muted max-sm:p-0.5"
              role="group"
              aria-label="Filter notifications"
            >
              {[
                { label: "All", unread: false },
                { label: "Unread", unread: true },
              ].map((filter) => (
                <Button
                  key={filter.label}
                  variant={unreadOnly === filter.unread ? "secondary" : "ghost"}
                  size="sm"
                  aria-pressed={unreadOnly === filter.unread}
                  className="max-sm:min-h-11 max-sm:rounded-[10px] max-sm:px-3 max-sm:text-xs max-sm:shadow-none max-sm:aria-pressed:bg-card max-sm:aria-pressed:font-semibold max-sm:aria-pressed:text-foreground max-sm:aria-pressed:ring-1 max-sm:aria-pressed:ring-inset max-sm:aria-pressed:ring-border"
                  onClick={() => {
                    setUnreadOnly(filter.unread);
                    setPage(1);
                  }}
                >
                  {filter.label}
                </Button>
              ))}
            </div>
            {unread > 0 && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="min-h-11 gap-1 px-2 text-xs text-primary sm:hidden"
                disabled={read.isPending || !through}
                onClick={markAll}
              >
                <CheckCheck aria-hidden="true" />
                {markingAll ? "Marking..." : "Mark all read"}
              </Button>
            )}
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
          <div className="grid justify-items-center gap-2 px-4 py-8 text-center text-sm text-muted-foreground max-sm:py-7">
            <BellOff className="size-5" aria-hidden="true" />
            {page > 1
              ? "No notifications on this page."
              : unreadOnly
                ? "No unread notifications."
                : "No notifications yet."}
          </div>
        )}
        <ul className="min-h-0 max-h-[min(55dvh,28rem)] divide-y overflow-y-auto overscroll-contain max-sm:max-h-none">
          {data?.notifications.map((item) => {
            const { label, Icon } = notificationTypes[item.kind];
            return (
              <li key={`${item.kind}:${item.target_id}`}>
                <button
                  type="button"
                  onClick={() => openItem(item)}
                  className={cn(
                    "flex w-full items-start gap-3 px-4 py-3 text-left hover:bg-muted focus-visible:bg-muted max-sm:min-h-12 max-sm:items-center max-sm:gap-2 max-sm:px-3 max-sm:py-1.5 max-sm:focus-visible:-outline-offset-2",
                    !item.read_at && "bg-brand-soft/35",
                  )}
                >
                  <span className="relative grid size-9 shrink-0 place-items-center rounded-lg border bg-card text-muted-foreground max-sm:size-7 max-sm:border-0 max-sm:bg-muted">
                    <Icon className="size-4" aria-hidden="true" />
                    {!item.read_at && (
                      <span
                        aria-hidden="true"
                        className="absolute -top-0.5 -right-0.5 size-2.5 rounded-full bg-primary ring-2 ring-card"
                      />
                    )}
                  </span>
                  <span className="min-w-0 flex-1 max-sm:grid max-sm:grid-cols-[minmax(0,1fr)_auto] max-sm:items-start max-sm:gap-x-2 max-sm:gap-y-0.5">
                    <span className="flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground max-sm:col-start-2 max-sm:row-start-2 max-sm:text-[11px] max-sm:whitespace-nowrap">
                      <span className="max-sm:sr-only">{label}</span>
                      <time dateTime={item.occurred_at}>
                        {timestamp.format(new Date(item.occurred_at))}
                      </time>
                    </span>
                    <span
                      className={cn(
                        "mt-0.5 block text-sm [overflow-wrap:anywhere] max-sm:col-span-2 max-sm:row-start-1 max-sm:mt-0 max-sm:leading-snug max-sm:font-medium",
                        !item.read_at && "font-semibold max-sm:font-semibold",
                      )}
                    >
                      {item.title}
                      <span className="sr-only">{item.read_at ? "" : ", unread"}</span>
                    </span>
                    <span className="block text-xs text-muted-foreground [overflow-wrap:anywhere] max-sm:col-start-1 max-sm:row-start-2">
                      {item.detail}
                    </span>
                  </span>
                  <ArrowRight
                    aria-hidden="true"
                    className="mt-1 size-4 shrink-0 text-muted-foreground max-sm:hidden"
                  />
                  <ChevronRight
                    aria-hidden="true"
                    className="size-3.5 shrink-0 text-muted-foreground sm:hidden"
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
