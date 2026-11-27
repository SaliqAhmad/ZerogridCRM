import { userErrorMessage } from "@/lib/user-error";
import { groupChatMessage } from "@/lib/chat-layout";
import { ProfileAvatar } from "@/components/app/profile-avatar";
import {
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
} from "react";
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  ArrowDown,
  AtSign,
  Check,
  Hash,
  MessagesSquare,
  Pencil,
  Plus,
  Send,
  Trash2,
  X,
} from "lucide-react";
import {
  createChatRoom,
  deleteChatMessage,
  editChatMessage,
  listChatMessages,
  loadChatWorkspace,
  manageChatRoom,
  sendChatMessage,
  type ChatMessage,
  type ChatPerson,
} from "@/lib/chat.functions";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { CircularLoader, EmptyState } from "@/components/app/workspace";
import { LoadingSpinner } from "@/components/ui/loading-spinner";

const dateLabel = new Intl.DateTimeFormat(undefined, { dateStyle: "medium" });
const timeLabel = new Intl.DateTimeFormat(undefined, { timeStyle: "short" });

export function ChatWorkspace({
  orgId,
  userId,
  initialRoom = null,
  initialMentionsOnly = false,
  canManageRooms = false,
}: {
  orgId: string;
  userId: string;
  initialRoom?: string | null;
  initialMentionsOnly?: boolean;
  canManageRooms?: boolean;
}) {
  const loadWorkspace = useServerFn(loadChatWorkspace);
  const createRoom = useServerFn(createChatRoom);
  const manageRoom = useServerFn(manageChatRoom);
  const queryClient = useQueryClient();
  const [selectedRoom, setSelectedRoom] = useState<string | null>(initialRoom);
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");
  const [roomAction, setRoomAction] = useState<"rename" | "remove" | null>(null);
  const [rename, setRename] = useState("");
  const key = ["chat-workspace", orgId, userId];
  const workspace = useQuery({
    queryKey: key,
    queryFn: () => loadWorkspace({ data: { orgId } }),
    refetchInterval: 30_000,
  });
  const creation = useMutation({
    mutationFn: () => createRoom({ data: { orgId, name } }),
    onSuccess: (room) => {
      queryClient.setQueryData<typeof workspace.data>(
        key,
        (data) =>
          data && { ...data, rooms: [...data.rooms.filter((item) => item.id !== room.id), room] },
      );
      setSelectedRoom(room.id);
      setAdding(false);
      setName("");
      void queryClient.invalidateQueries({ queryKey: key });
    },
  });
  const rooms = workspace.data?.rooms ?? [];
  const activeRoom = rooms.find((room) => room.id === selectedRoom);
  const roomId = activeRoom?.id ?? null;
  const roomName = activeRoom?.name ?? "General";
  const roomMutation = useMutation({
    mutationFn: ({ id, name }: { id: string; name: string | null }) =>
      manageRoom({ data: { orgId, roomId: id, name } }),
    onSuccess: (_, input) => {
      if (input.name === null) setSelectedRoom(null);
      setRoomAction(null);
      void queryClient.invalidateQueries({ queryKey: key });
    },
  });

  if (workspace.isPending) return <CircularLoader message="Loading workspace chat…" />;
  if (workspace.isError && !workspace.data) {
    return (
      <div className="p-4 md:p-8">
        <EmptyState
          title="Could not open workspace chat"
          description={userErrorMessage(workspace.error, "We couldn’t load workspace chat. Try again.")}
          action={
            <Button variant="outline" onClick={() => void workspace.refetch()}>
              Retry
            </Button>
          }
        />
      </div>
    );
  }
  if (workspace.data.unavailable) {
    return (
      <div className="p-4 md:p-8">
        <EmptyState
          title="Chat isn’t set up yet"
          description="Run migration 0011_workspace_chat.sql in the Supabase SQL Editor, then try again."
          action={
            <Button variant="outline" onClick={() => void workspace.refetch()}>
              Check again
            </Button>
          }
        />
      </div>
    );
  }

  const channels = [{ id: null, name: "General" }, ...rooms];
  const reservedRoomName = ["general", "support"].includes(name.trim().toLowerCase());
  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden md:flex-row">
      <aside className="shrink-0 border-b border-border bg-card px-3 py-2 md:w-56 md:overflow-y-auto md:border-r md:border-b-0 md:px-4 md:py-5">
        <div className="flex items-center gap-2">
          <h1 className="hidden flex-1 items-center gap-2 text-sm font-semibold md:flex">
            <MessagesSquare className="size-4" /> Chat
          </h1>
          <select
            aria-label="Chat room"
            value={roomId ?? ""}
            onChange={(e) => setSelectedRoom(e.target.value || null)}
            className="min-w-0 flex-1 rounded-md border border-border bg-background px-2 py-2 text-sm md:hidden"
          >
            {channels.map((room) => (
              <option key={room.id ?? "general"} value={room.id ?? ""}>
                {room.name.toLowerCase() === "support" ? "Support (shared)" : room.name}
              </option>
            ))}
          </select>
          <Button
            size="icon"
            variant="ghost"
            aria-label={adding ? "Close new room form" : "New chat room"}
            aria-expanded={adding}
            onClick={() => {
              setAdding(!adding);
              creation.reset();
            }}
          >
            {adding ? <X /> : <Plus />}
          </Button>
        </div>
        {adding && (
          <form
            className="mt-2 space-y-2"
            onSubmit={(event) => {
              event.preventDefault();
              if (name.trim() && !reservedRoomName && !creation.isPending) creation.mutate();
            }}
          >
            <Input
              aria-label="Room name"
              placeholder="Room name"
              value={name}
              maxLength={60}
              onChange={(event) => setName(event.target.value)}
              autoFocus
            />
            <Button size="sm" disabled={!name.trim() || reservedRoomName || creation.isPending}>
              Create room
            </Button>
            {reservedRoomName && (
              <p className="text-sm text-muted-foreground">General and Support are reserved.</p>
            )}
            {creation.error && (
              <p className="text-sm text-destructive" role="alert">
                {userErrorMessage(creation.error, "We couldn’t create the chat. Try again.")}
              </p>
            )}
          </form>
        )}
        <nav aria-label="Chat rooms" className="mt-5 hidden space-y-1 md:block">
          {channels.map((room) => (
            <button
              type="button"
              key={room.id ?? "general"}
              aria-current={room.id === roomId ? "true" : undefined}
              className={cn(
                "flex min-h-10 w-full items-center gap-2 rounded-lg border border-transparent px-2.5 py-2 text-left text-sm hover:bg-muted",
                room.id === roomId && "border-primary/15 bg-brand-soft font-semibold text-primary",
              )}
              onClick={() => setSelectedRoom(room.id)}
            >
              <Hash className="size-4 shrink-0 text-muted-foreground" />
              <span className="truncate">
                {room.name.toLowerCase() === "support" ? "Support (shared)" : room.name}
              </span>
            </button>
          ))}
        </nav>
        {canManageRooms &&
          activeRoom &&
          !["general", "support"].includes(activeRoom.name.toLowerCase()) && (
            <div className="mt-2 flex flex-wrap gap-1">
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  roomMutation.reset();
                  setRename(activeRoom.name);
                  setRoomAction("rename");
                }}
              >
                Rename channel
              </Button>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  roomMutation.reset();
                  setRoomAction("remove");
                }}
              >
                Delete channel
              </Button>
            </div>
          )}
        <AlertDialog
          open={Boolean(roomAction && activeRoom)}
          onOpenChange={(open) => {
            if (!open && !roomMutation.isPending) setRoomAction(null);
          }}
        >
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>
                {roomAction === "rename" ? "Rename channel" : "Delete channel?"}
              </AlertDialogTitle>
              <AlertDialogDescription>
                {roomAction === "rename"
                  ? "Choose a new name for this channel."
                  : "The channel will be removed from chat. Its message history will be retained."}
              </AlertDialogDescription>
            </AlertDialogHeader>
            {roomAction === "rename" && (
              <Input
                aria-label="New channel name"
                maxLength={60}
                value={rename}
                onChange={(e) => setRename(e.target.value)}
              />
            )}
            {roomMutation.isError && (
              <p role="alert" className="text-sm text-destructive">
                {userErrorMessage(roomMutation.error, "We couldn’t update the chat. Try again.")}
              </p>
            )}
            <AlertDialogFooter>
              <AlertDialogCancel disabled={roomMutation.isPending}>Cancel</AlertDialogCancel>
              <AlertDialogAction
                disabled={roomMutation.isPending || (roomAction === "rename" && !rename.trim())}
                onClick={(event) => {
                  event.preventDefault();
                  if (activeRoom)
                    roomMutation.mutate({
                      id: activeRoom.id,
                      name: roomAction === "rename" ? rename : null,
                    });
                }}
              >
                {roomMutation.isPending
                  ? "Saving…"
                  : roomAction === "rename"
                    ? "Save name"
                    : "Delete channel"}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </aside>
      <Conversation
        key={roomId ?? "general"}
        initialMentionsOnly={initialMentionsOnly && roomId === initialRoom}
        {...{ orgId, userId, roomId, roomName }}
        people={workspace.data.people}
      />
    </div>
  );
}

function Conversation({
  orgId,
  userId,
  roomId,
  roomName,
  people,
  initialMentionsOnly,
}: {
  orgId: string;
  userId: string;
  roomId: string | null;
  roomName: string;
  people: ChatPerson[];
  initialMentionsOnly: boolean;
}) {
  const listMessages = useServerFn(listChatMessages);
  const deleteMessage = useServerFn(deleteChatMessage);
  const queryClient = useQueryClient();
  const roomQuery = ["chat-messages", orgId, userId, roomId];
  const [mentionsOnly, setMentionsOnly] = useState(initialMentionsOnly);
  const historyKey = [...roomQuery, mentionsOnly];
  const [editing, setEditing] = useState<ChatMessage | null>(null);
  const [deleting, setDeleting] = useState<ChatMessage | null>(null);
  const lastAction = useRef<HTMLButtonElement | null>(null);
  const deletion = useMutation({
    mutationFn: (messageId: number) => deleteMessage({ data: { orgId, roomId, messageId } }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: roomQuery });
      setDeleting(null);
    },
  });
  const history = useInfiniteQuery({
    queryKey: historyKey,
    queryFn: ({ pageParam }) =>
      listMessages({ data: { orgId, roomId, mentionsOnly, before: pageParam } }),
    initialPageParam: null as number | null,
    getNextPageParam: (page) => page.nextBefore ?? undefined,
    // A history read should not refetch every page on each polling tick.
    refetchInterval: (query) =>
      query.state.data?.pages[0]?.unavailable || (query.state.data?.pages.length ?? 0) > 1
        ? false
        : 5_000,
    refetchOnWindowFocus: (query) => (query.state.data?.pages.length ?? 0) <= 1,
    refetchOnReconnect: (query) => (query.state.data?.pages.length ?? 0) <= 1,
    refetchOnMount: (query) => (query.state.data?.pages.length ?? 0) <= 1,
  });
  const messages = history.data?.pages.flatMap((page) => page.messages).reverse() ?? [];
  const viewport = useRef<HTMLDivElement>(null);
  const pinned = useRef(true);
  const beforeLoad = useRef<{ height: number; top: number; first: number } | null>(null);
  const [atBottom, setAtBottom] = useState(true);
  const firstId = messages[0]?.id;
  const lastId = messages.at(-1)?.id;
  const viewingHistory = (history.data?.pages.length ?? 0) > 1;

  function goToLatest() {
    pinned.current = true;
    beforeLoad.current = null;
    queryClient.setQueryData<typeof history.data>(historyKey, (current) =>
      current && current.pages.length > 1
        ? { pages: current.pages.slice(0, 1), pageParams: current.pageParams.slice(0, 1) }
        : current,
    );
    if (viewport.current) viewport.current.scrollTop = viewport.current.scrollHeight;
    setAtBottom(true);
  }

  useLayoutEffect(() => {
    const el = viewport.current;
    if (!el) return;
    const previous = beforeLoad.current;
    if (previous && firstId !== undefined && firstId < previous.first) {
      el.scrollTop = previous.top + el.scrollHeight - previous.height;
      beforeLoad.current = null;
    } else if (pinned.current) {
      el.scrollTop = el.scrollHeight;
    }
  }, [firstId, lastId]);

  async function loadOlder() {
    const el = viewport.current;
    if (!el || firstId === undefined || history.isFetching) return;
    pinned.current = false;
    beforeLoad.current = { height: el.scrollHeight, top: el.scrollTop, first: firstId };
    const result = await history.fetchNextPage();
    const older = result.data?.pages.at(-1)?.messages.at(-1)?.id;
    if (result.isError || older === undefined || older >= firstId) beforeLoad.current = null;
  }

  const unavailable = history.data?.pages[0]?.unavailable;
  const canManage = history.data?.pages[0]?.canManageMessages === true;

  function restoreActionFocus() {
    const button = lastAction.current;
    if (button?.isConnected) button.focus();
    else viewport.current?.focus();
  }

  function closeEditor() {
    setEditing(null);
    requestAnimationFrame(restoreActionFocus);
  }
  return (
    <section
      aria-label={roomName + " conversation"}
      className="flex min-h-0 min-w-0 flex-1 flex-col"
    >
      <header className="flex shrink-0 items-center justify-between gap-2 border-b border-border bg-card px-4 py-3 md:px-6">
        <h2 className="flex min-w-0 items-center gap-2.5 font-semibold">
          <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-muted text-muted-foreground">
            <Hash className="size-4" aria-hidden="true" />
          </span>
          <span className="truncate">{roomName}</span>
        </h2>
        <Button
          size="sm"
          variant={mentionsOnly ? "secondary" : "ghost"}
          aria-pressed={mentionsOnly}
          disabled={editing !== null}
          onClick={() => {
            pinned.current = true;
            beforeLoad.current = null;
            setAtBottom(true);
            setMentionsOnly(!mentionsOnly);
          }}
        >
          <AtSign /> Mentions
        </Button>
      </header>
      <div className="relative min-h-0 flex-1 bg-muted/30">
        <div
          ref={viewport}
          tabIndex={-1}
          className="absolute inset-0 overflow-y-auto overscroll-contain px-4 py-4 [overflow-anchor:none] md:px-6"
          onScroll={(event) => {
            const el = event.currentTarget;
            pinned.current = el.scrollHeight - el.scrollTop - el.clientHeight < 64;
            setAtBottom(pinned.current);
          }}
        >
          {history.isPending ? (
            <CircularLoader message="Loading messages…" />
          ) : unavailable ? (
            <EmptyState
              title="Chat isn’t set up yet"
              description="Apply migration 0011_workspace_chat.sql in Supabase."
            />
          ) : history.isError && !history.data ? (
            <EmptyState
              title="Could not load messages"
              description="Retry to reconnect to this room."
              action={
                <Button variant="outline" onClick={() => void history.refetch()}>
                  Retry
                </Button>
              }
            />
          ) : messages.length === 0 ? (
            <EmptyState
              title={mentionsOnly ? "No mentions in this room" : "Start the conversation"}
              description={
                mentionsOnly
                  ? "Messages that tag you will show up here."
                  : "Send a message to your workspace."
              }
            />
          ) : (
            <div className="mx-auto max-w-4xl space-y-2.5">
              {history.hasNextPage && (
                <div className="text-center">
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => void loadOlder()}
                    disabled={history.isFetching}
                  >
                    {history.isFetchingNextPage ? (
                      <>
                        <LoadingSpinner className="size-3.5" /> Loading…
                      </>
                    ) : (
                      "Load earlier messages"
                    )}
                  </Button>
                </div>
              )}
              {messages.map((message, index) => {
                const date = dateLabel.format(new Date(message.createdAt));
                const previous = messages[index - 1];
                return (
                  <div key={message.id}>
                    {(!previous || dateLabel.format(new Date(previous.createdAt)) !== date) && (
                      <div className="my-4 flex items-center gap-3 text-xs text-muted-foreground">
                        <span className="h-px flex-1 bg-border" />
                        <span className="rounded-full border bg-card px-2.5 py-1">{date}</span>
                        <span className="h-px flex-1 bg-border" />
                      </div>
                    )}
                    <MessageBubble
                      message={message}
                      compact={groupChatMessage(message, previous)}
                      userId={userId}
                      canManage={canManage}
                      actionsDisabled={editing !== null}
                      onEdit={(button) => {
                        lastAction.current = button;
                        setEditing(message);
                      }}
                      onDelete={(button) => {
                        lastAction.current = button;
                        deletion.reset();
                        setDeleting(message);
                      }}
                    />
                  </div>
                );
              })}
            </div>
          )}
        </div>
        {(!atBottom || viewingHistory) && (
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              goToLatest();
              void history.refetch();
            }}
            className="absolute right-5 bottom-3 shadow-sm"
          >
            <ArrowDown /> Back to latest
          </Button>
        )}
      </div>
      {history.isError && history.data && (
        <p className="px-4 text-xs text-destructive" role="status">
          Could not refresh messages.{" "}
          <button type="button" className="underline" onClick={() => void history.refetch()}>
            Retry
          </button>
        </p>
      )}
      {!mentionsOnly && history.isPending && (
        <div
          className="flex shrink-0 items-end gap-2 border-t bg-card p-3 pr-20 md:pl-6 md:pr-36"
          aria-hidden="true"
        >
          <div className="size-11 shrink-0 rounded-md bg-muted md:size-9" />
          <div className="h-16 flex-1 rounded-md border bg-muted/40" />
          <div className="size-11 shrink-0 rounded-md bg-muted md:size-9" />
        </div>
      )}
      {!mentionsOnly &&
        !unavailable &&
        !history.isPending &&
        (!history.isError || history.data) && (
          <div hidden={editing !== null}>
            <Composer {...{ orgId, userId, roomId, roomName, people }} onSent={goToLatest} />
          </div>
        )}
      {editing && canManage && (
        <Composer
          key={editing.id}
          {...{ orgId, userId, roomId, roomName, people }}
          message={editing}
          onSent={closeEditor}
          onCancel={closeEditor}
        />
      )}
      <AlertDialog
        open={deleting !== null}
        onOpenChange={(open) => {
          if (!open && !deletion.isPending) setDeleting(null);
        }}
      >
        <AlertDialogContent
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            restoreActionFocus();
          }}
        >
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this message?</AlertDialogTitle>
            <AlertDialogDescription>
              The text and mentions will be removed from the conversation for everyone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          {deletion.error && (
            <p className="text-sm text-destructive" role="alert">
              {userErrorMessage(deletion.error, "We couldn’t delete the message. Try again.")}
            </p>
          )}
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deletion.isPending}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              disabled={deletion.isPending}
              className="bg-destructive text-white hover:bg-destructive/90"
              onClick={(event) => {
                event.preventDefault();
                if (deleting && !deletion.isPending) deletion.mutate(deleting.id);
              }}
            >
              {deletion.isPending ? "Deleting…" : "Delete message"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}

function MessageBubble({
  message,
  compact = false,
  userId,
  canManage,
  actionsDisabled,
  onEdit,
  onDelete,
}: {
  message: ChatMessage;
  compact?: boolean;
  userId: string;
  canManage: boolean;
  actionsDisabled: boolean;
  onEdit: (button: HTMLButtonElement) => void;
  onDelete: (button: HTMLButtonElement) => void;
}) {
  const mine = message.authorId === userId;
  const mentioned = message.mentions.some((person) => person.id === userId);
  return (
    <article className={cn("group flex flex-col gap-1", mine ? "items-end" : "items-start")}>
      <div className="flex flex-wrap items-center gap-x-2 px-1 text-xs text-muted-foreground">
        {!compact && (
          <>
            <ProfileAvatar
              name={message.authorName}
              path={message.authorAvatarPath}
              className="size-6 text-sm"
            />
            <span className="font-medium">{mine ? "You" : message.authorName}</span>
          </>
        )}
        <time dateTime={message.createdAt}>{timeLabel.format(new Date(message.createdAt))}</time>
        {message.editedAt && !message.deletedAt && (
          <span title={new Date(message.editedAt).toLocaleString()}>Edited</span>
        )}
        {mentioned && <span className="font-medium text-foreground">Mentioned you</span>}
        {mine && canManage && !message.deletedAt && (
          <>
            <Button
              type="button"
              size="icon"
              variant="ghost"
              aria-label="Edit message"
              disabled={actionsDisabled}
              title="Edit message"
              className="size-7 [@media(hover:none)]:!opacity-100 md:opacity-0 md:group-hover:opacity-100 md:group-focus-within:opacity-100 focus-visible:opacity-100"
              onClick={(event) => onEdit(event.currentTarget)}
            >
              <Pencil className="size-3.5" />
            </Button>
            <Button
              type="button"
              size="icon"
              variant="ghost"
              aria-label="Delete message"
              disabled={actionsDisabled}
              title="Delete message"
              className="size-7 [@media(hover:none)]:!opacity-100 md:opacity-0 md:group-hover:opacity-100 md:group-focus-within:opacity-100 focus-visible:opacity-100"
              onClick={(event) => onDelete(event.currentTarget)}
            >
              <Trash2 className="size-3.5" />
            </Button>
          </>
        )}
      </div>
      <div
        className={cn(
          "max-w-[94%] rounded-2xl px-3.5 py-2 text-sm shadow-xs sm:max-w-[80%]",
          message.deletedAt
            ? "border border-border bg-muted italic text-muted-foreground"
            : mine
              ? "rounded-tr-sm bg-primary text-primary-foreground"
              : "rounded-tl-sm border border-border bg-card",
          mentioned && "border-primary/40 ring-1 ring-primary/25",
        )}
      >
        <p className="whitespace-pre-wrap [overflow-wrap:anywhere]">
          {message.deletedAt ? "Message deleted" : message.body}
        </p>
        {message.mentions.length > 0 && (
          <div className="mt-2 flex flex-wrap gap-1">
            {message.mentions.map((person) => (
              <span
                key={person.id}
                className={cn(
                  "inline-flex max-w-full items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium [overflow-wrap:anywhere]",
                  mine ? "bg-primary-foreground/15" : "bg-muted",
                )}
              >
                <ProfileAvatar
                  name={person.name}
                  path={person.avatarPath}
                  className="size-4 text-xs"
                />
                <span className="min-w-0">@{person.name}</span>
              </span>
            ))}
          </div>
        )}
      </div>
    </article>
  );
}

function Composer({
  orgId,
  userId,
  roomId,
  roomName,
  people,
  onSent,
  message,
  onCancel,
}: {
  orgId: string;
  userId: string;
  roomId: string | null;
  roomName: string;
  people: ChatPerson[];
  onSent: () => void;
  message?: ChatMessage;
  onCancel?: () => void;
}) {
  const send = useServerFn(sendChatMessage);
  const edit = useServerFn(editChatMessage);
  const queryClient = useQueryClient();
  const pickerId = useId();
  const textarea = useRef<HTMLTextAreaElement>(null);
  const [body, setBody] = useState(message?.body ?? "");
  const [tags, setTags] = useState<ChatPerson[]>(message?.mentions ?? []);
  const [mention, setMention] = useState<{ start: number; end: number; term: string } | null>(null);
  const [highlight, setHighlight] = useState(0);
  const requestId = useRef<string | null>(null);
  const candidates =
    mention && tags.length < 20
      ? people
          .filter(
            (person) =>
              !tags.some((tag) => tag.id === person.id) &&
              person.name.toLocaleLowerCase().includes(mention.term.toLocaleLowerCase()),
          )
          .slice(0, 8)
      : [];
  const selected = candidates[Math.min(highlight, candidates.length - 1)];
  const mentionedUserIds = tags.map((tag) => tag.id);
  const changed =
    !message ||
    body.trim() !== message.body ||
    mentionedUserIds.length !== message.mentions.length ||
    message.mentions.some((person) => !mentionedUserIds.includes(person.id));
  const canSubmit = !!body.trim() && changed;
  const mutation = useMutation({
    mutationFn: async () => {
      const content = { orgId, roomId, body, mentionedUserIds };
      if (message) {
        await edit({
          data: { ...content, messageId: message.id, expectedEditedAt: message.editedAt },
        });
        return;
      }
      await send({
        data: {
          ...content,
          requestId: (requestId.current ??= crypto.randomUUID()),
        },
      });
    },
    onSuccess: async () => {
      if (message) {
        await queryClient.invalidateQueries({ queryKey: ["chat-messages", orgId, userId, roomId] });
        onSent();
        return;
      }
      setBody("");
      setTags([]);
      setMention(null);
      requestId.current = null;
      onSent();
      void queryClient.invalidateQueries({ queryKey: ["chat-messages", orgId, userId, roomId] });
    },
  });

  function updateMention(text: string, caret: number) {
    const match = /(?:^|\s)@([^@\n]{0,60})$/.exec(text.slice(0, caret));
    setMention(match ? { start: caret - match[1]!.length - 1, end: caret, term: match[1]! } : null);
    setHighlight(0);
  }

  function addTag(person: ChatPerson) {
    if (!mention || mutation.isPending) return;
    const text = body.slice(0, mention.start) + body.slice(mention.end);
    const caret = mention.start;
    setBody(text);
    setTags([...tags, person]);
    setMention(null);
    requestId.current = null;
    requestAnimationFrame(() => {
      textarea.current?.focus();
      textarea.current?.setSelectionRange(caret, caret);
    });
  }

  function submit(event?: FormEvent) {
    event?.preventDefault();
    if (canSubmit && !mutation.isPending) mutation.mutate();
  }

  function handleKey(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.nativeEvent.isComposing) return;
    if (mention && event.key === "Escape") {
      event.preventDefault();
      setMention(null);
    } else if (message && event.key === "Escape" && !mutation.isPending) {
      event.preventDefault();
      onCancel?.();
    } else if (selected && (event.key === "ArrowUp" || event.key === "ArrowDown")) {
      event.preventDefault();
      setHighlight(
        (Math.min(highlight, candidates.length - 1) +
          (event.key === "ArrowDown" ? 1 : -1) +
          candidates.length) %
          candidates.length,
      );
    } else if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      if (selected) addTag(selected);
      else submit();
    }
  }

  return (
    <form
      onSubmit={submit}
      className="relative shrink-0 space-y-2 border-t border-border bg-card p-3 pr-20 md:pl-6 md:pr-36"
    >
      {message && (
        <div className="flex items-center justify-between text-sm font-medium">
          <span>Editing message</span>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            onClick={onCancel}
            disabled={mutation.isPending}
          >
            Cancel
          </Button>
        </div>
      )}
      {mention && (
        <div className="absolute inset-x-3 bottom-full z-10 mb-2 max-h-52 overflow-y-auto rounded-lg border border-border bg-popover p-1 shadow-md md:inset-x-6">
          {candidates.length > 0 ? (
            <div id={pickerId} role="listbox" aria-label="Team members">
              {candidates.map((person) => (
                <button
                  key={person.id}
                  id={`${pickerId}-${person.id}`}
                  type="button"
                  role="option"
                  aria-selected={selected?.id === person.id}
                  className={cn(
                    "flex w-full items-center gap-2 rounded-md px-3 py-2 text-left text-sm hover:bg-muted",
                    selected?.id === person.id && "bg-muted",
                  )}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => addTag(person)}
                >
                  <ProfileAvatar
                    name={person.name}
                    path={person.avatarPath}
                    className="size-6 text-sm"
                  />
                  {person.name}
                </button>
              ))}
            </div>
          ) : (
            <p className="px-3 py-2 text-sm text-muted-foreground">
              {tags.length >= 20
                ? "Up to 20 team members per message."
                : "No matching team members."}
            </p>
          )}
        </div>
      )}
      {tags.length > 0 && (
        <div className="flex flex-wrap gap-1" aria-label="Tagged team members">
          {tags.map((tag) => (
            <button
              type="button"
              key={tag.id}
              disabled={mutation.isPending}
              aria-label={`Remove mention of ${tag.name}`}
              className="flex items-center gap-1 rounded-full bg-muted px-2 py-1 text-xs hover:bg-accent"
              onClick={() => {
                setTags(tags.filter((person) => person.id !== tag.id));
                requestId.current = null;
              }}
            >
              @{tag.name}
              <X className="size-3" />
            </button>
          ))}
        </div>
      )}
      <div className="flex items-end gap-2">
        <Button
          type="button"
          size="icon"
          variant="outline"
          aria-label="Tag a team member"
          disabled={mutation.isPending || tags.length >= 20 || body.length >= 3998}
          onClick={() => {
            const next = body + (body && !/\s$/.test(body) ? " @" : "@");
            setBody(next);
            requestId.current = null;
            updateMention(next, next.length);
            requestAnimationFrame(() => {
              textarea.current?.focus();
              textarea.current?.setSelectionRange(next.length, next.length);
            });
          }}
        >
          <AtSign />
        </Button>
        <Textarea
          ref={textarea}
          value={body}
          maxLength={4000}
          rows={2}
          readOnly={mutation.isPending}
          autoFocus={!!message}
          aria-label={message ? "Edit message text" : `Message ${roomName}`}
          placeholder={`Message #${roomName}`}
          aria-autocomplete="list"
          aria-controls={selected ? pickerId : undefined}
          aria-activedescendant={selected ? `${pickerId}-${selected.id}` : undefined}
          className="min-h-11 min-w-0 flex-1 max-h-32 resize-none"
          onChange={(event) => {
            setBody(event.target.value);
            requestId.current = null;
            updateMention(event.target.value, event.target.selectionStart);
          }}
          onClick={(event) => updateMention(body, event.currentTarget.selectionStart)}
          onBlur={(event) => {
            if (!event.currentTarget.form?.contains(event.relatedTarget)) setMention(null);
          }}
          onKeyDown={handleKey}
        />
        <Button
          type="submit"
          size={message ? "default" : "icon"}
          aria-label={message ? "Save message edit" : "Send message"}
          title={message ? "Save message edit" : "Send message"}
          disabled={!canSubmit || mutation.isPending}
        >
          {message ? (
            <>
              <Check /> Save
            </>
          ) : (
            <Send />
          )}
        </Button>
      </div>
      {mutation.error && (
        <p className="text-sm text-destructive" role="alert">
          {userErrorMessage(mutation.error, "We couldn’t save the message. Try again.")}
        </p>
      )}
    </form>
  );
}
