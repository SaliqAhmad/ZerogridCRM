import { CRM_ZONE, formatBusinessTimestamp } from "@/lib/crm-time";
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
  type ReactNode,
} from "react";
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import {
  ArrowDown,
  AtSign,
  Check,
  Hash,
  LockKeyhole,
  MoreHorizontal,
  Pencil,
  Plus,
  Send,
  Trash2,
  UserPlus,
  Users,
  X,
} from "lucide-react";
import {
  addChatRoomMembers,
  createChatRoom,
  deleteChatMessage,
  editChatMessage,
  listChatMessages,
  listChatRoomMemberIds,
  loadChatWorkspace,
  manageChatRoom,
  sendChatMessage,
  type ChatMessage,
  type ChatPerson,
} from "@/lib/chat.functions";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { SectionSelect } from "@/components/ui/section-select";
import { Input } from "@/components/ui/input";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuTrigger,
} from "@/components/ui/context-menu";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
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
import { EmptyState } from "@/components/app/workspace";
import { LoadingSpinner } from "@/components/ui/loading-spinner";
import { Skeleton, SkeletonRegion } from "@/components/ui/skeleton";

const dateLabel = new Intl.DateTimeFormat("en-US", { timeZone: CRM_ZONE, dateStyle: "medium" });
const timeLabel = new Intl.DateTimeFormat("en-US", { timeZone: CRM_ZONE, timeStyle: "short" });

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
  const loadMembers = useServerFn(listChatRoomMemberIds);
  const addMembers = useServerFn(addChatRoomMembers);
  const queryClient = useQueryClient();
  const [selectedRoom, setSelectedRoom] = useState<string | null>(initialRoom);
  const [channelDialog, setChannelDialog] = useState<"create" | "members" | null>(null);
  const [membersOnly, setMembersOnly] = useState(false);
  const [selectedMembers, setSelectedMembers] = useState<string[]>([]);
  const dialogTrigger = useRef<HTMLElement | null>(null);
  const [name, setName] = useState("");
  const [roomAction, setRoomAction] = useState<"rename" | "remove" | null>(null);
  const [rename, setRename] = useState("");
  const memberSearchId = useId();
  const [memberSearch, setMemberSearch] = useState("");
  const key = ["chat-workspace", orgId, userId];
  const workspace = useQuery({
    queryKey: key,
    queryFn: () => loadWorkspace({ data: { orgId } }),
    refetchInterval: 30_000,
  });
  const creation = useMutation({
    mutationFn: () =>
      createRoom({
        data: { orgId, name, membersOnly, memberIds: membersOnly ? selectedMembers : [] },
      }),
    onSuccess: (room) => {
      queryClient.setQueryData<typeof workspace.data>(
        key,
        (data) =>
          data && {
            ...data,
            rooms: [...data.rooms.filter((item) => item.id !== room.id), room].sort((a, b) =>
              a.name.localeCompare(b.name),
            ),
          },
      );
      setSelectedRoom(room.id);
      setChannelDialog(null);
      void queryClient.invalidateQueries({ queryKey: key });
    },
  });
  const rooms = workspace.data?.rooms ?? [];
  const activeRoom = rooms.find((room) => room.id === selectedRoom);
  const roomId = activeRoom?.id ?? null;
  const roomName = activeRoom?.name ?? "General";
  const membersKey = ["chat-channel-members", orgId, userId, roomId];
  const membership = useQuery({
    queryKey: membersKey,
    queryFn: () => loadMembers({ data: { orgId, roomId: activeRoom!.id } }),
    enabled: activeRoom?.membersOnly === true,
    refetchInterval: 30_000,
  });
  const additions = useMutation({
    mutationFn: (id: string) =>
      addMembers({ data: { orgId, roomId: id, memberIds: selectedMembers } }),
    onSuccess: () => {
      setChannelDialog(null);
      toast.success("Channel members added.");
      void queryClient.invalidateQueries({ queryKey: membersKey });
    },
  });
  const roomMutation = useMutation({
    mutationFn: ({ id, name }: { id: string; name: string | null }) =>
      manageRoom({ data: { orgId, roomId: id, name } }),
    onSuccess: (_, input) => {
      if (input.name === null) setSelectedRoom(null);
      setRoomAction(null);
      void queryClient.invalidateQueries({ queryKey: key });
    },
  });

  if (workspace.isPending) {
    return (
      <SkeletonRegion message="Loading workspace chat…">
        <div className="flex">
          <div className="hidden w-64 shrink-0 space-y-3 border-r bg-card/40 p-4 md:block">
            <Skeleton className="mb-5 h-4 w-24" />
            {Array.from({ length: 4 }, (_, index) => (
              <Skeleton key={index} className="h-9 w-full" />
            ))}
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex min-h-14 items-center border-b px-4">
              <Skeleton className="h-4 w-28" />
            </div>
            <div className="px-4 py-4 md:px-6">
              <MessageSkeletons />
            </div>
          </div>
        </div>
      </SkeletonRegion>
    );
  }
  if (workspace.isError && !workspace.data) {
    return (
      <div className="p-4 md:p-8">
        <EmptyState
          title="Could not open workspace chat"
          description={userErrorMessage(
            workspace.error,
            "We couldn’t load workspace chat. Try again.",
          )}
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

  const channels = [{ id: null, name: "General", membersOnly: false }, ...rooms];
  const channelAdmin =
    workspace.data.canManageChannels && workspace.data.channelManagementAvailable;
  const editableChannel =
    activeRoom && !["general", "support"].includes(activeRoom.name.toLowerCase());
  const creating = channelDialog === "create";
  const dialogMutation = creating ? creation : additions;
  const reservedRoomName = ["general", "support"].includes(name.trim().toLowerCase());
  const people = workspace.data.people;
  const eligiblePeople = activeRoom?.membersOnly
    ? people.filter((person) => membership.data?.includes(person.id))
    : people;
  const selectablePeople = creating
    ? people.filter((person) => person.id !== userId)
    : people.filter((person) => person.id !== userId && !membership.data?.includes(person.id));
  const memberSearchTerm = memberSearch.trim().toLocaleLowerCase();
  const matchingPeople = selectablePeople.filter((person) =>
    person.name.toLocaleLowerCase().includes(memberSearchTerm),
  );
  const canSubmitChannel = creating
    ? !!name.trim() && !reservedRoomName && (!membersOnly || selectedMembers.length > 0)
    : !!activeRoom?.membersOnly && !!membership.data && selectedMembers.length > 0;

  function openChannelDialog(mode: "create" | "members", trigger: HTMLElement) {
    dialogTrigger.current = trigger;
    setName("");
    setMembersOnly(false);
    setSelectedMembers([]);
    setMemberSearch("");
    creation.reset();
    additions.reset();
    setChannelDialog(mode);
  }

  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden md:flex-row">
      <aside className="hidden md:flex md:w-64 md:shrink-0 md:flex-col md:border-r md:border-border md:bg-card/40">
        <div className="flex min-h-14 shrink-0 items-center justify-between gap-2 border-b border-border px-4">
          <h1 className="text-sm font-semibold tracking-tight">Channels</h1>
          {channelAdmin && (
            <Button
              size="icon"
              variant="ghost"
              className="size-9 rounded-lg"
              title="New channel"
              aria-label="New channel"
              aria-haspopup="dialog"
              onClick={(event) => openChannelDialog("create", event.currentTarget)}
            >
              <Plus />
            </Button>
          )}
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-3 py-3">
          {canManageRooms && !workspace.data.channelManagementAvailable && (
            <p className="mb-2 px-2 text-xs text-muted-foreground">
              Channel management requires database migration 0054.
            </p>
          )}
          <nav aria-label="Chat channels" className="space-y-1">
            {channels.map((room) => (
              <button
                type="button"
                key={room.id ?? "general"}
                aria-current={room.id === selectedRoom ? "true" : undefined}
                className={cn(
                  "flex min-h-10 w-full items-center gap-2.5 rounded-lg border border-transparent px-2.5 py-2 text-left text-sm text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  room.id === selectedRoom &&
                    "border-primary/10 bg-brand-soft font-semibold text-primary",
                )}
                onClick={() => setSelectedRoom(room.id)}
              >
                {room.membersOnly ? (
                  <LockKeyhole className="size-4 shrink-0" aria-label="Selected members" />
                ) : (
                  <Hash className="size-4 shrink-0" aria-hidden="true" />
                )}
                <span className="truncate">
                  {room.name.toLowerCase() === "support" ? "Support (shared)" : room.name}
                </span>
              </button>
            ))}
          </nav>
        </div>
        <AlertDialog
          open={Boolean(roomAction && activeRoom)}
          onOpenChange={(open) => {
            if (!open && !roomMutation.isPending) setRoomAction(null);
          }}
        >
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>
                {roomAction === "rename" ? "Rename channel" : "Archive channel?"}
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
                    : "Archive channel"}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </aside>
      {selectedRoom && !activeRoom ? (
        <div className="flex flex-1 items-center justify-center p-4">
          <EmptyState
            title="Channel unavailable"
            description="This channel may be archived or you may need an invitation."
            action={
              <Button variant="outline" onClick={() => setSelectedRoom(null)}>
                Open General
              </Button>
            }
          />
        </div>
      ) : (
        <Conversation
          key={roomId ?? "general"}
          initialMentionsOnly={initialMentionsOnly && roomId === initialRoom}
          {...{ orgId, userId, roomId, roomName }}
          people={eligiblePeople}
          membersOnly={activeRoom?.membersOnly === true}
          mobileRoomSwitcher={
            <div className="flex min-w-0 flex-1 items-center gap-1 md:hidden">
              <SectionSelect
                label="Chat room"
                value={selectedRoom ?? ""}
                onChange={(value) => setSelectedRoom(value || null)}
                className="min-w-0 flex-1"
                selectClassName="rounded-lg border-transparent bg-muted/50 py-1.5 pr-8 pl-2.5 text-sm font-semibold hover:bg-muted"
              >
                {selectedRoom && !activeRoom && (
                  <option value={selectedRoom}>Unavailable channel</option>
                )}
                {channels.map((room) => (
                  <option key={room.id ?? "general"} value={room.id ?? ""}>
                    {room.name.toLowerCase() === "support" ? "Support (shared)" : room.name}
                  </option>
                ))}
              </SectionSelect>
              {channelAdmin && (
                <Button
                  size="icon"
                  variant="ghost"
                  className="size-11 shrink-0 rounded-lg"
                  title="New channel"
                  aria-label="New channel"
                  aria-haspopup="dialog"
                  onClick={(event) => openChannelDialog("create", event.currentTarget)}
                >
                  <Plus />
                </Button>
              )}
            </div>
          }
          channelActions={
            <>
              <ChannelRoster
                roomName={roomName}
                userId={userId}
                people={activeRoom?.membersOnly && !membership.data ? undefined : eligiblePeople}
                membersOnly={activeRoom?.membersOnly === true}
                retry={membership.isError ? () => void membership.refetch() : undefined}
              />
              {channelAdmin && editableChannel && (
                <>
                  {activeRoom.membersOnly && (
                    <Button
                      variant="ghost"
                      className="size-11 rounded-lg px-0 lg:w-auto lg:px-3"
                      aria-label="Add members"
                      aria-haspopup="dialog"
                      title="Add members"
                      onClick={(event) => openChannelDialog("members", event.currentTarget)}
                    >
                      <UserPlus /> <span className="hidden lg:inline">Add members</span>
                    </Button>
                  )}
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="size-11 rounded-lg"
                        aria-label="Channel settings"
                        title="Channel settings"
                      >
                        <MoreHorizontal />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      <DropdownMenuItem
                        onSelect={() => {
                          roomMutation.reset();
                          setRename(activeRoom.name);
                          setRoomAction("rename");
                        }}
                      >
                        <Pencil className="mr-2 size-4" /> Rename channel
                      </DropdownMenuItem>
                      <DropdownMenuItem
                        className="text-destructive"
                        onSelect={() => {
                          roomMutation.reset();
                          setRoomAction("remove");
                        }}
                      >
                        <Trash2 className="mr-2 size-4" /> Archive channel
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </>
              )}
            </>
          }
        />
      )}
      <Dialog
        open={channelAdmin && !!channelDialog && (creating || !!activeRoom?.membersOnly)}
        onOpenChange={(open) => {
          if (!open && !dialogMutation.isPending) setChannelDialog(null);
        }}
      >
        <DialogContent
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            dialogTrigger.current?.focus();
          }}
        >
          <DialogHeader>
            <DialogTitle>{creating ? "Create channel" : `Add members to ${roomName}`}</DialogTitle>
            <DialogDescription>
              {creating
                ? "Choose who can see and participate in this channel."
                : "New members can see the channel’s existing conversation."}
            </DialogDescription>
          </DialogHeader>
          <form
            className="space-y-4"
            onSubmit={(event) => {
              event.preventDefault();
              if (dialogMutation.isPending || !canSubmitChannel) return;
              if (creating) creation.mutate();
              else if (activeRoom) additions.mutate(activeRoom.id);
            }}
          >
            <fieldset disabled={dialogMutation.isPending} className="min-w-0 space-y-4">
              {creating && (
                <>
                  <label className="block space-y-1.5 text-sm font-medium">
                    <span>Channel name</span>
                    <Input
                      value={name}
                      maxLength={60}
                      required
                      aria-invalid={reservedRoomName}
                      onChange={(event) => setName(event.target.value)}
                    />
                    {reservedRoomName && (
                      <span className="block text-xs text-destructive">
                        General and Support are reserved.
                      </span>
                    )}
                  </label>
                  <fieldset className="space-y-2">
                    <legend className="mb-2 text-sm font-medium">Channel access</legend>
                    <label className="flex min-h-11 cursor-pointer items-center gap-2.5 rounded-lg border bg-card px-3 text-sm">
                      <input
                        type="radio"
                        name="channel-access"
                        className="size-4 accent-primary"
                        checked={!membersOnly}
                        onChange={() => setMembersOnly(false)}
                      />
                      All workspace members
                    </label>
                    <label className="flex min-h-11 cursor-pointer items-center gap-2.5 rounded-lg border bg-card px-3 text-sm">
                      <input
                        type="radio"
                        name="channel-access"
                        className="size-4 accent-primary"
                        checked={membersOnly}
                        onChange={() => setMembersOnly(true)}
                      />
                      Selected members
                    </label>
                    {membersOnly && (
                      <p className="text-xs text-muted-foreground">
                        Admins and super-admins also have access.
                      </p>
                    )}
                  </fieldset>
                </>
              )}
              {(creating ? membersOnly : membership.data) && (
                <fieldset className="min-w-0 space-y-2">
                  <legend className="mb-2 text-sm font-medium">Members to add</legend>
                  <label htmlFor={memberSearchId} className="sr-only">
                    Search members
                  </label>
                  <Input
                    id={memberSearchId}
                    placeholder="Search members"
                    value={memberSearch}
                    onChange={(event) => setMemberSearch(event.target.value)}
                  />
                  <div className="max-h-44 overflow-y-auto overscroll-contain rounded-lg border bg-card p-1">
                    {matchingPeople.map((person) => (
                      <label
                        key={person.id}
                        className="flex min-h-11 cursor-pointer items-center gap-2.5 rounded-md px-2 text-sm hover:bg-muted"
                      >
                        <input
                          type="checkbox"
                          className="size-4 shrink-0 accent-primary"
                          checked={selectedMembers.includes(person.id)}
                          onChange={(event) => {
                            const checked = event.target.checked;
                            setSelectedMembers((ids) =>
                              checked ? [...ids, person.id] : ids.filter((id) => id !== person.id),
                            );
                          }}
                        />
                        <ProfileAvatar
                          name={person.name}
                          path={person.avatarPath}
                          className="size-7 shrink-0 text-xs"
                        />
                        <span className="min-w-0 break-words">{person.name}</span>
                      </label>
                    ))}
                    {matchingPeople.length === 0 && (
                      <p className="p-2 text-sm text-muted-foreground">
                        {memberSearch.trim() ? "No matching members." : "No more members to add."}
                      </p>
                    )}
                  </div>
                  {selectedMembers.length > 0 && (
                    <p className="text-xs text-muted-foreground">
                      {selectedMembers.length} selected
                    </p>
                  )}
                </fieldset>
              )}
              {!creating &&
                !membership.data &&
                (membership.isError ? (
                  <Button type="button" variant="outline" onClick={() => void membership.refetch()}>
                    Retry loading members
                  </Button>
                ) : (
                  <p role="status" className="text-sm text-muted-foreground">
                    Loading members…
                  </p>
                ))}
            </fieldset>
            {dialogMutation.isError && (
              <p role="alert" className="text-sm text-destructive">
                {userErrorMessage(dialogMutation.error, "Couldn’t save the channel. Try again.")}
              </p>
            )}
            <DialogFooter>
              <Button
                type="button"
                variant="ghost"
                disabled={dialogMutation.isPending}
                onClick={() => setChannelDialog(null)}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={dialogMutation.isPending || !canSubmitChannel}>
                {dialogMutation.isPending ? "Saving…" : creating ? "Create channel" : "Add members"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function ChannelRoster({
  roomName,
  userId,
  people,
  membersOnly,
  retry,
}: {
  roomName: string;
  userId: string;
  people: ChatPerson[] | undefined;
  membersOnly: boolean;
  retry: (() => void) | undefined;
}) {
  const [search, setSearch] = useState("");
  const searchId = useId();
  const term = search.trim().toLocaleLowerCase();
  const matches = people?.filter((person) => person.name.toLocaleLowerCase().includes(term));

  return (
    <Dialog
      onOpenChange={(open) => {
        if (!open) setSearch("");
      }}
    >
      <DialogTrigger asChild>
        <Button
          variant="ghost"
          className="size-11 rounded-lg px-0 lg:w-auto lg:px-3"
          title="View channel members"
          aria-label={people ? `View channel members (${people.length})` : "View channel members"}
        >
          <Users />
          <span className="hidden lg:inline">Members{people ? ` (${people.length})` : ""}</span>
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle className="break-words">Members in {roomName}</DialogTitle>
          <DialogDescription>
            {membersOnly
              ? "This list shows selected members. Admins and super-admins also have access."
              : "All active workspace members have access to this channel."}
          </DialogDescription>
        </DialogHeader>
        {matches ? (
          <div className="min-w-0 space-y-3">
            <label htmlFor={searchId} className="sr-only">
              Search channel members
            </label>
            <Input
              id={searchId}
              placeholder="Search members"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
            {matches.length > 0 ? (
              <ul className="max-h-[min(40dvh,22rem)] divide-y divide-border overflow-y-auto overscroll-contain rounded-lg border bg-card">
                {matches.map((person) => (
                  <li
                    key={person.id}
                    className="flex min-h-12 items-center gap-3 px-3 py-2 text-sm"
                  >
                    <ProfileAvatar
                      name={person.name}
                      path={person.avatarPath}
                      className="shrink-0"
                    />
                    <span className="min-w-0 break-words font-medium">{person.name}</span>
                    {person.id === userId && (
                      <span className="ml-auto shrink-0 text-xs text-muted-foreground">You</span>
                    )}
                  </li>
                ))}
              </ul>
            ) : (
              <p role="status" className="text-sm text-muted-foreground">
                {term ? "No matching members." : "No active members are listed."}
              </p>
            )}
          </div>
        ) : retry ? (
          <div className="flex flex-wrap items-center gap-2">
            <p role="status" className="text-sm text-muted-foreground">
              Couldn’t load channel members.
            </p>
            <Button variant="outline" size="sm" onClick={retry}>
              Retry
            </Button>
          </div>
        ) : (
          <p role="status" className="text-sm text-muted-foreground">
            Loading members…
          </p>
        )}
      </DialogContent>
    </Dialog>
  );
}

function Conversation({
  orgId,
  userId,
  roomId,
  roomName,
  people,
  initialMentionsOnly,
  membersOnly,
  mobileRoomSwitcher,
  channelActions,
}: {
  orgId: string;
  userId: string;
  roomId: string | null;
  roomName: string;
  people: ChatPerson[];
  initialMentionsOnly: boolean;
  membersOnly: boolean;
  mobileRoomSwitcher: ReactNode;
  channelActions: ReactNode;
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

  useLayoutEffect(() => {
    const el = viewport.current;
    if (!el) return;
    const observer = new ResizeObserver(() => {
      if (pinned.current) el.scrollTop = el.scrollHeight;
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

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
    if (button?.isConnected && button.getClientRects().length) button.focus();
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
      <header className="flex min-h-14 shrink-0 items-center justify-between gap-2 border-b border-border bg-card px-3 py-1.5 md:px-6">
        {mobileRoomSwitcher}
        <div className="hidden min-w-0 items-center gap-2.5 md:flex">
          <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-muted text-muted-foreground">
            {membersOnly ? (
              <LockKeyhole className="size-4" aria-hidden="true" />
            ) : (
              <Hash className="size-4" aria-hidden="true" />
            )}
          </span>
          <div className="min-w-0">
            <h2 className="truncate text-base font-semibold" title={roomName}>
              {roomName}
            </h2>
            {membersOnly && <p className="text-xs text-muted-foreground">Selected members</p>}
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-0.5 sm:gap-1">
          <Button
            variant="ghost"
            className={cn(
              "size-11 rounded-lg px-0 shadow-none lg:w-auto lg:px-3",
              mentionsOnly && "bg-brand-soft text-primary hover:bg-brand-soft",
            )}
            title="Mentions"
            aria-label="Mentions"
            aria-pressed={mentionsOnly}
            disabled={editing !== null}
            onClick={() => {
              pinned.current = true;
              beforeLoad.current = null;
              setAtBottom(true);
              setMentionsOnly(!mentionsOnly);
            }}
          >
            <AtSign /> <span className="hidden lg:inline">Mentions</span>
          </Button>
          {channelActions}
        </div>
      </header>
      {mentionsOnly && (
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-border bg-brand-soft/60 px-3 py-1.5 text-xs text-primary md:px-6">
          <span className="font-medium">Showing messages that mention you</span>
          <button
            type="button"
            className="min-h-8 shrink-0 rounded-md px-2 font-semibold underline hover:no-underline"
            onClick={() => {
              pinned.current = true;
              beforeLoad.current = null;
              setAtBottom(true);
              setMentionsOnly(false);
            }}
          >
            Show all
          </button>
        </div>
      )}
      <div className="relative min-h-0 flex-1 bg-background/60">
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
            <SkeletonRegion message="Loading messages…">
              <MessageSkeletons />
            </SkeletonRegion>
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
            <div className="mx-auto max-w-4xl pb-2">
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
                        <span className="px-1 font-medium">{date}</span>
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
            aria-label="Back to latest message"
            title="Back to latest message"
            onClick={() => {
              goToLatest();
              viewport.current?.focus({ preventScroll: true });
              void history.refetch();
            }}
            className="absolute right-4 bottom-4 h-10 gap-1.5 rounded-full bg-card px-3.5 text-xs font-semibold text-primary shadow-md transition-colors md:right-6"
          >
            <ArrowDown className="size-3.5" aria-hidden="true" />
            <span>Latest</span>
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
        <div className="shrink-0 border-t bg-card px-3 py-3 md:px-6" aria-hidden="true">
          <div className="mx-auto h-[54px] max-w-4xl rounded-xl border bg-muted/40" />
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

function MessageSkeletons() {
  return (
    <div className="mx-auto max-w-4xl space-y-5">
      {Array.from({ length: 4 }, (_, index) => (
        <div key={index} className="flex items-start gap-3">
          <Skeleton className="size-8 shrink-0 rounded-full" />
          <div className="min-w-0 flex-1 space-y-2 pt-1">
            <Skeleton className="h-3 w-24" />
            <Skeleton className={cn("h-8 max-w-xs rounded-xl", index % 2 ? "w-1/2" : "w-3/4")} />
          </div>
        </div>
      ))}
    </div>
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
  const author = mine ? "You" : message.authorName;
  const createdAt = new Date(message.createdAt);
  const showActions = mine && canManage && !message.deletedAt;
  const menuTrigger = useRef<HTMLButtonElement>(null);
  const desktopEdit = useRef<HTMLButtonElement>(null);
  const actionSelected = useRef(false);

  function selectAction(action: (button: HTMLButtonElement) => void) {
    const button = [menuTrigger.current, desktopEdit.current].find(
      (trigger) => trigger?.getClientRects().length,
    );
    if (!button) return;
    actionSelected.current = true;
    action(button);
  }

  function preserveActionFocus(event: Event) {
    if (actionSelected.current) event.preventDefault();
    actionSelected.current = false;
  }

  const bubble = (
    <div
      className={cn(
        "min-w-0 rounded-2xl border px-3.5 py-2 text-sm leading-relaxed data-[state=open]:ring-2 data-[state=open]:ring-ring/40",
        message.deletedAt
          ? "bg-muted italic text-muted-foreground"
          : mine
            ? "border-primary/15 bg-brand-soft text-primary"
            : "border-border/80 bg-card shadow-2xs",
        !compact && (mine ? "rounded-tr-md" : "rounded-tl-md"),
        mentioned && "border-primary/40",
      )}
    >
      <p className="whitespace-pre-wrap [overflow-wrap:anywhere]">
        {message.deletedAt ? "Message deleted" : message.body}
      </p>
      {message.mentions.length > 0 && (
        <div className="mt-1.5 flex flex-wrap gap-1">
          {message.mentions.map((person) => (
            <span
              key={person.id}
              className="inline-flex max-w-full items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-xs font-medium text-foreground [overflow-wrap:anywhere]"
            >
              <ProfileAvatar
                name={person.name}
                path={person.avatarPath}
                className="size-4 shrink-0 text-xs"
              />
              <span className="min-w-0">@{person.name}</span>
            </span>
          ))}
        </div>
      )}
    </div>
  );

  return (
    <article
      aria-label={author}
      className={cn("flex gap-2.5", mine && "justify-end", compact ? "mt-1.5" : "mt-5")}
    >
      {!mine &&
        (compact ? (
          <span aria-hidden="true" className="w-8 shrink-0" />
        ) : (
          <ProfileAvatar
            name={message.authorName}
            path={message.authorAvatarPath}
            className="mt-0.5 size-8 shrink-0"
          />
        ))}
      <div
        className={cn(
          "flex min-w-0 max-w-[85%] flex-col sm:max-w-[min(78%,40rem)]",
          mine ? "items-end" : "items-start",
        )}
      >
        {!compact && (
          <div
            className={cn("mb-1 flex flex-wrap items-baseline gap-x-2 px-1", mine && "justify-end")}
          >
            <span className="text-xs font-semibold [overflow-wrap:anywhere]">{author}</span>
            <time
              className="text-[11px] tabular-nums text-muted-foreground"
              dateTime={message.createdAt}
              title={formatBusinessTimestamp(createdAt)}
            >
              {timeLabel.format(createdAt)}
            </time>
          </div>
        )}
        <div className="group/message flex min-w-0 max-w-full items-start gap-1.5">
          {showActions && (
            <div className="hidden shrink-0 items-center rounded-lg border bg-card p-0.5 opacity-0 shadow-xs transition-opacity focus-within:opacity-100 group-hover/message:opacity-100 motion-reduce:transition-none [@media(hover:hover)]:pointer-fine:flex">
              <Button
                ref={desktopEdit}
                type="button"
                variant="ghost"
                size="icon"
                className="size-8 rounded-md"
                aria-label="Edit message"
                title="Edit message"
                disabled={actionsDisabled}
                onClick={(event) => onEdit(event.currentTarget)}
              >
                <Pencil aria-hidden="true" />
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="size-8 rounded-md text-destructive hover:bg-destructive/10 hover:text-destructive"
                aria-label="Delete message"
                title="Delete message"
                disabled={actionsDisabled}
                onClick={(event) => onDelete(event.currentTarget)}
              >
                <Trash2 aria-hidden="true" />
              </Button>
            </div>
          )}
          {showActions && (
            <DropdownMenu modal={false}>
              <DropdownMenuTrigger asChild>
                <Button
                  ref={menuTrigger}
                  type="button"
                  size="icon"
                  variant="ghost"
                  aria-label="Message actions"
                  title="Message actions"
                  disabled={actionsDisabled}
                  className="size-11 rounded-lg text-muted-foreground hover:text-foreground data-[state=open]:bg-accent [@media(hover:hover)]:pointer-fine:hidden"
                >
                  <MoreHorizontal />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" onCloseAutoFocus={preserveActionFocus}>
                <DropdownMenuItem className="min-h-11" onSelect={() => selectAction(onEdit)}>
                  <Pencil /> Edit message
                </DropdownMenuItem>
                <DropdownMenuItem
                  className="min-h-11 text-destructive focus:text-destructive"
                  onSelect={() => selectAction(onDelete)}
                >
                  <Trash2 /> Delete message
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          )}
          {showActions ? (
            <ContextMenu modal={false}>
              <ContextMenuTrigger asChild disabled={actionsDisabled}>
                {bubble}
              </ContextMenuTrigger>
              <ContextMenuContent onCloseAutoFocus={preserveActionFocus}>
                <ContextMenuItem
                  className="min-h-11 gap-2"
                  disabled={actionsDisabled}
                  onSelect={() => selectAction(onEdit)}
                >
                  <Pencil className="size-4" aria-hidden="true" /> Edit message
                </ContextMenuItem>
                <ContextMenuItem
                  className="min-h-11 gap-2 text-destructive focus:text-destructive"
                  disabled={actionsDisabled}
                  onSelect={() => selectAction(onDelete)}
                >
                  <Trash2 className="size-4" aria-hidden="true" /> Delete message
                </ContextMenuItem>
              </ContextMenuContent>
            </ContextMenu>
          ) : (
            bubble
          )}
        </div>
        {((message.editedAt && !message.deletedAt) || mentioned) && (
          <div
            className={cn(
              "mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 px-1 text-[11px] text-muted-foreground",
              mine && "justify-end",
            )}
          >
            {message.editedAt && !message.deletedAt && (
              <span title={formatBusinessTimestamp(message.editedAt)}>Edited</span>
            )}
            {mentioned && <span className="font-medium text-foreground">Mentioned you</span>}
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
  useLayoutEffect(() => {
    const element = textarea.current;
    if (!element) return;
    element.style.height = "auto";
    element.style.height = `${Math.min(element.scrollHeight, 128)}px`;
  }, [body]);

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
    <div className="shrink-0 border-t border-border bg-card px-3 pt-2.5 pb-[max(0.75rem,env(safe-area-inset-bottom))] md:px-6 md:py-3">
      <form
        onSubmit={submit}
        className="relative mx-auto max-w-4xl space-y-2"
        aria-busy={mutation.isPending}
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
          <div className="absolute inset-x-0 bottom-full z-10 mb-2 max-h-52 overflow-y-auto overscroll-contain rounded-xl border border-border bg-popover p-1 shadow-lg sm:right-auto sm:w-80">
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
        <div className="flex items-end gap-1 rounded-xl border border-border bg-background/40 p-1 shadow-xs transition-[border-color,box-shadow] focus-within:border-ring focus-within:ring-2 focus-within:ring-ring/20 motion-reduce:transition-none sm:gap-2">
          <Button
            type="button"
            size="icon"
            variant="ghost"
            className="size-11 rounded-lg text-muted-foreground hover:text-foreground"
            aria-label="Tag a team member"
            title="Tag a team member"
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
          <textarea
            ref={textarea}
            value={body}
            maxLength={4000}
            rows={1}
            readOnly={mutation.isPending}
            autoFocus={!!message}
            aria-label={message ? "Edit message text" : `Message ${roomName}`}
            placeholder={`Message #${roomName}`}
            aria-autocomplete="list"
            aria-controls={selected ? pickerId : undefined}
            aria-activedescendant={selected ? `${pickerId}-${selected.id}` : undefined}
            className="min-h-11 max-h-32 min-w-0 flex-1 resize-none bg-transparent px-1 py-3 text-base leading-5 outline-none placeholder:text-muted-foreground md:text-sm"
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
            className="h-11 shrink-0 rounded-lg px-3 shadow-none active:scale-[.97] motion-reduce:transform-none sm:px-4"
            aria-label={
              mutation.isPending
                ? message
                  ? "Saving message edit"
                  : "Sending message"
                : mutation.isError
                  ? message
                    ? "Retry saving message edit"
                    : "Retry sending message"
                  : message
                    ? "Save message edit"
                    : "Send message"
            }
            title={message ? "Save message edit" : "Send message"}
            disabled={!canSubmit || mutation.isPending}
          >
            {mutation.isPending ? (
              <>
                <LoadingSpinner className="size-4" />
                <span className="hidden sm:inline">{message ? "Saving…" : "Sending…"}</span>
              </>
            ) : message ? (
              <>
                <Check /> Save
              </>
            ) : (
              <>
                <Send /> <span className="hidden sm:inline">Send</span>
              </>
            )}
          </Button>
        </div>
        {mutation.error && (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm text-destructive" role="alert">
              {userErrorMessage(
                mutation.error,
                "We couldn’t save the message. Your draft is still here.",
              )}
            </p>
            <Button
              type="submit"
              size="sm"
              variant="outline"
              className="min-h-11"
              disabled={!canSubmit}
            >
              Try again
            </Button>
          </div>
        )}
        <p className="hidden text-right text-xs text-muted-foreground [@media(pointer:fine)]:sm:block">
          Enter to {message ? "save" : "send"} · Shift + Enter for a new line
        </p>
      </form>
    </div>
  );
}
