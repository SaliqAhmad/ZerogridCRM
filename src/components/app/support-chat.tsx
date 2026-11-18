import { useEffect, useLayoutEffect, useRef, useState } from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  ArrowLeft,
  ChevronRight,
  Headset,
  LockKeyhole,
  MessageSquare,
  Minus,
  Plus,
  Send,
} from "lucide-react";
import { LoadingSpinner } from "@/components/ui/loading-spinner";
import { cn } from "@/lib/utils";
import { supportOpenEvent } from "@/lib/support-navigation";
import { readSupport, writeSupport } from "@/lib/support.functions";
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

export function SupportChat({ orgId, userId }: { orgId: string; userId: string }) {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const [view, setView] = useState(inboxView);
  const updateView = (changes: Partial<SupportView>) =>
    setView((current) => ({ ...current, ...changes }));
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
    <Dialog modal={false} open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button
          ref={trigger}
          type="button"
          variant={open ? "outline" : "default"}
          title={open ? "Minimize Support" : "Open private support"}
          className="fixed right-4 bottom-[max(1rem,env(safe-area-inset-bottom))] z-30 size-11 rounded-full p-0 shadow-md md:w-auto md:px-4"
        >
          {open ? <Minus aria-hidden="true" /> : <Headset aria-hidden="true" />}
          <span className="sr-only md:not-sr-only">Support</span>
        </Button>
      </DialogTrigger>
      <DialogPrimitive.Portal
        container={trigger.current?.closest(".workspace-light") as HTMLElement | null}
      >
        <DialogPrimitive.Content
          onInteractOutside={(event) => event.preventDefault()}
          className={cn(
            "fixed right-4 bottom-[calc(max(1rem,env(safe-area-inset-bottom))+3.5rem)] z-40 flex max-h-[calc(100dvh-9rem)] w-[min(26rem,calc(100vw-2rem))] min-h-0 origin-bottom-right flex-col overflow-hidden rounded-xl border bg-card text-card-foreground shadow-xl sm:max-h-[calc(100dvh-6rem)]",
            "motion-safe:data-[state=open]:animate-in motion-safe:data-[state=open]:fade-in-0 motion-safe:data-[state=open]:slide-in-from-bottom-2 motion-safe:data-[state=closed]:animate-out motion-safe:data-[state=closed]:fade-out-0 motion-safe:data-[state=closed]:slide-out-to-bottom-2 motion-safe:duration-150",
            view.selected || view.creating ? "h-[35rem]" : "h-[23rem]",
          )}
        >
          <DialogHeader className="relative shrink-0 flex-row items-center gap-3 space-y-0 border-b bg-muted/45 px-4 py-3 pr-14">
            <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-primary text-primary-foreground">
              <Headset className="size-5" aria-hidden="true" />
            </span>
            <div className="space-y-1">
              <DialogTitle>Support</DialogTitle>
              <DialogDescription className="flex items-center gap-1.5 text-xs">
                <LockKeyhole className="size-3" aria-hidden="true" /> Private workspace support
              </DialogDescription>
            </div>
            <DialogPrimitive.Close asChild>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="absolute top-2 right-2"
                aria-label="Minimize Support"
              >
                <Minus aria-hidden="true" />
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
  const cache = useQueryClient();
  const messageList = useRef<HTMLOListElement>(null);
  const pinnedToLatest = useRef(true);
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
  const data = query.data;
  const thread = data?.threads.find(({ id }) => id === selected);
  const agent = data?.agentIds.includes(userId);
  const lastMessage = data?.messages.at(-1)?.id;
  useLayoutEffect(() => {
    pinnedToLatest.current = true;
  }, [before, selected]);
  useLayoutEffect(() => {
    const list = messageList.current;
    if (list && pinnedToLatest.current) list.scrollTop = before ? 0 : list.scrollHeight;
  }, [before, selected, lastMessage]);
  const back = () => {
    mutation.reset();
    updateView(inboxView);
  };
  if (data?.unavailable)
    return (
      <p className="p-4 text-sm text-muted-foreground">
        Support is unavailable until migration 0033 is applied.
      </p>
    );
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto overscroll-contain p-4">
      {(creating || selected) && (
        <Button
          variant="ghost"
          size="sm"
          className="self-start"
          disabled={mutation.isPending}
          onClick={back}
        >
          <ArrowLeft aria-hidden="true" /> Conversations
        </Button>
      )}
      {(query.isPending || query.isError) && !creating && (
        <div role="status" className="text-sm text-muted-foreground">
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
          <div className="flex items-center justify-between gap-2">
            <h3 className="font-medium">{agent ? "Support inbox" : "Your conversations"}</h3>
            <Button size="sm" disabled={!data} onClick={() => updateView({ creating: true })}>
              <Plus aria-hidden="true" /> New conversation
            </Button>
          </div>
          <ul className="space-y-2">
            {(data?.threads ?? []).map((item) => (
              <li key={item.id}>
                <button
                  type="button"
                  className="flex w-full items-center gap-3 rounded-xl border p-3 text-left text-sm hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring"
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
                    <span className="block text-xs text-muted-foreground">
                      {agent ? (data?.people[item.requester_id] ?? "CRM member") : null}
                    </span>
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
            {data && !data.threads.length && (
              <li className="grid justify-items-center gap-2 rounded-xl border border-dashed py-8 text-sm text-muted-foreground">
                <MessageSquare className="size-6" aria-hidden="true" /> No support conversations
                yet.
              </li>
            )}
          </ul>
        </>
      )}
      {selected && data && !thread && (
        <p role="status" className="text-sm">
          This conversation is no longer available.
        </p>
      )}
      {thread && data && (
        <>
          <h3 className="break-words font-semibold">{thread.subject}</h3>
          {thread.delete_after && (
            <p className="text-xs text-muted-foreground">
              Resolved · Deletes {new Date(thread.delete_after).toLocaleString()}.
            </p>
          )}
          <div className="flex gap-2">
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
          <ol
            ref={messageList}
            className="min-h-24 flex-1 space-y-3 overflow-y-auto rounded-xl bg-muted/45 p-3"
            aria-label="Conversation messages"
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
          </ol>
          {agent && thread.requester_id !== userId && !thread.resolved_at && (
            <Button
              size="sm"
              variant="outline"
              disabled={mutation.isPending}
              onClick={() => mutation.mutate("resolve")}
            >
              Mark resolved
            </Button>
          )}
          {thread.requester_id === userId && thread.resolved_at && (
            <Button
              size="sm"
              variant="outline"
              disabled={mutation.isPending}
              onClick={() => mutation.mutate("reopen")}
            >
              Reopen conversation
            </Button>
          )}
        </>
      )}
      {(creating || (thread && !thread.resolved_at && !before)) && (
        <form
          className="space-y-2 border-t pt-3"
          onSubmit={(event) => {
            event.preventDefault();
            if (!mutation.isPending && body.trim() && (!creating || subject.trim()))
              mutation.mutate(creating ? "create" : "reply");
          }}
        >
          {creating && (
            <Input
              aria-label="Subject"
              placeholder="Subject"
              maxLength={120}
              value={subject}
              onChange={(event) => updateView({ subject: event.target.value })}
            />
          )}
          <Textarea
            aria-label="Support message"
            placeholder={creating ? "What do you need help with?" : "Write a reply"}
            maxLength={4000}
            rows={3}
            value={body}
            onChange={(event) => updateView({ body: event.target.value })}
          />
          <Button
            className="ml-auto flex"
            size="sm"
            disabled={mutation.isPending || !body.trim() || (creating && !subject.trim())}
          >
            {mutation.isPending ? <LoadingSpinner /> : <Send aria-hidden="true" />}
            {mutation.isPending ? "Sending…" : "Send message"}
          </Button>
        </form>
      )}
      {mutation.isError && (
        <p role="alert" className="text-sm text-destructive">
          {mutation.error.message}
        </p>
      )}
    </div>
  );
}
