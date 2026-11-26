import { userErrorMessage } from "@/lib/user-error";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  ArrowLeft,
  CheckCircle2,
  ChevronRight,
  Headset,
  LockKeyhole,
  MessageSquare,
  Plus,
  Search,
  Send,
  X,
} from "lucide-react";
import { LoadingSpinner } from "@/components/ui/loading-spinner";
import { cn } from "@/lib/utils";
import { supportOpenEvent } from "@/lib/support-navigation";
import { readSupport, writeSupport } from "@/lib/support.functions";
import {
  getSupportUnread,
  markWorkspaceNotificationsRead,
} from "@/lib/workspace-notifications.functions";
import { countLabel } from "@/lib/count-label";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";

type SupportView = {
  selected: string | null;
  creating: boolean;
  subject: string;
  body: string;
  before: number | undefined;
};

const inboxView: SupportView = {
  selected: null,
  creating: false,
  subject: "",
  body: "",
  before: undefined,
};

export function SupportChat({
  orgId,
  userId,
  panelHost,
}: {
  orgId: string;
  userId: string;
  panelHost: HTMLDivElement | null;
}) {
  const [open, setOpen] = useState(false);
  const [docked, setDocked] = useState(false);
  const [view, setView] = useState(inboxView);
  const fetchUnread = useServerFn(getSupportUnread);
  const unreadQuery = useQuery({
    queryKey: ["workspace-notifications", orgId, userId, "support-unread"],
    queryFn: () => fetchUnread({ data: { orgId } }),
    refetchInterval: 30_000,
    retry: false,
  });
  const unread = unreadQuery.data?.unread ?? 0;
  const launcherLabel = unread
    ? `Support, ${unread} unread ${countLabel(unread, "conversation")}`
    : "Support";
  const updateView = (changes: Partial<SupportView>) =>
    setView((current) => ({ ...current, ...changes }));
  useEffect(() => {
    const viewport = window.matchMedia("(min-width: 1024px)");
    const updatePlacement = () => setDocked(viewport.matches);
    updatePlacement();
    viewport.addEventListener("change", updatePlacement);
    return () => viewport.removeEventListener("change", updatePlacement);
  }, []);
  useEffect(() => {
    const openThread = (event: Event) => {
      const detail = (event as CustomEvent<{ orgId: string; threadId: string }>).detail;
      if (detail.orgId !== orgId) return;
      setView((current) =>
        current.selected === detail.threadId
          ? current
          : { ...inboxView, selected: detail.threadId },
      );
      setOpen(true);
    };
    window.addEventListener(supportOpenEvent, openThread);
    return () => window.removeEventListener(supportOpenEvent, openThread);
  }, [orgId]);
  return (
    <Dialog modal={!docked} open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button
          type="button"
          variant="outline"
          aria-label={launcherLabel}
          title={launcherLabel}
          className="relative size-11 shrink-0 border-primary/15 bg-brand-soft p-0 text-foreground shadow-none hover:bg-brand-soft/75 lg:w-auto lg:px-3"
        >
          <Headset aria-hidden="true" />
          <span className="sr-only lg:not-sr-only">Support</span>
          {unread > 0 && (
            <span
              aria-hidden="true"
              className="absolute -top-1 -right-1 inline-flex h-5 min-w-5 items-center justify-center rounded-full border-2 border-card bg-destructive px-0.5 text-[10px] leading-none font-semibold text-white tabular-nums"
            >
              {unread > 99 ? "99+" : unread}
            </span>
          )}
        </Button>
      </DialogTrigger>
      {panelHost && (
        <DialogPrimitive.Portal container={panelHost}>
          <DialogPrimitive.Content
            onInteractOutside={(event) => event.preventDefault()}
            className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-card text-card-foreground outline-none"
          >
            <DialogHeader className="relative shrink-0 flex-row items-center gap-2.5 space-y-0 border-b bg-muted/30 px-3 py-2.5 pr-14">
              <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-brand-soft text-foreground">
                <Headset className="size-4" aria-hidden="true" />
              </span>
              <div className="space-y-1">
                <DialogTitle>Support</DialogTitle>
                <DialogDescription className="flex items-center gap-1 text-xs">
                  <LockKeyhole className="size-3" aria-hidden="true" /> Private workspace support
                </DialogDescription>
              </div>
              <DialogPrimitive.Close asChild>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="absolute top-2 right-2 border border-border bg-card"
                  aria-label="Close Support"
                >
                  <X aria-hidden="true" />
                </Button>
              </DialogPrimitive.Close>
            </DialogHeader>
            <SupportInbox
              orgId={orgId}
              userId={userId}
              open={open}
              view={view}
              updateView={updateView}
            />
          </DialogPrimitive.Content>
        </DialogPrimitive.Portal>
      )}
    </Dialog>
  );
}

function SupportInbox({
  orgId,
  userId,
  open,
  view,
  updateView,
}: {
  orgId: string;
  userId: string;
  open: boolean;
  view: SupportView;
  updateView: (changes: Partial<SupportView>) => void;
}) {
  const { selected, creating, subject, body, before } = view;
  const read = useServerFn(readSupport);
  const write = useServerFn(writeSupport);
  const markRead = useServerFn(markWorkspaceNotificationsRead);
  const cache = useQueryClient();
  const messageList = useRef<HTMLOListElement>(null);
  const pinnedToLatest = useRef(true);
  const [filter, setFilter] = useState<"all" | "open" | "resolved" | null>(null);
  const [search, setSearch] = useState("");
  const subjectInput = useRef<HTMLInputElement>(null);
  const threadHeading = useRef<HTMLHeadingElement>(null);
  const query = useQuery({
    enabled: open,
    queryKey: ["support", orgId, userId, selected, before],
    queryFn: () =>
      read({
        data: { orgId, ...(selected ? { threadId: selected } : {}), ...(before ? { before } : {}) },
      }),
    refetchInterval: (query) =>
      before || query.state.data?.unavailable ? false : selected ? 5000 : 15000,
    retry: false,
  });
  const mutation = useMutation({
    mutationFn: (action: "create" | "reply" | "resolve" | "reopen") =>
      write({
        data:
          action === "create"
            ? { orgId, action, subject, body }
            : action === "reply"
              ? { orgId, action, threadId: selected!, body }
              : { orgId, action, threadId: selected! },
      }),
    onSuccess: ({ id }) => {
      pinnedToLatest.current = true;
      updateView({ ...inboxView, selected: id });
      void cache.invalidateQueries({ queryKey: ["support", orgId, userId] });
    },
  });
  const { mutate: acknowledgeUpdate } = useMutation({
    mutationFn: ({ id, through }: { id: string; through: string }) =>
      markRead({ data: { orgId, through, item: { kind: "support", id } } }),
    onSuccess: () => {
      void cache.invalidateQueries({ queryKey: ["workspace-notifications", orgId, userId] });
    },
  });
  const data = query.data;
  const thread = data?.threads.find(({ id }) => id === selected);
  const agent = data?.agentIds.includes(userId);
  const sending =
    mutation.isPending && (mutation.variables === "create" || mutation.variables === "reply");
  const activeFilter = filter ?? (agent ? "open" : "all");
  const threads = data?.threads ?? [];
  const needle = search.trim().toLowerCase();
  const visibleThreads = threads.filter((item) => {
    const status = item.resolved_at ? "resolved" : "open";
    return (
      (activeFilter === "all" || status === activeFilter) &&
      (!needle ||
        item.subject.toLowerCase().includes(needle) ||
        (agent && (data?.people[item.requester_id] ?? "").toLowerCase().includes(needle)))
    );
  });
  const lastMessage = data?.messages.at(-1)?.id;
  useLayoutEffect(() => {
    pinnedToLatest.current = true;
  }, [before, selected]);
  useLayoutEffect(() => {
    const list = messageList.current;
    if (list && pinnedToLatest.current) list.scrollTop = before ? 0 : list.scrollHeight;
  }, [before, selected, lastMessage, thread?.resolved_at]);
  useEffect(() => {
    if (creating) subjectInput.current?.focus();
  }, [creating]);
  const threadId = thread?.id;
  const unreadThrough = data?.unreadThrough;
  useEffect(() => {
    if (open && !before && threadId && unreadThrough) {
      acknowledgeUpdate({ id: threadId, through: unreadThrough });
    }
  }, [acknowledgeUpdate, before, open, threadId, unreadThrough]);
  useEffect(() => {
    if (threadId) threadHeading.current?.focus();
  }, [threadId]);
  const back = () => {
    mutation.reset();
    updateView(inboxView);
  };
  if (data?.unavailable)
    return (
      <p className="p-4 text-sm text-muted-foreground">
        Support is unavailable in this workspace. Contact your workspace administrator for help.
      </p>
    );
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {(creating || selected) && (
        <Button
          variant="ghost"
          size="sm"
          className="mx-3 mt-2 min-h-9 shrink-0 self-start"
          disabled={mutation.isPending}
          onClick={back}
        >
          <ArrowLeft aria-hidden="true" /> {agent ? "Support inbox" : "Conversations"}
        </Button>
      )}
      {(query.isPending || query.isError) && !creating && (
        <div role="status" className="px-4 py-3 text-sm text-muted-foreground">
          {query.isError ? (
            <>
              Could not load Support.{" "}
              <button type="button" className="underline" onClick={() => void query.refetch()}>
                Retry
              </button>
            </>
          ) : (
            <span className="flex items-center gap-2">
              <LoadingSpinner /> Loading conversations…
            </span>
          )}
        </div>
      )}
      {!selected && !creating && (
        <>
          {data && (
            <div className="shrink-0 space-y-3 border-b px-3 py-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-semibold">
                  {agent ? "Support inbox" : "Your conversations"}
                </h3>
                <Button
                  size="sm"
                  className="min-h-11"
                  onClick={() => updateView({ creating: true })}
                >
                  <Plus aria-hidden="true" /> New request
                </Button>
              </div>
              {threads.length > 0 && (
                <>
                  <div className="relative">
                    <Search
                      className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
                      aria-hidden="true"
                    />
                    <Input
                      type="search"
                      aria-label="Search support conversations"
                      placeholder={agent ? "Search requests or people" : "Search conversations"}
                      className="min-h-11 pl-9"
                      value={search}
                      onChange={(event) => setSearch(event.target.value)}
                    />
                  </div>
                  <div
                    role="group"
                    aria-label="Conversation status"
                    className="grid grid-cols-3 gap-1 rounded-lg bg-muted/50 p-1"
                  >
                    {(["all", "open", "resolved"] as const).map((option) => (
                      <Button
                        key={option}
                        type="button"
                        size="sm"
                        variant={activeFilter === option ? "outline" : "ghost"}
                        className="min-h-10 px-1.5 capitalize"
                        aria-pressed={activeFilter === option}
                        onClick={() => setFilter(option)}
                      >
                        {option === "all" ? "All" : option === "open" ? "Open" : "Resolved"}
                        <span className="tabular-nums text-muted-foreground">
                          {option === "all"
                            ? threads.length
                            : threads.filter(
                                (item) => Boolean(item.resolved_at) === (option === "resolved"),
                              ).length}
                        </span>
                      </Button>
                    ))}
                  </div>
                </>
              )}
            </div>
          )}
          <ul
            className="min-h-0 flex-1 divide-y overflow-y-auto overscroll-contain"
            aria-label="Support conversations"
          >
            {visibleThreads.map((item) => (
              <li key={item.id}>
                <button
                  type="button"
                  className="flex min-h-14 w-full cursor-pointer items-center gap-2 px-3 py-2 text-left text-sm hover:bg-muted/50 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
                  onClick={() => {
                    pinnedToLatest.current = true;
                    updateView({ selected: item.id });
                  }}
                >
                  <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-muted text-muted-foreground">
                    <MessageSquare className="size-4" aria-hidden="true" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block break-words font-medium">{item.subject}</span>
                    {agent && (
                      <span className="block break-words text-xs text-muted-foreground">
                        {item.requester_id === userId
                          ? "Your request"
                          : (data?.people[item.requester_id] ?? "CRM member")}
                      </span>
                    )}
                  </span>
                  <span
                    className={cn(
                      "shrink-0 rounded-full px-2 py-0.5 text-xs font-medium",
                      item.resolved_at
                        ? "bg-muted text-muted-foreground"
                        : "bg-brand-soft text-primary",
                    )}
                  >
                    {item.resolved_at ? "Resolved" : "Open"}
                  </span>
                  <ChevronRight
                    className="size-4 shrink-0 text-muted-foreground"
                    aria-hidden="true"
                  />
                </button>
              </li>
            ))}
            {data && !visibleThreads.length && (
              <li className="grid justify-items-center gap-2 px-4 py-8 text-center text-sm text-muted-foreground">
                <MessageSquare className="size-6" aria-hidden="true" />
                {!threads.length
                  ? agent
                    ? "No requests in your inbox yet."
                    : "No conversations yet. Start a request when you need help."
                  : needle
                    ? "No conversations match your search."
                    : `No ${activeFilter} conversations.`}
              </li>
            )}
          </ul>
        </>
      )}
      {selected && data && !thread && (
        <p role="status" className="px-4 py-3 text-sm">
          This conversation is no longer available.
        </p>
      )}
      {thread && data && (
        <>
          <div className="shrink-0 space-y-2 border-b px-4 pt-1 pb-2">
            <h3
              ref={threadHeading}
              tabIndex={-1}
              className="break-words text-sm font-semibold focus-visible:outline-none"
            >
              {thread.subject}
            </h3>
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
              {!thread.resolved_at && (
                <span className="rounded-full bg-brand-soft px-2 py-0.5 font-medium text-foreground">
                  Open
                </span>
              )}
              {agent && thread.requester_id !== userId && (
                <span>{data.people[thread.requester_id] ?? "CRM member"}</span>
              )}
              {agent && thread.requester_id !== userId && !thread.resolved_at && (
                <Button
                  size="sm"
                  variant="outline"
                  className="min-h-10"
                  disabled={mutation.isPending}
                  onClick={() => mutation.mutate("resolve")}
                >
                  {mutation.isPending && mutation.variables === "resolve"
                    ? "Resolving…"
                    : "Mark resolved"}
                </Button>
              )}
            </div>
          </div>
          {(data.hasOlder || before) && (
            <div className="flex shrink-0 gap-2 border-b px-3 py-1">
              {data.hasOlder && (
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => {
                    pinnedToLatest.current = true;
                    updateView({ before: data.messages[0]?.id });
                  }}
                >
                  Older messages
                </Button>
              )}
              {before && (
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => {
                    pinnedToLatest.current = true;
                    updateView({ before: undefined });
                  }}
                >
                  Latest messages
                </Button>
              )}
            </div>
          )}
          <ol
            ref={messageList}
            className="min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain bg-muted/20 p-3 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
            aria-label="Conversation messages"
            tabIndex={0}
            onScroll={(event) => {
              const list = event.currentTarget;
              pinnedToLatest.current = list.scrollHeight - list.scrollTop - list.clientHeight < 48;
            }}
          >
            {data.messages.map((message) => (
              <li
                key={message.id}
                className={cn(
                  "w-fit max-w-[90%] rounded-xl border px-3 py-2",
                  message.sender_id === userId
                    ? "ml-auto border-transparent bg-primary text-primary-foreground"
                    : "bg-card",
                )}
              >
                <p className="flex flex-wrap items-center gap-x-2 text-xs font-semibold">
                  {message.sender_id === userId
                    ? "You"
                    : (data.people[message.sender_id ?? ""] ?? "Support")}
                  <time dateTime={message.created_at} className="font-normal opacity-80">
                    {new Date(message.created_at).toLocaleString(undefined, {
                      month: "short",
                      day: "numeric",
                      hour: "numeric",
                      minute: "2-digit",
                    })}
                  </time>
                </p>
                <p className="whitespace-pre-wrap [overflow-wrap:anywhere] text-sm">
                  {message.body}
                </p>
              </li>
            ))}
            {thread.resolved_at && !before && (
              <li className="mt-4 space-y-2 border-t border-border pt-3 text-center">
                <div className="flex items-center justify-center gap-1.5 text-xs font-semibold">
                  <CheckCircle2
                    className="size-4 text-emerald-700 dark:text-emerald-300"
                    aria-hidden="true"
                  />
                  Conversation resolved
                </div>
                {thread.delete_after && (
                  <p className="text-xs text-muted-foreground">
                    Available until {new Date(thread.delete_after).toLocaleString()}
                  </p>
                )}
                {thread.requester_id === userId && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="min-h-10"
                    disabled={mutation.isPending}
                    onClick={() => mutation.mutate("reopen")}
                  >
                    {mutation.isPending && mutation.variables === "reopen"
                      ? "Reopening…"
                      : "Reopen conversation"}
                  </Button>
                )}
              </li>
            )}
          </ol>
        </>
      )}
      {(creating || (thread && !thread.resolved_at && !before)) && (
        <form
          className={cn(
            "space-y-2 px-3 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]",
            creating
              ? "min-h-0 flex-1 overflow-y-auto"
              : "grid shrink-0 grid-cols-[minmax(0,1fr)_auto] items-end gap-2 border-t bg-card",
          )}
          onSubmit={(event) => {
            event.preventDefault();
            if (!mutation.isPending && body.trim() && (!creating || subject.trim()))
              mutation.mutate(creating ? "create" : "reply");
          }}
        >
          {creating && (
            <>
              <h3 className="text-sm font-semibold">New support request</h3>
              <label className="block space-y-1 text-xs font-medium">
                <span>Subject</span>
                <Input
                  ref={subjectInput}
                  placeholder="Summarize the issue"
                  maxLength={120}
                  value={subject}
                  onChange={(event) => updateView({ subject: event.target.value })}
                />
              </label>
            </>
          )}
          <Textarea
            aria-label="Support message"
            placeholder={creating ? "What happened, and where in the CRM?" : "Write a reply"}
            maxLength={4000}
            rows={creating ? 5 : 2}
            className={cn("resize-none", !creating && "min-h-12")}
            value={body}
            onChange={(event) => updateView({ body: event.target.value })}
          />
          <Button
            type="submit"
            className={creating ? "ml-auto flex min-h-11" : "mb-2 min-h-11 min-w-11"}
            size={creating ? "sm" : "icon"}
            aria-label={creating ? undefined : sending ? "Sending reply" : "Send reply"}
            title={creating ? undefined : "Send reply"}
            disabled={mutation.isPending || !body.trim() || (creating && !subject.trim())}
          >
            {sending ? <LoadingSpinner /> : <Send aria-hidden="true" />}
            {creating && (sending ? "Sending…" : "Send request")}
          </Button>
        </form>
      )}
      {mutation.isError && (
        <p role="alert" className="shrink-0 px-3 pb-2 text-sm text-destructive">
          {userErrorMessage(mutation.error, "We couldn’t update the support conversation. Try again.")}
        </p>
      )}
    </div>
  );
}
